import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { readScheduleMaster } from "../server/scheduling/master";
import { createBlankScheduleTemplate } from "../server/scheduling/template";
const fixture = vi.hoisted(() => ({ orgs: [] as string[], projects: [] as string[], userId: "" }));
vi.mock("../server/localAuth", () => ({
  requireAuth(req: any, res: any, next: any) {
    if (!req.headers["x-test-org"]) return res.status(401).end();
    req.orgId = req.headers["x-test-org"]; req.user = { id: fixture.userId }; next();
  },
}));
vi.mock("../server/projectFeatureAccess", () => ({
  getEffectiveFeatureContext: async (req: any) => ({
    userId: fixture.userId, orgId: req.orgId, role: req.headers["x-test-role"] || "admin",
    enabled: req.headers["x-test-feature"] !== "denied",
    accessibleProjectIds: new Set([fixture.projects[fixture.orgs.indexOf(req.orgId)]]),
  }),
  hasFeatureOnProject: (ctx: any) => ctx.enabled,
}));
import { db, pool } from "../server/db";
import { activityLog, tasks, projects, projectSchedules, schedulingEvents, taskAlerts, taskDependencies, users, userRoles } from "../shared/schema";
import { registerSchedulingRoutes, protectLegacyScheduleWrites } from "../server/scheduling/routes";
import { initializeSchedule } from "../server/scheduling/service";
const integration = process.env.RUN_SCHEDULING_INTEGRATION === "1" ? describe : describe.skip;
integration("checklist scheduling with the real development database", () => {
  const app = express(); app.use(express.json({ limit: "5mb" }));
  registerSchedulingRoutes(app); protectLegacyScheduleWrites(app);
  const headers = () => ({ "x-test-org": fixture.orgs[0] });
  const url = () => `/api/scheduling/${fixture.projects[0]}`;
  let workspace: any, workId: string;
  beforeAll(async () => {
    fixture.orgs.push(`schedule-test-${randomUUID()}`, `schedule-test-${randomUUID()}`);
    fixture.projects.push(randomUUID(), randomUUID()); fixture.userId = randomUUID();
    await db.insert(projects).values(fixture.projects.map((id, i) => ({
      id, orgId: fixture.orgs[i], projectName: "Scheduling QA", clientName: "Fixture", startDate: "2026-12-07",
    })));
    await db.insert(users).values({ id: fixture.userId, orgId: fixture.orgs[0], email: `${fixture.userId}@example.invalid` });
    await db.insert(userRoles).values({ userId: fixture.userId, orgId: fixture.orgs[0], role: "admin" });
  });
  afterAll(async () => {
    if (!fixture.projects.length) return;
    const rowIds = (await db.select({ id: tasks.id }).from(tasks).where(inArray(tasks.projectId, fixture.projects))).map(r => r.id);
    await db.delete(taskDependencies).where(inArray(taskDependencies.fromTaskId, rowIds));
    await db.delete(taskAlerts).where(inArray(taskAlerts.taskId, rowIds));
    await db.delete(schedulingEvents).where(inArray(schedulingEvents.projectId, fixture.projects));
    await db.delete(activityLog).where(inArray(activityLog.projectId, fixture.projects));
    await db.delete(tasks).where(inArray(tasks.projectId, fixture.projects));
    await db.delete(projectSchedules).where(inArray(projectSchedules.projectId, fixture.projects));
    await db.delete(projects).where(inArray(projects.id, fixture.projects));
    await db.delete(userRoles).where(eq(userRoles.userId, fixture.userId));
    await db.delete(users).where(eq(users.id, fixture.userId));
    await pool.end();
  }, 30000);
  it("rejects anonymous, portal roles, missing features, foreign workspace and unassigned projects", async () => {
    expect((await request(app).get(url())).status).toBe(401);
    for (const role of ["client", "vendor", "external_agency"]) expect((await request(app).get(url()).set({ ...headers(), "x-test-role": role })).status).toBe(403);
    expect((await request(app).get(url()).set({ ...headers(), "x-test-feature": "denied" })).status).toBe(403);
    expect((await request(app).get(`/api/scheduling/${fixture.projects[1]}`).set(headers())).status).toBe(403);
  });
  it("previews all master rows, initializes atomically and is repeat-safe", async () => {
    const preview = await request(app).post(`${url()}/initialize`).set(headers()).send({});
    expect(preview.body).toMatchObject({ missing: 249, tasks: 203, headings: 36, references: 10 });
    expect((await db.select().from(tasks).where(eq(tasks.projectId, fixture.projects[0])))).toHaveLength(0);
    const created = await request(app).post(`${url()}/initialize`).set(headers()).send({ confirm: true });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    workspace = created.body;
    expect(workspace.tasks).toHaveLength(249);
    workspace.tasks.forEach((r: any, index: number) => expect(r.name).toBe(readScheduleMaster()[index].name));
    workId = workspace.tasks.find((r: any) => r.rowKind === "task").id;
    const repeated = await request(app).post(`${url()}/initialize`).set(headers()).send({ confirm: true });
    expect(repeated.body.tasks).toHaveLength(249);
  });
  it("rejects an invalid multi-row save without a partial write, rejects group edits and stale revisions", async () => {
    const rows = workspace.tasks.filter((t: any) => t.rowKind === "task");
    const invalid = await request(app).patch(`${url()}/tasks`).set(headers()).send({ changes: [
      { id: rows[0].id, revision: 0, changes: { remarks: "Must roll back" } },
      { id: rows[1].id, revision: 0, changes: { startDate: "2026-12-08", endDate: "2026-12-01" } },
    ] });
    expect(invalid.status).toBe(400);
    expect((await db.select().from(tasks).where(eq(tasks.id, workId)))[0].remarks).not.toBe("Must roll back");
    const group = workspace.tasks.find((t: any) => t.rowKind === "heading");
    expect((await request(app).patch(`${url()}/tasks`).set(headers()).send({ changes: [{ id: group.id, revision: 0, changes: { status: "completed" } }] })).status).toBe(400);
    const saved = await request(app).patch(`${url()}/tasks`).set(headers()).send({ changes: [{
      id: workId, revision: 0, changes: { startDate: "2026-11-01", endDate: "2026-11-02", assignedTo: fixture.userId, remarks: "QA task" },
    }] });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    workspace = saved.body;
    expect((await request(app).patch(`${url()}/tasks`).set(headers()).send({ changes: [{ id: workId, revision: 0, changes: { remarks: "stale" } }] })).status).toBe(409);
    expect((await request(app).patch(`/api/tasks/${workId}`).set(headers()).send({ endDate: "2027-01-01" })).status).toBe(409);
  });
  it("protects original commitments, preserves audit history and serializes concurrent changes", async () => {
    expect((await request(app).post(`${url()}/baseline`).set(headers()).send({ action: "lock", confirmed: true })).status).toBe(200);
    workspace = (await request(app).get(url()).set(headers())).body;
    let row = workspace.tasks.find((t: any) => t.id === workId);
    const blocked = await request(app).patch(`${url()}/tasks`).set(headers()).send({ changes: [{ id: workId, revision: row.revision, changes: { endDate: "2026-12-31" } }] });
    expect(blocked.status).toBe(409);
    const forecast = await request(app).patch(`${url()}/tasks`).set(headers()).send({ changes: [{ id: workId, revision: row.revision, changes: { revisedExpectedDate: "2027-01-01" } }] });
    expect(forecast.status).toBe(200);
    row = forecast.body.tasks.find((t: any) => t.id === workId);
    expect(row.targetEndDate).toBe("2026-11-02"); expect(row.endDate).toBe("2026-11-02");
    const concurrent = await Promise.all(["a", "b"].map(remarks => request(app).patch(`${url()}/tasks`).set(headers()).send({
      changes: [{ id: workId, revision: row.revision, changes: { remarks } }],
    })));
    expect(concurrent.map(r => r.status).sort()).toEqual([200, 409]);
    const history = await request(app).get(`${url()}/history`).set(headers());
    expect(history.body.some((e: any) => e.eventType === "baseline_locked")).toBe(true);
  });
  it("requires review update or acknowledgement, and a repeated server alert job never duplicates reminders", async () => {
    workspace = (await request(app).get(url()).set(headers())).body;
    expect((await request(app).post(`${url()}/review/complete`).set(headers()).send({ periodStart: workspace.review.periodStart })).status).toBe(409);
    const ids = workspace.review.remainingIds;
    const revisions = Object.fromEntries(workspace.tasks.map((t: any) => [t.id, t.revision]));
    const acknowledged = await request(app).post(`${url()}/review/ack`).set(headers()).send({ ids, revisions });
    expect(acknowledged.status, JSON.stringify(acknowledged.body)).toBe(200);
    expect(acknowledged.body.review.remainingIds).toHaveLength(0);
    const untouched = acknowledged.body.tasks.find((t: any) => t.id === ids[0]);
    expect(untouched.lastStatusAt).toBeNull();
    expect(untouched.lastAcknowledgedAt).not.toBeNull();
    expect((await request(app).post(`${url()}/review/complete`).set(headers()).send({ periodStart: workspace.review.periodStart })).status).toBe(200);
    const runs = await Promise.all([0, 1].map(() => request(app).post(`${url()}/alerts/run`).set(headers()).send({})));
    expect(runs.map(r => r.status)).toEqual([200, 200]);
    const alerts = await db.select().from(taskAlerts).where(eq(taskAlerts.taskId, workId));
    expect(alerts.filter(a => a.alertType === "overdue" && !a.resolvedAt)).toHaveLength(1);
  });
  it("exports all seven Excel/PDF reports and previews a round-trip update without duplicating rows", async () => {
    let full: Buffer | undefined;
    for (const report of ["complete", "overdue", "upcoming", "weekly", "category", "baseline", "gantt"]) {
      for (const format of ["xlsx", "pdf"]) {
        const response = await request(app).get(`${url()}/export?format=${format}&report=${report}`).set(headers()).buffer(true)
          .parse((res: any, callback: any) => { const chunks: Buffer[] = []; res.on("data", (c: Buffer) => chunks.push(c)); res.on("end", () => callback(null, Buffer.concat(chunks))); });
        expect(response.status).toBe(200);
        if (format === "pdf") {
          expect(response.body.subarray(0, 4).toString()).toBe("%PDF");
          expect((await PDFDocument.load(response.body)).getPageCount()).toBeGreaterThan(0);
        }
        else {
          const book = new ExcelJS.Workbook(); await book.xlsx.load(response.body);
          expect(book.worksheets[0].getRow(1).values).toContain("Task description");
          if (report === "gantt") expect(book.getWorksheet("Timeline")).toBeDefined();
          if (report === "complete") full = response.body;
        }
      }
    }
    const preview = await request(app).post(`${url()}/import`).set(headers()).attach("file", full!, "schedule.xlsx");
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.additions).toBe(0);
    expect((await db.select().from(tasks).where(eq(tasks.projectId, fixture.projects[0])))).toHaveLength(249);
  }, 60000);
  it("resolves persisted overdue alerts when work completes and refuses unsafe assignees", async () => {
    workspace = (await request(app).get(url()).set(headers())).body;
    const row = workspace.tasks.find((t: any) => t.id === workId);
    const unsafe = await request(app).patch(`${url()}/tasks`).set(headers()).send({
      changes: [{ id: workId, revision: row.revision, changes: { assignedTo: "not-a-workspace-member" } }],
    });
    expect(unsafe.status).toBe(400);
    const complete = await request(app).patch(`${url()}/tasks`).set(headers()).send({
      changes: [{ id: workId, revision: row.revision, changes: { status: "completed" } }],
    });
    expect(complete.status).toBe(200);
    const saved = complete.body.tasks.find((t: any) => t.id === workId);
    expect(saved.progressPercentage).toBe("100.00");
    expect(saved.actualCompletionDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(saved.lastStatusBy).toBe(fixture.userId);
    const alerts = await db.select().from(taskAlerts).where(eq(taskAlerts.taskId, workId));
    expect(alerts.every(a => !!a.resolvedAt)).toBe(true);
    const denied = await request(app).get(`/api/task-alerts/user/not-this-user`).set(headers());
    expect(denied.status).toBe(403);
  });
  it("keeps legacy IDs, dates, nullable-org rows, deadline history, uploads and dependencies exactly intact", async () => {
    const legacyId = randomUUID();
    fixture.projects.push(legacyId);
    await db.insert(projects).values({ id: legacyId, orgId: fixture.orgs[0], projectName: "Legacy preservation QA", clientName: "Fixture", startDate: "2025-01-01" });
    const [schedule] = await db.insert(projectSchedules).values({
      projectId: legacyId, orgId: null, fileName: "Original-upload.xlsx", filePath: "/original/private/unchanged", version: "2.7",
    }).returning();
    const legacy = await db.insert(tasks).values([{
      projectId: legacyId, scheduleId: schedule.id, taskId: "old-1", name: "Existing civil task", rowIndex: 1,
      startDate: "2025-01-01", endDate: "2025-02-01", targetEndDate: "2025-01-28", status: "blocked",
      deadlineHistory: [{ previousDeadline: "2025-01-28", newDeadline: "2025-02-01", reason: "Original reason", extendedBy: fixture.userId, extendedByName: "QA", extendedAt: "2025-01-20T00:00:00Z" }],
    }, {
      projectId: legacyId, scheduleId: schedule.id, taskId: "old-2", name: "Existing second task", rowIndex: 2, startDate: "2025-02-02", endDate: "2025-02-08",
    }]).returning();
    const [dependency] = await db.insert(taskDependencies).values({ fromTaskId: legacy[0].id, toTaskId: legacy[1].id }).returning();
    const scope = { orgId: fixture.orgs[0], projectId: legacyId, userId: fixture.userId, role: "admin" };
    await initializeSchedule(scope, true);
    expect(await db.select().from(tasks).where(inArray(tasks.id, legacy.map(r => r.id))).orderBy(tasks.rowIndex)).toEqual(legacy);
    expect((await db.select().from(projectSchedules).where(eq(projectSchedules.id, schedule.id)))[0]).toEqual(schedule);
    expect((await db.select().from(taskDependencies).where(eq(taskDependencies.id, dependency.id)))[0]).toEqual(dependency);
    await initializeSchedule(scope, true);
    expect(await db.select().from(tasks).where(eq(tasks.projectId, legacyId))).toHaveLength(251);
  });
  it("downloads a blank copy without touching dates and safely imports a filled copy into an empty project", async () => {
    const before = (await request(app).get(url()).set(headers())).body.tasks;
    expect((await request(app).get(`${url()}/template`)).status).toBe(401);
    const download = await request(app).get(`${url()}/template`).set(headers()).buffer(true)
      .parse((res: any, callback: any) => { const chunks: Buffer[] = []; res.on("data", (c: Buffer) => chunks.push(c)); res.on("end", () => callback(null, Buffer.concat(chunks))); });
    expect(download.status).toBe(200);
    expect(download.headers["content-disposition"]).toContain("blank-project-schedule.xlsx");
    const book = new ExcelJS.Workbook(); await book.xlsx.load(download.body);
    const sheet = book.getWorksheet("Schedule")!;
    expect(sheet.getCell("B3").value).toBeNull();
    expect(sheet.getCell("C3").value).toBeNull();
    expect((await request(app).get(url()).set(headers())).body.tasks).toEqual(before);
    const denied = await request(app).post(`${url()}/import`).set(headers()).attach("file", await createBlankScheduleTemplate(), "blank.xlsx");
    expect(denied.status).toBe(400);
    expect(denied.body.error).toContain("already has schedule dates");
    const firstTaskRow = [...Array(sheet.rowCount - 1)].map((_, i) => sheet.getRow(i + 2)).find(r => r.getCell(7).value === "task")!;
    firstTaskRow.getCell(2).value = new Date(Date.UTC(2027, 0, 10));
    firstTaskRow.getCell(3).value = new Date(Date.UTC(2027, 0, 15));
    const filled = Buffer.from(await book.xlsx.writeBuffer());
    const target = `/api/scheduling/${fixture.projects[1]}`;
    const targetHeaders = { "x-test-org": fixture.orgs[1], "x-test-role": "designer" };
    const preview = await request(app).post(`${target}/import`).set(targetHeaders).attach("file", filled, "filled.xlsx");
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body).toMatchObject({ rows: 249, updates: 0, additions: 249 });
    expect((await db.select().from(tasks).where(eq(tasks.projectId, fixture.projects[1])))).toHaveLength(0);
    const saved = await request(app).post(`${target}/import`).set(targetHeaders).field("confirmToken", preview.body.token).attach("file", filled, "filled.xlsx");
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.tasks).toHaveLength(249);
    const dated = saved.body.tasks.find((row: any) => row.name === firstTaskRow.getCell(1).value);
    expect(dated).toMatchObject({ startDate: "2027-01-10", endDate: "2027-01-15" });
    const repeated = await request(app).post(`${target}/import`).set(targetHeaders).attach("file", filled, "filled.xlsx");
    expect(repeated.status).toBe(400);
    expect((await db.select().from(tasks).where(eq(tasks.projectId, fixture.projects[1])))).toHaveLength(249);
  });
  it("re-imports a Simple export without clearing detailed task fields or duplicating rows", async () => {
    await db.update(tasks).set({ category: "Preserve category", room: "Preserve room", owner: "Preserve owner", actualStartDate: "2026-10-01" }).where(eq(tasks.id, workId));
    const before = (await request(app).get(url()).set(headers())).body.tasks.find((t: any) => t.id === workId);
    const response = await request(app).get(`${url()}/export?format=xlsx&report=complete&view=simple`).set(headers()).buffer(true)
      .parse((res: any, callback: any) => { const chunks: Buffer[] = []; res.on("data", (c: Buffer) => chunks.push(c)); res.on("end", () => callback(null, Buffer.concat(chunks))); });
    expect(response.status).toBe(200);
    const book = new ExcelJS.Workbook(); await book.xlsx.load(response.body);
    const sheet = book.getWorksheet("Schedule")!;
    const row = [...Array(sheet.rowCount - 1)].map((_, i) => sheet.getRow(i + 2)).find(row => row.getCell(7).value === workId)!;
    row.getCell(6).value = "Edited in Simple Excel";
    const edited = Buffer.from(await book.xlsx.writeBuffer());
    const preview = await request(app).post(`${url()}/import`).set(headers()).attach("file", edited, "simple.xlsx");
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.additions).toBe(0);
    const saved = await request(app).post(`${url()}/import`).set(headers()).field("confirmToken", preview.body.token).attach("file", edited, "simple.xlsx");
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const after = saved.body.tasks.find((t: any) => t.id === workId);
    expect(after.remarks).toBe("Edited in Simple Excel");
    for (const field of ["category", "room", "owner", "actualStartDate", "actualCompletionDate", "revisedExpectedDate", "targetEndDate"]) expect(after[field], field).toBe(before[field]);
    expect(saved.body.tasks).toHaveLength(249);
  });
  it("fills an already-initialized blank checklist from the blank template and logs dashboard activities", async () => {
    const target = `/api/scheduling/${fixture.projects[1]}`;
    const targetHeaders = { "x-test-org": fixture.orgs[1], "x-test-role": "designer" };
    // Reset project 1 to an initialized checklist with all blank dates (like Little Gibbs).
    await db.delete(tasks).where(eq(tasks.projectId, fixture.projects[1]));
    await db.delete(projectSchedules).where(eq(projectSchedules.projectId, fixture.projects[1]));
    await db.delete(activityLog).where(eq(activityLog.projectId, fixture.projects[1]));
    const init = await request(app).post(`${target}/initialize`).set(targetHeaders).send({ confirm: true });
    expect(init.status).toBe(200);
    expect(init.body.tasks).toHaveLength(249);

    // Fill dates into a fresh blank template and import it onto the blank initialized checklist.
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await createBlankScheduleTemplate());
    const sheet = book.getWorksheet("Schedule")!;
    const firstTaskRow = [...Array(sheet.rowCount - 1)].map((_, i) => sheet.getRow(i + 2)).find(r => r.getCell(7).value === "task")!;
    firstTaskRow.getCell(2).value = "2027-02-01";
    firstTaskRow.getCell(3).value = "2027-02-10";
    const filled = Buffer.from(await book.xlsx.writeBuffer());

    const preview = await request(app).post(`${target}/import`).set(targetHeaders).attach("file", filled, "blank-filled.xlsx");
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body).toMatchObject({ rows: 249, updates: 1, additions: 0 });
    const saved = await request(app).post(`${target}/import`).set(targetHeaders).field("confirmToken", preview.body.token).attach("file", filled, "blank-filled.xlsx");
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.tasks).toHaveLength(249);
    const updated = saved.body.tasks.find((row: any) => row.name === firstTaskRow.getCell(1).value);
    expect(updated).toMatchObject({ startDate: "2027-02-01", endDate: "2027-02-10" });

    // Once dates exist, re-importing the blank template is blocked.
    const blocked = await request(app).post(`${target}/import`).set(targetHeaders).attach("file", filled, "blank-filled.xlsx");
    expect(blocked.status).toBe(400);

    // Verify both import and inline edits appear in Dashboard activity logs with orgId and taskId.
    const edit = await request(app).patch(`${target}/tasks`).set(targetHeaders).send({
      changes: [{ id: updated.id, revision: updated.revision, changes: { remarks: "Dashboard activity check" } }],
    });
    expect(edit.status).toBe(200);
    const logs = await db.select().from(activityLog).where(eq(activityLog.projectId, fixture.projects[1]));
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(logs.every(log => log.orgId === fixture.orgs[1] && log.activityType === "schedule" && Boolean((log.metadata as any)?.taskId))).toBe(true);
    expect(logs.some(log => log.fileName === "blank-filled.xlsx")).toBe(true);
    expect(logs.some(log => log.fileName === updated.name)).toBe(true);
  });
});
