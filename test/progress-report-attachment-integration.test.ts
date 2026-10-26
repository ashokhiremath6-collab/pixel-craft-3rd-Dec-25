import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "crypto";
import bcrypt from "bcrypt";
import supertest, { type SuperAgentTest } from "supertest";
import { and, eq } from "drizzle-orm";
import { db } from "../server/db";
import { ObjectStorageService } from "../server/objectStorage";
import {
  organisations,
  progressReportAttachments,
  progressReports,
  projects,
  userProjectAssignments,
  userProjectFeaturePermissions,
  userRoles,
  users,
} from "../shared/schema";
import { createTestApp } from "./helpers/createTestApp";

describe("project manager editing progress report attachments", () => {
  const orgId = randomUUID();
  const userId = randomUUID();
  const projectId = randomUUID();
  const reportId = randomUUID();
  const email = `report-upload-${userId}@example.com`;
  const password = "ReportUpload123!";
  const originalSummary = "Original summary";
  const pdf = Buffer.from("%PDF-1.4\nTest attachment\n");
  let server: Awaited<ReturnType<typeof createTestApp>>["server"];
  let agent: SuperAgentTest;
  let nextUpload = 0;
  const putObjects: string[] = [];
  const deletedObjects: string[] = [];

  const reportFields = (summary: string) => ({
    projectId,
    reportDate: "2026-09-29",
    title: "Weekly site update",
    overallStatus: "on_track",
    summary,
    challenges: "",
    nextSteps: "",
  });

  async function attach(summary: string) {
    let request = agent.put(`/api/progress-reports/${reportId}`);
    for (const [key, value] of Object.entries(reportFields(summary))) {
      request = request.field(key, value);
    }
    return request.attach("files", pdf, { filename: "site-update.pdf", contentType: "application/pdf" });
  }

  async function persisted() {
    const [report] = await db.select().from(progressReports).where(eq(progressReports.id, reportId));
    const attachments = await db.select().from(progressReportAttachments)
      .where(and(eq(progressReportAttachments.reportId, reportId), eq(progressReportAttachments.orgId, orgId)));
    return { report, attachments };
  }

  beforeAll(async () => {
    // Keep all object storage calls in memory, including signed PUT and rollback deletion.
    vi.spyOn(ObjectStorageService.prototype, "getObjectEntityUploadURL").mockImplementation(async () =>
      `https://storage.googleapis.com/test-bucket/.private/uploads/${++nextUpload}`);
    vi.spyOn(ObjectStorageService.prototype, "getObjectEntityFile").mockImplementation(async path => ({
      delete: async () => { deletedObjects.push(path); },
      getMetadata: async () => [{ size: String(pdf.length) }],
      download: async () => [pdf],
    }) as any);
    vi.spyOn(ObjectStorageService.prototype, "normalizeObjectEntityPath").mockImplementation(path =>
      `/objects/uploads/${path.split("/uploads/")[1]}`);
    vi.spyOn(ObjectStorageService.prototype, "trySetObjectEntityAclPolicy").mockResolvedValue(undefined as any);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (!url.startsWith("https://storage.googleapis.com/test-bucket/.private/uploads/") || init?.method !== "PUT") {
        throw new Error(`Unexpected network request in progress report test: ${url}`);
      }
      expect(Buffer.from(init.body as Buffer)).toEqual(pdf);
      putObjects.push(`/objects/uploads/${url.split("/uploads/")[1]}`);
      return new Response(null, { status: 200 });
    });

    const app = await createTestApp();
    server = app.server;
    const passwordHash = await bcrypt.hash(password, 10);
    await db.insert(organisations).values({
      id: orgId,
      name: "Report Attachment Test Workspace",
      slug: `report-attachment-${orgId}`,
      plan: "trial",
      planStatus: "trialing",
    });
    await db.insert(users).values({
      id: userId, email, firstName: "Report", lastName: "Manager",
      passwordHash, emailVerificationToken: null, orgId,
    });
    await db.insert(userRoles).values({ userId, orgId, role: "project_manager", isActive: true });
    await db.insert(projects).values({
      id: projectId, orgId, projectName: "Attachment test project",
      clientName: "Test client", clientEmail: "report-client@example.com", startDate: "2026-01-01",
    });
    await db.insert(userProjectAssignments).values({ userId, projectId, orgId });
    await db.insert(userProjectFeaturePermissions).values({
      userId, projectId, orgId, features: ["progress_reports"],
    });
    await db.insert(progressReports).values({
      id: reportId, orgId, projectId, createdBy: userId, reportDate: "2026-09-28",
      title: "Previous update", overallStatus: "at_risk", summary: originalSummary,
    });

    agent = supertest.agent(app.app);
    const login = await agent.post("/api/auth/login").send({ email, password });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
  }, 30_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await db.delete(progressReportAttachments).where(eq(progressReportAttachments.reportId, reportId));
    await db.delete(progressReports).where(eq(progressReports.id, reportId));
    await db.delete(userProjectFeaturePermissions).where(eq(userProjectFeaturePermissions.userId, userId));
    await db.delete(userProjectAssignments).where(eq(userProjectAssignments.userId, userId));
    await db.delete(projects).where(eq(projects.id, projectId));
    await db.delete(userRoles).where(eq(userRoles.userId, userId));
    await db.delete(users).where(eq(users.id, userId));
    await db.delete(organisations).where(eq(organisations.id, orgId));
    server?.close();
  }, 30_000);

  it("stages a valid file and responds only after the report and attachment are saved", async () => {
    const response = await attach("Updated with attachment");
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body).toMatchObject({
      id: reportId, projectId, orgId, summary: "Updated with attachment", title: "Weekly site update",
    });
    const { report, attachments } = await persisted();
    expect(report.summary).toBe("Updated with attachment");
    expect(attachments).toHaveLength(1);
    expect(attachments[0]).toMatchObject({
      reportId, orgId, fileName: "site-update.pdf", filePath: putObjects[0],
      mimeType: "application/pdf", fileSize: String(pdf.length),
    });
    expect(deletedObjects).toEqual([]);

    const listing = await agent.get("/api/progress-reports").query({ projectId });
    expect(listing.status).toBe(200);
    expect(listing.body.find((row: any) => row.id === reportId).attachments).toEqual([
      expect.objectContaining({
        fileName: "site-update.pdf",
        downloadUrl: `/api/progress-reports/attachments/${attachments[0].id}/download`,
      }),
    ]);
  });

  it("rolls back a failed transaction and removes its staged object", async () => {
    const transaction = db.transaction.bind(db);
    const transactionSpy = vi.spyOn(db, "transaction").mockImplementationOnce((async (callback: any, config: any) =>
      transaction(async (tx: any) => {
        expect(putObjects).toHaveLength(2); // Upload must finish before the transaction starts.
        await callback(tx); // Fail after both writes to test rollback, not just early rejection.
        throw new Error("Simulated transaction failure");
      }, config)) as typeof db.transaction);

    let response: Awaited<ReturnType<typeof attach>>;
    try {
      response = await attach("Must not persist");
    } finally {
      transactionSpy.mockRestore();
    }
    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: "Failed to update progress report" });
    expect(putObjects).toHaveLength(2);
    expect(deletedObjects).toEqual([putObjects[1]]);
    const { report, attachments } = await persisted();
    expect(report.summary).toBe("Updated with attachment");
    expect(attachments).toHaveLength(1);
    expect(attachments[0].filePath).toBe(putObjects[0]);
  });

  it("rejects a file beyond the ten-attachment limit and cleans up its staged object", async () => {
    await db.insert(progressReportAttachments).values(Array.from({ length: 9 }, (_, index) => ({
      reportId, orgId, fileName: `existing-${index}.pdf`,
      filePath: `/objects/uploads/previous-${index}`, mimeType: "application/pdf", fileSize: "1",
    })));
    const response = await attach("Must not exceed limit");
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "A progress report can have up to 10 attachments" });
    expect(putObjects).toHaveLength(3);
    expect(deletedObjects).toEqual([putObjects[1], putObjects[2]]);
    const { report, attachments } = await persisted();
    expect(report.summary).toBe("Updated with attachment");
    expect(attachments).toHaveLength(10);
    expect(attachments.some(file => file.filePath === putObjects[2])).toBe(false);
  });

  it("lets a project manager save directly uploaded attachments using a small JSON request", async () => {
    const prepared = await agent.post("/api/progress-reports/upload-urls").send({
      projectId, files: [{ name: "direct.pdf", type: "application/pdf", size: pdf.length }],
    });
    expect(prepared.status, JSON.stringify(prepared.body)).toBe(200);
    const uploadId = prepared.body.uploads[0].id;
    const response = await agent.post("/api/progress-reports").send({
      ...reportFields("Direct storage upload"), uploadIds: [uploadId],
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    try {
      const attachments = await db.select().from(progressReportAttachments)
        .where(eq(progressReportAttachments.reportId, response.body.id));
      expect(attachments).toHaveLength(1);
      expect(attachments[0]).toMatchObject({ fileName: "direct.pdf", fileSize: String(pdf.length), orgId });
      expect(attachments[0].filePath).not.toBe(`/objects/uploads/${prepared.body.uploads[0].uploadUrl.split("/uploads/")[1]}`);
      const cleaned = await agent.delete("/api/progress-reports/uploads").send({ uploadIds: [uploadId] });
      expect(cleaned.status).toBe(200);
    } finally {
      await db.delete(progressReportAttachments).where(eq(progressReportAttachments.reportId, response.body.id));
      await db.delete(progressReports).where(eq(progressReports.id, response.body.id));
    }
  });

  it("rejects guessed upload IDs and unauthorized projects without saving a report", async () => {
    const denied = await agent.post("/api/progress-reports/upload-urls").send({
      projectId: randomUUID(), files: [{ name: "direct.pdf", type: "application/pdf", size: pdf.length }],
    });
    expect(denied.status).toBe(403);
    const forged = await agent.post("/api/progress-reports").send({
      ...reportFields("Do not save"), uploadIds: [randomUUID()],
    });
    expect(forged.status).toBe(400);
  });
});