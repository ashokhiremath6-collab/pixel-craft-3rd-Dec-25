import { Router, type Express, type RequestHandler } from "express";
import multer from "multer";
import { eq, and, isNull, or } from "drizzle-orm";
import { z, ZodError } from "zod";
import { requireAuth } from "../localAuth";
import { getEffectiveFeatureContext, hasFeatureOnProject } from "../projectFeatureAccess";
import { storage } from "../storage";
import { db } from "../db";
import { tasks, projectSchedules, projects, schedulingEvents, taskAlerts } from "@shared/schema";
import {
  acknowledgeScheduleTasks, addScheduleTask, assertScheduleProject, completeScheduleReview, configureSchedule,
  initializeSchedule, lockScheduleBaseline, refreshScheduleAlerts, saveScheduleChanges,
  scheduleHistory, scheduleWorkspace, type ScheduleScope,
} from "./service";
import { ScheduleError } from "./validation";
import { exportSchedule } from "./exports";
import { createBlankScheduleTemplate } from "./template";
import { previewScheduleImport, commitScheduleImport } from "./imports";

export function registerSchedulingRoutes(app: Express) {
  const run = (handler: (req: any, res: any, scope: ScheduleScope) => Promise<any>): RequestHandler => async (req, res) => {
    try { await handler(req, res, (req as any).scheduleScope); }
    catch (error: any) {
      const status = error instanceof ScheduleError ? error.status : error instanceof ZodError ? 400 : 500;
      if (status === 500) console.error("[Scheduling]", error);
      res.status(status).json({ error: error instanceof ZodError ? error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ") :
        status === 500 ? "The schedule could not be saved. Your changes have not been discarded. Please retry." : error.message });
    }
  };
  app.get("/api/scheduling/projects", requireAuth, run(async (req, res) => {
    const ctx = await getEffectiveFeatureContext(req);
    if (!ctx.orgId || !["admin", "designer", "project_manager"].includes(ctx.role)) throw new ScheduleError("Scheduling access denied.", 403);
    const allowed = await storage.getProjectsForUser(ctx.userId, ctx.role, ctx.orgId);
    res.json(allowed.filter(p => p.orgId === ctx.orgId && hasFeatureOnProject(ctx, p.id, "project_scheduling"))
      .map(p => ({ id: p.id, projectName: p.projectName })));
  }));
  // These are the existing notification URLs, now constrained to the active
  // user's workspace and accessible scheduling projects.
  app.get("/api/task-alerts/user/:userId", requireAuth, run(async (req, res) => {
    const ctx = await getEffectiveFeatureContext(req);
    if (!ctx.orgId || req.params.userId !== ctx.userId || !["admin", "designer", "project_manager"].includes(ctx.role)) {
      throw new ScheduleError("Alert access denied.", 403);
    }
    const rows = await db.select({ alert: taskAlerts, projectId: tasks.projectId }).from(taskAlerts)
      .innerJoin(tasks, eq(tasks.id, taskAlerts.taskId))
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(and(eq(taskAlerts.userId, ctx.userId), eq(taskAlerts.orgId, ctx.orgId), eq(projects.orgId, ctx.orgId), isNull(taskAlerts.resolvedAt)));
    res.json(rows.filter(r => ctx.accessibleProjectIds.has(r.projectId) && hasFeatureOnProject(ctx, r.projectId, "project_scheduling")).map(r => r.alert));
  }));
  app.put("/api/task-alerts/:id/read", requireAuth, run(async (req, res) => {
    const ctx = await getEffectiveFeatureContext(req);
    if (!ctx.orgId) throw new ScheduleError("Alert access denied.", 403);
    const [row] = await db.select({ alert: taskAlerts, projectId: tasks.projectId }).from(taskAlerts)
      .innerJoin(tasks, eq(tasks.id, taskAlerts.taskId))
      .where(and(eq(taskAlerts.id, req.params.id), eq(taskAlerts.orgId, ctx.orgId), eq(taskAlerts.userId, ctx.userId)));
    if (!row || !ctx.accessibleProjectIds.has(row.projectId) || !hasFeatureOnProject(ctx, row.projectId, "project_scheduling")) throw new ScheduleError("Alert not found.", 404);
    const [saved] = await db.update(taskAlerts).set({ isRead: true }).where(eq(taskAlerts.id, req.params.id)).returning();
    res.json(saved);
  }));
  const router = Router({ mergeParams: true });
  app.use("/api/scheduling/:projectId", requireAuth, async (req: any, res, next) => {
    try {
      const ctx = await getEffectiveFeatureContext(req);
      if (!ctx.orgId || !["admin", "designer", "project_manager"].includes(ctx.role) ||
          !ctx.accessibleProjectIds.has(req.params.projectId) || !hasFeatureOnProject(ctx, req.params.projectId, "project_scheduling")) {
        return res.status(403).json({ error: "Project scheduling access denied in this workspace." });
      }
      req.scheduleScope = { orgId: ctx.orgId, projectId: req.params.projectId, userId: ctx.userId, role: ctx.role };
      await assertScheduleProject(req.scheduleScope);
      next();
    } catch (error: any) {
      res.status(error instanceof ScheduleError ? error.status : 500).json({ error: error instanceof ScheduleError ? error.message : "Unable to verify scheduling access." });
    }
  }, router);
  const respond = async (res: any, scope: ScheduleScope) => res.json(await scheduleWorkspace(scope));
  router.get("/", run(async (_req, res, scope) => respond(res, scope)));
  router.get("/template", run(async (_req, res) => {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="blank-project-schedule.xlsx"');
    res.setHeader("Cache-Control", "private, no-store");
    res.send(await createBlankScheduleTemplate());
  }));
  router.post("/initialize", run(async (req, res, scope) => {
    const result = await initializeSchedule(scope, req.body?.confirm === true);
    if (req.body?.confirm === true) return respond(res, scope);
    res.json(result);
  }));
  router.post("/tasks", run(async (req, res, scope) => { await addScheduleTask(scope, req.body); return respond(res, scope); }));
  router.patch("/tasks", run(async (req, res, scope) => { await saveScheduleChanges(scope, req.body); return respond(res, scope); }));
  router.post("/review/ack", run(async (req, res, scope) => { await acknowledgeScheduleTasks(scope, req.body); return respond(res, scope); }));
  router.post("/review/complete", run(async (req, res, scope) => { await completeScheduleReview(scope, req.body); return respond(res, scope); }));
  router.patch("/settings", run(async (req, res, scope) => { await configureSchedule(scope, req.body); return respond(res, scope); }));
  router.post("/baseline", run(async (req, res, scope) => { await lockScheduleBaseline(scope, req.body); return respond(res, scope); }));
  router.get("/history", run(async (_req, res, scope) => res.json(await scheduleHistory(scope))));
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
  router.post("/import", (req, res, next) => upload.single("file")(req, res, error => {
    if (error) return res.status(400).json({ error: "Choose one Excel or CSV file, no larger than 5 MB." });
    next();
  }), run(async (req, res, scope) => {
    if (!req.file || !/\.(xlsx|xls|csv)$/i.test(req.file.originalname)) throw new ScheduleError("Choose an Excel or CSV file.");
    if (req.body.confirmToken) {
      await commitScheduleImport(scope, req.file.buffer, String(req.body.confirmToken), req.file.originalname);
      await refreshScheduleAlerts(scope);
      return respond(res, scope);
    }
    const preview = await previewScheduleImport(scope, req.file.buffer);
    res.json({ token: preview.token, rows: preview.total, updates: preview.updates.length, additions: preview.additions.length });
  }));
  router.post("/alerts/run", run(async (_req, res, scope) => { await refreshScheduleAlerts(scope); return respond(res, scope); }));
  router.get("/export", run(async (req, res, scope) => {
    const result = await exportSchedule(await scheduleWorkspace(scope), String(req.query.report || "complete"), String(req.query.format || "xlsx"), String(req.query.view || "detailed"));
    res.setHeader("Content-Type", result.mime);
    res.setHeader("Content-Disposition", `attachment; filename="schedule-${req.query.report || "complete"}-${req.query.view || "detailed"}.${req.query.format || "xlsx"}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(result.bytes);
  }));
}

/** Existing API URLs cannot bypass revision checking or immutable baseline history. */
export function protectLegacyScheduleWrites(app: Express) {
  const guard: RequestHandler = async (req: any, res, next) => {
    const readOnly = ["GET", "HEAD", "OPTIONS"].includes(req.method);
    try {
      const ctx = await getEffectiveFeatureContext(req);
      if (!ctx.orgId || !["admin", "designer", "project_manager"].includes(ctx.role)) return res.status(403).json({ error: "Scheduling edits require staff access." });
      const ids = z.array(z.string().min(1).max(200)).max(5000).parse(
        req.body?.taskIds || (req.params.taskId || req.params.id ? [req.params.taskId || req.params.id] : []),
      );
      let projectId = req.params.projectId || req.body?.projectId;
      const ownedTasks = ids.length ? await db.select().from(tasks).where(or(...ids.map((id: string) => eq(tasks.id, id)))) : [];
      if (ownedTasks.length) projectId = ownedTasks[0].projectId;
      const scheduleId = req.params.scheduleId;
      if (scheduleId) {
        const [schedule] = await db.select().from(projectSchedules).where(eq(projectSchedules.id, scheduleId));
        projectId = schedule?.projectId;
      }
      if (!projectId) return next(); // Multipart import is checked after parsing, in the existing handler.
      const [project] = await db.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.orgId, ctx.orgId)));
      if (!project || !ctx.accessibleProjectIds.has(projectId) || !hasFeatureOnProject(ctx, projectId, "project_scheduling") ||
          ownedTasks.some(t => t.projectId !== projectId)) return res.status(403).json({ error: "Scheduling access denied." });
      if (readOnly) return next();
      const schedules = await db.select().from(projectSchedules).where(eq(projectSchedules.projectId, projectId));
      // Legacy imports and task tools remain available for untouched schedules.
      // Once a checklist is adopted or a baseline is locked, all edits must use the checked grid.
      const [adopted] = await db.select({ id: schedulingEvents.id }).from(schedulingEvents).where(and(
        eq(schedulingEvents.projectId, projectId), eq(schedulingEvents.orgId, ctx.orgId),
      )).limit(1);
      const managed = !!adopted || schedules.some(s => s.sourceKind === "checklist" || s.baselineLockedAt);
      if (managed) return res.status(409).json({ error: "Use the project schedule spreadsheet to edit this checklist; legacy tools cannot bypass its history and revision checks." });
      next();
    } catch { res.status(500).json({ error: "Unable to verify scheduling edit access." }); }
  };
  app.use("/api/tasks/project/:projectId", requireAuth, guard);
  app.use("/api/schedules/project/:projectId", requireAuth, guard);
  app.use("/api/projects/:projectId/critical-path", requireAuth, guard);
  app.use("/api/tasks", requireAuth, guard);
  // Express mount params do not contain the remainder of the path: install explicit matches.
  app.use("/api/tasks/:id", requireAuth, guard);
  app.use("/api/schedules/:scheduleId", requireAuth, guard);
}
