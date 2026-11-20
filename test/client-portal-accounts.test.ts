import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcrypt";
import { randomUUID } from "crypto";
import { eq, inArray } from "drizzle-orm";
import supertest from "supertest";
import type { Express } from "express";
import type { Server } from "http";
import { Readable } from "node:stream";
import { db } from "../server/db";
import {
  activityLog, organisations, projectClients, projects, projectVendors,
  userProjectAssignments, userProjectFeaturePermissions, userRoles, users,
  vendorCategories, vendorInvoices, vendorPayments, vendors,
  drawings, drawingRevisions, drawingCategories, rooms,
} from "../shared/schema";
import { createTestApp } from "./helpers/createTestApp";
import * as objectStorage from "../server/objectStorage";

describe("Client portal financial project isolation", () => {
  const ids = {
    orgA: randomUUID(), orgB: randomUUID(), client: randomUUID(), outsider: randomUUID(),
    staff: randomUUID(), projectA: randomUUID(), projectB: randomUUID(), projectOtherOrg: randomUUID(),
    sharedVendor: randomUUID(), soleVendor: randomUUID(), unlinkedVendor: randomUUID(),
    foreignVendor: randomUUID(), categoryA: randomUUID(), categoryB: randomUUID(),
  };
  const tag = randomUUID();
  const email = `portal-finance-${tag}@example.com`;
  const outsiderEmail = `portal-finance-outsider-${tag}@example.com`;
  const staffEmail = `portal-finance-staff-${tag}@example.com`;
  const password = "PortalFinanceTest123!";
  const orgIds = [ids.orgA, ids.orgB];
  const projectIds = [ids.projectA, ids.projectB, ids.projectOtherOrg];
  const vendorIds = [ids.sharedVendor, ids.soleVendor, ids.unlinkedVendor, ids.foreignVendor];
  const userIds = [ids.client, ids.outsider, ids.staff];
  let app: Express;
  let server: Server;

  beforeAll(async () => {
    ({ app, server } = await createTestApp());
    await db.insert(organisations).values(orgIds.map((id, i) => ({
      id, name: `Portal finance test ${i}`, slug: `portal-finance-${id}`,
      plan: "trial", planStatus: "trialing",
    })));
    const passwordHash = await bcrypt.hash(password, 10);
    await db.insert(users).values([
      { id: ids.client, email, passwordHash, orgId: ids.orgA, emailVerificationToken: null },
      { id: ids.outsider, email: outsiderEmail, passwordHash, orgId: ids.orgA, emailVerificationToken: null },
      { id: ids.staff, email: staffEmail, passwordHash, orgId: ids.orgA, emailVerificationToken: null },
    ]);
    await db.insert(userRoles).values([
      { userId: ids.client, role: "client", orgId: ids.orgA, isActive: true },
      { userId: ids.client, role: "client", orgId: ids.orgB, isActive: true },
      { userId: ids.outsider, role: "client", orgId: ids.orgA, isActive: true },
      { userId: ids.staff, role: "project_manager", orgId: ids.orgA, isActive: true },
    ]);
    await db.insert(projects).values(projectIds.map((id, i) => ({
      id, projectName: `Finance project ${i}`, clientName: "Test client",
      // Contact metadata deliberately matches an unassigned user.
      clientEmail: outsiderEmail, startDate: "2026-01-01",
      orgId: i === 2 ? ids.orgB : ids.orgA,
    })));
    await db.insert(projectClients).values([
      { projectId: ids.projectA, orgId: ids.orgA, clientEmail: email },
      { projectId: ids.projectOtherOrg, orgId: ids.orgB, clientEmail: email },
    ]);
    await db.insert(userProjectAssignments).values({
      userId: ids.staff, projectId: ids.projectA, assignedBy: ids.client, orgId: ids.orgA,
    });
    await db.insert(userProjectFeaturePermissions).values({
      userId: ids.staff, projectId: ids.projectA, orgId: ids.orgA, features: ["accounts"],
    });
    await db.insert(vendorCategories).values([
      { id: ids.categoryA, name: "Finance category A", orgId: ids.orgA },
      { id: ids.categoryB, name: "Finance category B", orgId: ids.orgB },
    ]);
    await db.insert(vendors).values(vendorIds.map((id, i) => ({
      id, name: ["Shared Vendor", "Sole Vendor", "Unlinked Vendor", "Foreign Vendor"][i],
      categoryId: i === 3 ? ids.categoryB : ids.categoryA,
      orgId: i === 3 ? ids.orgB : ids.orgA,
      contactPerson: "Test", phone: "1111111111", email: `vendor-${id}@example.com`,
    })));
    await db.insert(projectVendors).values([
      { vendorId: ids.sharedVendor, projectId: ids.projectA, orgId: ids.orgA },
      { vendorId: ids.sharedVendor, projectId: ids.projectB, orgId: ids.orgA },
      { vendorId: ids.soleVendor, projectId: ids.projectA, orgId: ids.orgA },
    ]);
    await db.insert(vendorPayments).values([
      { vendorId: ids.sharedVendor, projectId: ids.projectA, amount: "100.00", paymentReference: "PROJECT-A" },
      { vendorId: ids.sharedVendor, projectId: ids.projectA, amount: "100.00", paymentReference: "PROJECT-A-SECOND" },
      { vendorId: ids.sharedVendor, projectId: ids.projectB, amount: "21800000.00", paymentReference: "PROJECT-B" },
      { vendorId: ids.sharedVendor, projectId: null, amount: "999.00", paymentReference: "AMBIGUOUS" },
      { vendorId: ids.soleVendor, projectId: null, amount: "50.00", paymentReference: "SOLE-LEGACY" },
      { vendorId: ids.unlinkedVendor, projectId: null, amount: "777.00", paymentReference: "UNLINKED" },
      { vendorId: ids.foreignVendor, projectId: ids.projectOtherOrg, amount: "9000.00", paymentReference: "FOREIGN" },
    ].map(row => ({
      ...row, orgId: row.vendorId === ids.foreignVendor ? ids.orgB : ids.orgA,
      createdBy: ids.client, paymentDate: "2026-09-10", paymentMethod: "bank_transfer",
    })));
    await db.insert(vendorInvoices).values([
      { vendorId: ids.sharedVendor, projectId: ids.projectA, amount: "200.00", invoiceNumber: "INV-A" },
      { vendorId: ids.sharedVendor, projectId: ids.projectB, amount: "21800000.00", invoiceNumber: "INV-B" },
      { vendorId: ids.sharedVendor, projectId: null, amount: "999.00", invoiceNumber: "AMBIGUOUS-INV" },
      { vendorId: ids.soleVendor, projectId: null, amount: "50.00", invoiceNumber: "SOLE-INV" },
    ].map(row => ({
      ...row, orgId: ids.orgA, createdBy: ids.client,
      invoiceDate: "2026-09-10", description: "Finance test invoice",
    })));
  }, 30000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await db.delete(activityLog).where(inArray(activityLog.userId, userIds));
    await db.delete(drawings).where(inArray(drawings.orgId, orgIds));
    await db.delete(rooms).where(inArray(rooms.orgId, orgIds));
    await db.delete(drawingCategories).where(inArray(drawingCategories.orgId, orgIds));
    await db.delete(vendorInvoices).where(inArray(vendorInvoices.vendorId, vendorIds));
    await db.delete(vendorPayments).where(inArray(vendorPayments.vendorId, vendorIds));
    await db.delete(projectVendors).where(inArray(projectVendors.vendorId, vendorIds));
    await db.delete(vendors).where(inArray(vendors.id, vendorIds));
    await db.delete(vendorCategories).where(inArray(vendorCategories.id, [ids.categoryA, ids.categoryB]));
    await db.delete(projectClients).where(inArray(projectClients.projectId, projectIds));
    await db.delete(userProjectFeaturePermissions).where(inArray(userProjectFeaturePermissions.userId, userIds));
    await db.delete(userProjectAssignments).where(inArray(userProjectAssignments.userId, userIds));
    await db.delete(projects).where(inArray(projects.id, projectIds));
    await db.delete(userRoles).where(inArray(userRoles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
    await db.delete(organisations).where(inArray(organisations.id, orgIds));
    server?.close();
  }, 30000);

  async function login(userEmail = email) {
    const agent = supertest.agent(app);
    const response = await agent.post("/api/auth/login").send({ email: userEmail, password });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return agent;
  }
  const paths = (projectId: string) => [
    `/api/client-portal/${projectId}/vendors-for-ledger`,
    `/api/client-portal/${projectId}/vendor-ledger/${ids.sharedVendor}`,
    `/api/client-portal/${projectId}/payments-summary`,
  ];

  it("shows only the selected project's payments, including safe sole-project legacy rows", async () => {
    const agent = await login();
    const response = await agent.get(paths(ids.projectA)[2]);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.map((row: any) => row.paymentReference).sort()).toEqual(["PROJECT-A", "PROJECT-A-SECOND", "SOLE-LEGACY"]);
    expect(response.body.reduce((sum: number, row: any) => sum + Number(row.amount), 0)).toBe(250);
  });

  it("limits invoices and running-balance inputs to the selected project", async () => {
    const agent = await login();
    const response = await agent.get(paths(ids.projectA)[1]);
    expect(response.status).toBe(200);
    expect(response.body.invoices.map((row: any) => row.invoiceNumber)).toEqual(["INV-A"]);
    expect(response.body.payments.map((row: any) => row.paymentReference).sort()).toEqual(["PROJECT-A", "PROJECT-A-SECOND"]);
    const sole = await agent.get(`/api/client-portal/${ids.projectA}/vendor-ledger/${ids.soleVendor}`);
    expect(sole.body.invoices[0].invoiceNumber).toBe("SOLE-INV");
    expect(sole.body.payments[0].paymentReference).toBe("SOLE-LEGACY");
  });

  it("exposes only vendors with attributable project transactions", async () => {
    const response = await (await login()).get(paths(ids.projectA)[0]);
    expect(response.status).toBe(200);
    expect(response.body.map((row: any) => row.name).sort()).toEqual(["Shared Vendor", "Sole Vendor"]);
  });

  it("denies unassigned projects, foreign workspaces, and contact-email-only access", async () => {
    const agent = await login();
    for (const projectId of [ids.projectB, ids.projectOtherOrg]) {
      for (const path of paths(projectId)) expect((await agent.get(path)).status).toBe(403);
    }
    const outsider = await login(outsiderEmail);
    for (const path of paths(ids.projectA)) expect((await outsider.get(path)).status).toBe(403);
    expect((await agent.get(`/api/client-portal/${ids.projectA}/vendor-ledger/${ids.foreignVendor}`)).status).toBe(403);
  });

  it("uses the active workspace after switching rather than the user's home workspace", async () => {
    const agent = await login();
    const switched = await agent.post("/api/user/switch-org").send({ orgId: ids.orgB });
    expect(switched.status, JSON.stringify(switched.body)).toBe(200);
    const response = await agent.get(paths(ids.projectOtherOrg)[2]);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.map((row: any) => row.paymentReference)).toEqual(["FOREIGN"]);
    for (const path of paths(ids.projectA)) expect((await agent.get(path)).status).toBe(403);
    const [home] = await db.select({ orgId: users.orgId }).from(users).where(eq(users.id, ids.client));
    expect(home.orgId).toBe(ids.orgA);
  });

  it("requires authentication and enforces staff project feature access", async () => {
    for (const path of paths(ids.projectA)) expect((await supertest(app).get(path)).status).toBe(401);
    const staff = await login(staffEmail);
    for (const path of paths(ids.projectA)) expect((await staff.get(path)).status).toBe(200);
    for (const path of paths(ids.projectB)) expect((await staff.get(path)).status).toBe(403);
  });

  it("accepts invoice-only and payment-only vendor links for payment details without crossing project boundaries", async () => {
    const staff = await login(staffEmail);
    const url = `/api/vendors/${ids.unlinkedVendor}/payment-details`;
    const details = { paymentMethod: "gpay", gpayNumber: "9876543210" };
    const invoiceId = randomUUID();
    expect((await staff.patch(url).send(details)).status).toBe(403);
    expect((await staff.patch(`/api/vendors/${ids.foreignVendor}/payment-details`).send(details)).status).toBe(404);
    // Existing quote-based access remains valid.
    expect((await staff.patch(`/api/vendors/${ids.sharedVendor}/payment-details`).send(details)).status).toBe(200);
    try {
      await db.insert(vendorInvoices).values({
        id: invoiceId, vendorId: ids.unlinkedVendor, projectId: ids.projectA,
        orgId: ids.orgA, createdBy: ids.staff, amount: "100.00",
        invoiceNumber: "GPAY-LINK", invoiceDate: "2026-10-21",
        description: "Payment details access test",
      });
      const saved = await staff.patch(url).send(details);
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      const [persisted] = await db.select().from(vendors).where(eq(vendors.id, ids.unlinkedVendor));
      expect(persisted.gpayNumber).toBe(details.gpayNumber);
      expect(persisted.paymentMethod).toBe("gpay");
      // The QR endpoint uses the same authorization; missing image is reached
      // only after the vendor's invoice-based project access succeeds.
      const qr = await staff.post(`/api/vendors/${ids.unlinkedVendor}/gpay-qr`);
      expect(qr.status).toBe(400);
      expect(qr.body.error).toBe("Select a QR image");
      await db.update(vendorInvoices).set({ projectId: ids.projectB }).where(eq(vendorInvoices.id, invoiceId));
      expect((await staff.patch(url).send(details)).status).toBe(403);
      expect((await staff.post(`/api/vendors/${ids.unlinkedVendor}/gpay-qr`)).status).toBe(404);
      await db.delete(vendorInvoices).where(eq(vendorInvoices.id, invoiceId));
      await db.update(vendorPayments).set({ projectId: ids.projectA }).where(eq(vendorPayments.vendorId, ids.unlinkedVendor));
      expect((await staff.patch(url).send(details)).status).toBe(200);
      await db.update(vendorPayments).set({ projectId: ids.projectB }).where(eq(vendorPayments.vendorId, ids.unlinkedVendor));
      expect((await staff.patch(url).send(details)).status).toBe(403);
    } finally {
      await db.delete(vendorInvoices).where(eq(vendorInvoices.id, invoiceId));
      await db.update(vendorPayments).set({ projectId: null }).where(eq(vendorPayments.vendorId, ids.unlinkedVendor));
      await db.update(vendors).set({ paymentMethod: "bank_transfer", gpayNumber: null })
        .where(inArray(vendors.id, [ids.sharedVendor, ids.unlinkedVendor]));
    }
  });

  it("keeps project separation even when the same client is authorized for both projects", async () => {
    await db.insert(projectClients).values({ projectId: ids.projectB, orgId: ids.orgA, clientEmail: email });
    const agent = await login();
    const response = await agent.get(paths(ids.projectB)[2]);
    expect(response.status).toBe(200);
    expect(response.body.map((row: any) => row.paymentReference)).toEqual(["PROJECT-B"]);
    const original = await agent.get(paths(ids.projectA)[2]);
    expect(original.body.some((row: any) => row.paymentReference === "PROJECT-B")).toBe(false);
  });

  it("shows missing legacy access settings and exposes the project after an admin explicitly saves them", async () => {
    await db.update(userRoles).set({ role: "admin" }).where(eq(userRoles.userId, ids.outsider));
    await db.insert(userProjectAssignments).values({
      userId: ids.staff, projectId: ids.projectB, orgId: null, assignedBy: ids.outsider,
    });
    try {
      const admin = await login(outsiderEmail);
      const staff = await login(staffEmail);
      const assignments = await admin.get(`/api/user-project-assignments/${ids.staff}`);
      expect(assignments.status).toBe(200);
      const legacy = assignments.body.find((row: any) => row.projectId === ids.projectB);
      expect(legacy.featuresExplicit).toBe(false);
      expect(legacy.features).toEqual([]);
      const before = await staff.get("/api/projects");
      expect(before.status).toBe(200);
      expect(before.body.some((row: any) => row.id === ids.projectB)).toBe(false);

      const save = await admin.patch(`/api/user-project-assignments/${ids.staff}/${ids.projectB}/features`)
        .send({ features: ["projects", "accounts"] });
      expect(save.status, JSON.stringify(save.body)).toBe(200);
      const after = await staff.get("/api/projects");
      expect(after.body.map((row: any) => row.id)).toEqual([ids.projectB]);
      const configured = await admin.get("/api/user-project-assignments");
      expect(configured.body.find((row: any) => row.userId === ids.staff && row.projectId === ids.projectB).featuresExplicit).toBe(true);

      // Exercise the actual Settings "Edit access" endpoint too.
      const revoke = await admin.patch(`/api/projects/${ids.projectB}/members/${ids.staff}/features`)
        .send({ features: [] });
      expect(revoke.status).toBe(200);
      const empty = await admin.get(`/api/user-project-assignments/${ids.staff}`);
      const revoked = empty.body.find((row: any) => row.projectId === ids.projectB);
      expect(revoked.featuresExplicit).toBe(true);
      expect(revoked.features).toEqual([]);
      expect((await staff.get("/api/projects")).body.some((row: any) => row.id === ids.projectB)).toBe(false);

      expect((await admin.patch(`/api/user-project-assignments/${ids.staff}/${ids.projectOtherOrg}/features`)
        .send({ features: ["projects"] })).status).toBe(404);
    } finally {
      await db.update(userRoles).set({ role: "client" }).where(eq(userRoles.userId, ids.outsider));
    }
  });

  it("downloads the original CAD attachment only for authorized project members", async () => {
    const drawingId = randomUUID();
    const revisionId = randomUUID();
    const cadBytes = Buffer.concat([Buffer.from("AC1027"), Buffer.from([0, 255, 128, 10])]);
    const fileName = "Survey contour.dwg";
    await db.insert(drawings).values({
      id: drawingId, orgId: ids.orgA, projectId: ids.projectA,
      title: "Survey contour", category: "Survey Drawing", drawingType: "working",
    });
    await db.insert(drawingRevisions).values({
      id: revisionId, orgId: ids.orgA, drawingId, revisionLetter: "A",
      filePath: "/objects/uploads/cad-download-fixture", fileName,
      fileMimeType: "application/octet-stream", fileSize: cadBytes.length, state: "draft",
    });
    const createReadStream = vi.fn(() => Readable.from([cadBytes]));
    const getFile = vi.spyOn(objectStorage.ObjectStorageService.prototype, "getObjectEntityFile").mockResolvedValue({
      bucket: { name: "test" }, name: "uploads/cad-download-fixture", createReadStream,
    } as any);
    const sign = vi.spyOn(objectStorage, "signObjectURL").mockResolvedValue("https://example.com/storage-id");
    const setFeatures = (features: string[]) => db.update(userProjectFeaturePermissions).set({ features })
      .where(eq(userProjectFeaturePermissions.userId, ids.staff));
    try {
      await setFeatures(["working_drawings"]);
      const staff = await login(staffEmail);
      const path = `/api/working-drawings/${drawingId}/view-url/${revisionId}`;
      const view = await staff.get(path);
      expect(view.status, JSON.stringify(view.body)).toBe(200);
      expect(view.body.downloadUrl).toBe(`${path}?download=1`);
      const download = await staff.get(view.body.downloadUrl);
      expect(download.status).toBe(200);
      expect(download.headers["content-disposition"]).toBe(`attachment; filename="${fileName}"`);
      expect(download.headers["cache-control"]).toBe("private, no-store");
      expect(download.headers.location).toBeUndefined();
      expect(download.body).toEqual(cadBytes);

      expect((await supertest(app).get(view.body.downloadUrl)).status).toBe(401);
      await setFeatures(["accounts"]);
      expect((await staff.get(view.body.downloadUrl)).status).toBe(403);
      expect(createReadStream).toHaveBeenCalledTimes(1);
    } finally {
      getFile.mockRestore();
      sign.mockRestore();
      await setFeatures(["accounts"]);
      await db.delete(drawings).where(eq(drawings.id, drawingId));
    }
  });

  it("supports isolated permission drawing uploads, rooms, categories, revisions, viewing and deletion", async () => {
    await db.update(userProjectFeaturePermissions).set({ features: ["accounts", "permission_drawings"] })
      .where(eq(userProjectFeaturePermissions.userId, ids.staff));
    const staff = await login(staffEmail);
    const realFetch = globalThis.fetch;
    const uploadUrl = "https://storage.googleapis.com/permission-test/uploads/permission-fixture";
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) =>
      String(input) === uploadUrl ? Promise.resolve(new Response("", { status: 200 })) : realFetch(input, init));
    vi.spyOn(objectStorage.ObjectStorageService.prototype, "getObjectEntityUploadURL").mockResolvedValue(uploadUrl);
    const deleteFile = vi.fn(async () => {});
    vi.spyOn(objectStorage.ObjectStorageService.prototype, "getObjectEntityFile").mockResolvedValue({
      bucket: { name: "permission-test" }, name: "uploads/permission-fixture", delete: deleteFile,
    } as any);
    vi.spyOn(objectStorage.ObjectStorageService.prototype, "trySetObjectEntityAclPolicy").mockResolvedValue("/objects/uploads/permission-fixture");
    vi.spyOn(objectStorage, "signObjectURL").mockResolvedValue("https://example.com/permission-fixture.pdf");
    try {
      const selector = await staff.get("/api/projects?feature=permission_drawings");
      expect(selector.status, JSON.stringify(selector.body)).toBe(200);
      expect(selector.body.map((row: any) => row.id).sort()).toEqual([ids.projectA, ids.projectB].sort());
      expect((await staff.get("/api/projects")).body).toEqual([]);
      expect((await staff.get("/api/projects?feature=invalid_feature")).status).toBe(400);
      const category = await staff.post("/api/working-drawings/categories").send({ name: `Permission category ${tag}` });
      expect(category.status, JSON.stringify(category.body)).toBe(201);
      const room = await staff.post("/api/working-drawings/rooms")
        .send({ projectId: ids.projectA, name: `Permission lobby ${tag}`, roomType: "Interior" });
      expect(room.status, JSON.stringify(room.body)).toBe(201);
      expect((await staff.get(`/api/working-drawings/rooms?projectId=${ids.projectA}`)).status).toBe(200);
      // Reproduce a legacy CAD title with its extension stripped, followed by
      // a PDF of the same name. These must remain independent files.
      const cadUpload = await staff.post("/api/working-drawings/upload-batch")
        .field("projectId", ids.projectA).field("drawingType", "permission")
        .field("category", category.body.name).field("titles", JSON.stringify(["Permit plan"]))
        .attach("files", Buffer.from("CAD fixture"), { filename: "Permit plan.dwg" });
      expect(cadUpload.body.results[0].success, JSON.stringify(cadUpload.body)).toBe(true);
      const pdfUpload = await staff.post("/api/working-drawings/upload-batch")
        .field("projectId", ids.projectA).field("drawingType", "permission").field("category", category.body.name)
        .attach("files", Buffer.from("%PDF-1.4\nfixture"), { filename: "Permit plan.pdf", contentType: "application/pdf" });
      expect(pdfUpload.body.results[0].success, JSON.stringify(pdfUpload.body)).toBe(true);
      expect(pdfUpload.body.results[0].title).toBe("Permit plan.pdf");
      expect(pdfUpload.body.results[0].drawingId).not.toBe(cadUpload.body.results[0].drawingId);
      const storageCalls = vi.mocked(globalThis.fetch).mock.calls.length;
      const duplicatePdf = await staff.post("/api/working-drawings/upload-batch")
        .field("projectId", ids.projectA).field("drawingType", "permission").field("category", category.body.name)
        .attach("files", Buffer.from("%PDF-1.4\nfixture"), { filename: "Permit plan.pdf", contentType: "application/pdf" });
      expect(duplicatePdf.body.results[0].success).toBe(false);
      expect(duplicatePdf.body.results[0].error).toContain("Change the title");
      expect(vi.mocked(globalThis.fetch).mock.calls.length).toBe(storageCalls);
      for (const id of [cadUpload.body.results[0].drawingId, pdfUpload.body.results[0].drawingId]) {
        expect((await staff.delete(`/api/working-drawings/${id}`)).status).toBe(200);
      }
      deleteFile.mockClear();
      const upload = await staff.post("/api/working-drawings/upload-batch")
        .field("projectId", ids.projectA).field("drawingType", "permission")
        .field("roomId", room.body.id).field("category", category.body.name)
        .attach("files", Buffer.from("%PDF-1.4\nfixture"), { filename: "permission.pdf", contentType: "application/pdf" });
      expect(upload.status, JSON.stringify(upload.body)).toBe(200);
      expect(upload.body.results[0].success, JSON.stringify(upload.body)).toBe(true);
      const drawingId = upload.body.results[0].drawingId;
      const list = await staff.get(`/api/working-drawings?projectId=${ids.projectA}&drawingType=permission`);
      expect(list.status).toBe(200);
      expect(list.body.map((row: any) => row.id)).toEqual([drawingId]);
      expect(list.body[0].drawingType).toBe("permission");
      expect(list.body[0].latestRevision.revisionLetter).toBe("A");
      expect((await staff.get(`/api/working-drawings?projectId=${ids.projectA}&drawingType=invalid`)).status).toBe(400);
      expect((await staff.get(`/api/working-drawings?projectId=${ids.projectOtherOrg}&drawingType=permission`)).status).toBe(403);
      const rename = await staff.patch(`/api/working-drawings/${drawingId}`).send({ title: "Authority submission", category: "Building", roomId: null });
      expect(rename.status).toBe(200);
      expect(rename.body.title).toBe("Authority submission");
      const revision = await staff.post(`/api/working-drawings/${drawingId}/revisions`)
        .attach("file", Buffer.from("%PDF-1.4\nrevision"), { filename: "permission-B.pdf", contentType: "application/pdf" });
      expect(revision.status, JSON.stringify(revision.body)).toBe(200);
      const history = await staff.get(`/api/working-drawings/${drawingId}/revisions`);
      expect(history.status).toBe(200);
      expect(history.body.map((row: any) => row.revisionLetter).sort()).toEqual(["A", "B"]);
      expect(history.body.find((row: any) => row.revisionLetter === "A").state).toBe("superseded");
      const latest = history.body.find((row: any) => row.revisionLetter === "B");
      const view = await staff.get(`/api/working-drawings/${drawingId}/view-url/${latest.id}`);
      expect(view.status, JSON.stringify(view.body)).toBe(200);
      expect(view.body.fileName).toBe("permission-B.pdf");
      const state = await staff.patch(`/api/working-drawings/${drawingId}/revisions/${latest.id}/state`).send({ state: "draft" });
      expect(state.status).toBe(200);
      expect((await staff.patch(`/api/working-drawings/${drawingId}/revisions/${latest.id}/state`)
        .send({ state: "approved" })).status).toBe(403);
      await db.update(userRoles).set({ role: "designer" }).where(eq(userRoles.userId, ids.staff));
      expect((await staff.patch(`/api/working-drawings/${drawingId}/revisions/${latest.id}/state`)
        .send({ state: "approved" })).status).toBe(200);
      const client = await login();
      expect((await client.delete(`/api/working-drawings/${drawingId}`)).status).toBe(403);
      // A Working-only checklist cannot read, change or delete Permission drawings.
      await db.update(userProjectFeaturePermissions).set({ features: ["working_drawings"] })
        .where(eq(userProjectFeaturePermissions.userId, ids.staff));
      for (const path of [
        `/api/working-drawings?projectId=${ids.projectA}&drawingType=permission`,
        `/api/working-drawings/${drawingId}/revisions`,
        `/api/working-drawings/${drawingId}/view-url/${latest.id}`,
      ]) expect((await staff.get(path)).status).toBe(403);
      expect((await staff.patch(`/api/working-drawings/${drawingId}`).send({ title: "Forbidden change" })).status).toBe(403);
      expect((await staff.delete(`/api/working-drawings/${drawingId}`)).status).toBe(403);
      expect((await staff.get(`/api/working-drawings?projectId=${ids.projectA}&drawingType=working`)).body).toEqual([]);
      await db.update(userProjectFeaturePermissions).set({ features: ["permission_drawings"] })
        .where(eq(userProjectFeaturePermissions.userId, ids.staff));
      expect((await staff.delete(`/api/working-drawings/${drawingId}`)).status).toBe(200);
      expect(deleteFile).toHaveBeenCalledTimes(2);
      expect((await db.select().from(drawingRevisions).where(eq(drawingRevisions.drawingId, drawingId))).length).toBe(0);
      expect((await staff.delete(`/api/working-drawings/rooms/${room.body.id}?projectId=${ids.projectA}`)).status).toBe(200);
      expect((await staff.delete(`/api/working-drawings/categories/${category.body.id}`)).status).toBe(200);
    } finally {
      vi.restoreAllMocks();
      await db.update(userRoles).set({ role: "project_manager" }).where(eq(userRoles.userId, ids.staff));
    }
  }, 30000);
});
