import { and, asc, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { activityLog, tasks, projectSchedules, schedulingEvents, projects, rooms, vendorCategories, taskAlerts, users, type Task } from "@shared/schema";
import { applicable, dayDifference, outstanding, reviewState, rowKind, scheduleToday, taskAlertsFor, ALERT_LABELS, type ScheduleWorkspace } from "@shared/scheduling";
import { readScheduleMaster } from "./master";
import { batchSchema, patchSchema, ScheduleError, validatedTaskPatch } from "./validation";
import { z } from "zod";

export type ScheduleScope = { orgId: string; projectId: string; userId: string; role: string };
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const projectWhere = (scope: ScheduleScope) => and(eq(tasks.projectId, scope.projectId), or(eq(tasks.orgId, scope.orgId), isNull(tasks.orgId)));
export async function assertScheduleProject(scope: ScheduleScope, tx: typeof db | Tx = db) {
  const [project] = await tx.select({ id: projects.id }).from(projects)
    .where(and(eq(projects.id, scope.projectId), eq(projects.orgId, scope.orgId)));
  if (!project) throw new ScheduleError("Project not found in this workspace.", 404);
}
async function lockProject(tx: Tx, scope: ScheduleScope) {
  // A single project lock serializes checklist initialization, edits, reviews and alert runs.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${scope.orgId}), hashtext(${scope.projectId}))`);
  await assertScheduleProject(scope, tx);
}
async function records(scope: ScheduleScope, tx: typeof db | Tx = db) {
  const rows = await tx.select().from(tasks).where(projectWhere(scope))
    .orderBy(asc(tasks.rowIndex), asc(tasks.createdAt), asc(tasks.id));
  const schedules = await tx.select().from(projectSchedules)
    .where(and(eq(projectSchedules.projectId, scope.projectId), or(eq(projectSchedules.orgId, scope.orgId), isNull(projectSchedules.orgId))))
    .orderBy(desc(projectSchedules.uploadedAt));
  return { rows, schedules };
}
function currentSchedule(schedules: Awaited<ReturnType<typeof records>>["schedules"]) {
  return schedules.find(s => s.status === "active") || schedules[0];
}
async function event(tx: Tx, scope: ScheduleScope, eventType: string, before: unknown, after: unknown, task?: Task, reason?: string) {
  await tx.insert(schedulingEvents).values({
    projectId: scope.projectId, orgId: scope.orgId, actorId: scope.userId, eventType, before, after, taskId: task?.id ?? null,
    scheduleId: task?.scheduleId ?? null, reason: reason ?? null,
  });
}
export type ScheduleFieldChange = { group: string; label: string };

const SCHEDULE_ACTIVITY_COALESCE_MS = 15 * 60 * 1000;

export function describeSchedulePatchFields(
  previous: Partial<Task>,
  patch: Record<string, unknown>,
): ScheduleFieldChange[] {
  const byGroup = new Map<string, string>();
  for (const [field, value] of Object.entries(patch)) {
    const old = previous[field as keyof Task];
    const changed = (field === "progressPercentage" || field === "duration")
      ? Number(old) !== Number(value)
      : old !== value;
    if (!changed) continue;
    if (field === "startDate" || field === "endDate" || field === "targetStartDate" || field === "targetEndDate" || field === "duration") {
      byGroup.set("dates", "dates");
    } else if (field === "progressPercentage") {
      byGroup.set("progress", `progress ${Number(value)}%`);
    } else if (field === "status") {
      byGroup.set("status", `status ${String(value)}`);
    } else if (field === "assignedTo") {
      byGroup.set("assignee", "assignee");
    } else if (field === "name") {
      byGroup.set("name", "name");
    } else if (field === "notes" || field === "remarks") {
      byGroup.set("notes", "notes");
    } else if (field === "category" || field === "room") {
      byGroup.set("scope", "category/room");
    } else if (field === "isApplicable") {
      byGroup.set("applicability", value ? "marked applicable" : "marked N/A");
    } else {
      byGroup.set("details", "details");
    }
  }
  return Array.from(byGroup.entries()).map(([group, label]) => ({ group, label }));
}

export function mergeScheduleFieldChanges(
  existing: ScheduleFieldChange[],
  incoming: ScheduleFieldChange[],
): ScheduleFieldChange[] {
  const merged = new Map<string, string>();
  for (const item of existing) merged.set(item.group, item.label);
  for (const item of incoming) merged.set(item.group, item.label);
  return Array.from(merged.entries()).map(([group, label]) => ({ group, label }));
}

export function formatScheduleTaskUpdateDescription(
  taskName: string,
  changes: ScheduleFieldChange[],
): string {
  if (changes.length === 0) return `Updated schedule task "${taskName}"`;
  return `Updated "${taskName}" (${changes.map(c => c.label).join(", ")})`;
}

export async function recordScheduleActivity(
  scope: ScheduleScope,
  details: {
    fileName: string;
    description: string;
    taskId?: string;
    extraMeta?: Record<string, unknown>;
    coalesceTaskUpdate?: boolean;
    changedFields?: ScheduleFieldChange[];
  },
) {
  try {
    const now = new Date();
    if (details.coalesceTaskUpdate && details.taskId) {
      const cutoff = new Date(now.getTime() - SCHEDULE_ACTIVITY_COALESCE_MS);
      const [recent] = await db
        .select()
        .from(activityLog)
        .where(and(
          eq(activityLog.orgId, scope.orgId),
          eq(activityLog.projectId, scope.projectId),
          eq(activityLog.userId, scope.userId),
          eq(activityLog.activityType, "schedule"),
          gte(activityLog.createdAt, cutoff),
          sql`${activityLog.metadata}->>'taskId' = ${details.taskId}`,
          sql`COALESCE(${activityLog.metadata}->>'action', 'task_updated') = 'task_updated'`,
          sql`COALESCE((${activityLog.metadata}->>'updatedCount')::int, 1) = 1`,
        ))
        .orderBy(desc(activityLog.createdAt))
        .limit(1);

      if (recent) {
        const prevMeta = (recent.metadata && typeof recent.metadata === "object"
          ? recent.metadata
          : {}) as Record<string, unknown>;
        const prevFields = Array.isArray(prevMeta.changedFields)
          ? (prevMeta.changedFields as ScheduleFieldChange[])
          : [];
        const mergedFields = mergeScheduleFieldChanges(prevFields, details.changedFields ?? []);
        const nextEditCount = (typeof prevMeta.editCount === "number" ? prevMeta.editCount : 1) + 1;
        await db
          .update(activityLog)
          .set({
            fileName: details.fileName,
            description: formatScheduleTaskUpdateDescription(details.fileName, mergedFields),
            createdAt: now,
            metadata: {
              ...prevMeta,
              projectId: scope.projectId,
              taskId: details.taskId,
              action: "task_updated",
              updatedCount: 1,
              editCount: nextEditCount,
              changedFields: mergedFields,
            },
          })
          .where(eq(activityLog.id, recent.id));
        return;
      }
    }

    const user = await storage.getUser(scope.userId);
    const userName = user
      ? [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || "Team Member"
      : "Team Member";
    await storage.createActivity({
      userId: scope.userId,
      userName,
      userEmail: user?.email ?? null,
      orgId: scope.orgId,
      projectId: scope.projectId,
      activityType: "schedule",
      fileName: details.fileName,
      description: details.description,
      metadata: {
        projectId: scope.projectId,
        ...(details.taskId ? { taskId: details.taskId } : {}),
        ...(details.coalesceTaskUpdate ? { action: "task_updated", editCount: 1, changedFields: details.changedFields ?? [] } : {}),
        ...(details.extraMeta ?? {}),
      },
    });
  } catch (error) {
    console.error("[Scheduling] Failed to record dashboard activity:", error);
  }
}
export async function scheduleWorkspace(scope: ScheduleScope): Promise<ScheduleWorkspace> {
  await assertScheduleProject(scope);
  const { rows, schedules } = await records(scope);
  const [workspaceUsers, categoryRows, roomRows] = await Promise.all([
    storage.getActiveWorkspaceUsers(scope.orgId),
    db.select({ name: vendorCategories.name }).from(vendorCategories).where(eq(vendorCategories.orgId, scope.orgId)),
    db.select({ name: rooms.name }).from(rooms).where(and(eq(rooms.projectId, scope.projectId), eq(rooms.orgId, scope.orgId))),
  ]);
  const members: ScheduleWorkspace["members"] = [];
  for (const user of workspaceUsers) {
    const role = await storage.getUserRoleForOrg(user.id, scope.orgId);
    if (!["admin", "designer", "project_manager"].includes(role?.role || "")) continue;
    const assigned = await storage.getProjectsForUser(user.id, role!.role, scope.orgId);
    if (assigned.some(p => p.id === scope.projectId)) members.push({
      id: user.id, name: [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || user.id,
    });
  }
  const today = scheduleToday();
  return {
    tasks: rows, schedules, today, canEdit: ["admin", "designer", "project_manager"].includes(scope.role),
    categories: Array.from(new Set([...categoryRows.map(r => r.name), ...rows.map(r => r.category).filter((v): v is string => !!v)])),
    rooms: Array.from(new Set([...roomRows.map(r => r.name), ...rows.map(r => r.room).filter((v): v is string => !!v)])),
    members, review: reviewState(rows, currentSchedule(schedules), today),
    reminderService: { active: false, message: "Background reminders and live email are not activated. An independent scheduler and any recurring cost require separate approval." },
  };
}
export async function initializeSchedule(scope: ScheduleScope, confirm = false) {
  return db.transaction(async tx => {
    await lockProject(tx, scope);
    const { rows, schedules } = await records(scope, tx);
    const master = readScheduleMaster();
    const keys = new Set(rows.map(r => r.sourceKey).filter(Boolean));
    // Match legacy master rows conservatively without changing their source IDs or text.
    const legacy = new Map<string, number>();
    for (const row of rows.filter(r => !r.sourceKey)) {
      const key = `${row.taskId || ""}|${row.name}|${row.outlineLevel || ""}`;
      legacy.set(key, (legacy.get(key) || 0) + 1);
    }
    const missing = master.filter(row => {
      if (keys.has(row.sourceKey)) return false;
      const key = `${row.taskId || ""}|${row.name}|${row.outlineLevel || ""}`;
      if (legacy.get(key)) { legacy.set(key, legacy.get(key)! - 1); return false; }
      return true;
    });
    const preview = {
      existing: rows.length, missing: missing.length, tasks: missing.filter(r => r.rowKind === "task").length,
      headings: missing.filter(r => r.rowKind === "heading").length, references: missing.filter(r => r.rowKind === "reference").length,
      rows: missing.map(({ name, rowKind, sourceKey }) => ({ name, rowKind, sourceKey })),
    };
    if (!confirm) return preview;
    if (!missing.length) return { initialized: false };
    let schedule = currentSchedule(schedules);
    if (!schedule) {
      [schedule] = await tx.insert(projectSchedules).values({
        projectId: scope.projectId, orgId: scope.orgId, fileName: "Master checklist",
        filePath: null, sourceKind: "checklist",
      }).returning();
    }
    const offset = rows.length ? Math.max(...rows.map(r => r.rowIndex ?? 0)) + 1 : 0;
    await tx.insert(tasks).values(missing.map(row => ({
      ...row, rowIndex: offset + row.rowIndex, scheduleId: schedule.id, projectId: scope.projectId, orgId: scope.orgId,
    })));
    await event(tx, scope, "checklist_initialized", { count: rows.length }, { added: missing.length, master: "gantt_template.xlsx" });
    return { initialized: true };
  });
}
async function validateAssignee(scope: ScheduleScope, id: string | null | undefined) {
  if (!id) return;
  const role = await storage.getUserRoleForOrg(id, scope.orgId);
  if (!role || !["admin", "designer", "project_manager"].includes(role.role)) throw new ScheduleError("Choose an active staff member of this workspace.");
  const allowed = await storage.getProjectsForUser(id, role.role, scope.orgId);
  if (!allowed.some(p => p.id === scope.projectId)) throw new ScheduleError("The responsible person must have access to this project.");
}
export async function saveScheduleChanges(scope: ScheduleScope, raw: unknown, options?: { skipActivity?: boolean }) {
  const input = batchSchema.parse(raw);
  for (const id of Array.from(new Set(input.changes.map(c => c.changes.assignedTo).filter(Boolean)))) await validateAssignee(scope, id);
  const changedEntries: Array<{ task: Task; fields: ScheduleFieldChange[] }> = [];
  await db.transaction(async tx => {
    await lockProject(tx, scope);
    const { rows, schedules } = await records(scope, tx);
    const byId = new Map(rows.map(r => [r.id, r]));
    const now = new Date();
    const updates = input.changes.map(change => {
      const previous = byId.get(change.id);
      if (!previous) throw new ScheduleError("One of the tasks does not belong to this project.", 404);
      if (previous.revision !== change.revision) throw new ScheduleError(`${previous.name} was changed by someone else. Reload before retrying. Your edits have not been discarded.`, 409);
      const patch: any = validatedTaskPatch(previous, change.changes, now);
      const schedule = schedules.find(s => s.id === previous.scheduleId) || currentSchedule(schedules);
      const datesChanged = ["startDate", "endDate"].some(key => key in patch && patch[key] !== previous[key as keyof Task]);
      if (schedule?.baselineLockedAt && datesChanged) {
        if (!input.confirmBaselineChange || !input.baselineReason) throw new ScheduleError("Original dates are locked. Confirm an authorized baseline amendment with a reason.", 409);
        if ("startDate" in patch) patch.targetStartDate = patch.startDate;
        if ("endDate" in patch) patch.targetEndDate = patch.endDate;
      }
      const fields = describeSchedulePatchFields(previous, patch);
      return { previous, patch, fields, changed: fields.length > 0, baselineAmended: !!(schedule?.baselineLockedAt && datesChanged) };
    });
    // Validate the whole batch before performing any writes.
    for (const { previous, patch, fields, changed, baselineAmended } of updates) {
      if (!changed) continue;
      await tx.update(tasks).set({
        ...patch, revision: previous.revision + 1, updatedAt: now, lastStatusAt: now, lastStatusBy: scope.userId,
      }).where(and(eq(tasks.id, previous.id), projectWhere(scope)));
      await event(tx, scope, baselineAmended ? "baseline_amended" : "task_updated", previous, { ...previous, ...patch }, previous, input.baselineReason);
      changedEntries.push({ task: { ...previous, ...patch }, fields });
    }
    await refreshScheduleAlerts(scope, tx);
  });
  if (changedEntries.length > 0 && !options?.skipActivity) {
    const first = changedEntries[0];
    const isSingle = changedEntries.length === 1;
    await recordScheduleActivity(scope, {
      fileName: isSingle ? first.task.name : `${changedEntries.length} schedule tasks updated`,
      description: isSingle
        ? formatScheduleTaskUpdateDescription(first.task.name, first.fields)
        : `Updated ${changedEntries.length} schedule tasks (including "${first.task.name}")`,
      taskId: first.task.id,
      coalesceTaskUpdate: isSingle,
      changedFields: isSingle ? first.fields : undefined,
      extraMeta: { updatedCount: changedEntries.length },
    });
  }
}
export async function addScheduleTask(scope: ScheduleScope, raw: unknown) {
  const patch = patchSchema.required({ name: true }).parse(raw);
  await validateAssignee(scope, patch.assignedTo);
  let createdTask: Task | null = null;
  await db.transaction(async tx => {
    await lockProject(tx, scope);
    const { rows, schedules } = await records(scope, tx);
    let schedule = currentSchedule(schedules);
    if (!schedule) {
      [schedule] = await tx.insert(projectSchedules).values({
        projectId: scope.projectId, orgId: scope.orgId, fileName: "Project checklist", sourceKind: "checklist",
      }).returning();
    }
    // Validate against a genuine newly-inserted row; transaction rolls back on any invalid input.
    const [created] = await tx.insert(tasks).values({
      name: patch.name, projectId: scope.projectId, orgId: scope.orgId, scheduleId: schedule.id,
      rowKind: "task", rowIndex: Math.max(-1, ...rows.map(r => r.rowIndex ?? 0)) + 1,
    }).returning();
    const normalized = validatedTaskPatch(created, patch);
    const [saved] = await tx.update(tasks).set({ ...normalized, lastStatusAt: new Date(), lastStatusBy: scope.userId }).where(eq(tasks.id, created.id)).returning();
    createdTask = saved;
    await event(tx, scope, "task_created", null, saved, saved);
    await refreshScheduleAlerts(scope, tx);
  });
  if (createdTask) {
    const saved = createdTask as Task;
    await recordScheduleActivity(scope, {
      fileName: saved.name,
      description: `Added schedule task "${saved.name}"`,
      taskId: saved.id,
    });
  }
}
export async function acknowledgeScheduleTasks(scope: ScheduleScope, raw: unknown) {
  const { ids, revisions } = z.object({
    ids: z.array(z.string()).min(1).max(5000), revisions: z.record(z.number().int().nonnegative()),
  }).strict().parse(raw);
  await db.transaction(async tx => {
    await lockProject(tx, scope);
    const { rows } = await records(scope, tx);
    const selected = rows.filter(r => ids.includes(r.id));
    if (selected.length !== new Set(ids).size || selected.some(r => !outstanding(r))) throw new ScheduleError("Select outstanding project tasks only.");
    if (selected.some(r => revisions[r.id] !== r.revision)) throw new ScheduleError("Tasks changed during review. Reload and review the latest values.", 409);
    const now = new Date();
    for (const row of selected) {
      await tx.update(tasks).set({ lastAcknowledgedAt: now, lastAcknowledgedBy: scope.userId, revision: row.revision + 1 })
        .where(eq(tasks.id, row.id));
      await event(tx, scope, "review_acknowledged", { revision: row.revision }, { acknowledgedAt: now }, row);
    }
    await refreshScheduleAlerts(scope, tx);
  });
}
export async function completeScheduleReview(scope: ScheduleScope, raw: unknown) {
  const { periodStart } = z.object({ periodStart: z.string().datetime() }).strict().parse(raw);
  await db.transaction(async tx => {
    await lockProject(tx, scope);
    const { rows, schedules } = await records(scope, tx);
    const schedule = currentSchedule(schedules);
    if (!schedule) throw new ScheduleError("Create a schedule first.");
    const review = reviewState(rows, schedule, scheduleToday());
    if (review.periodStart !== periodStart) throw new ScheduleError("Another review was completed. Reload this review.", 409);
    if (review.remainingIds.length) throw new ScheduleError(`Update or acknowledge all ${review.remainingIds.length} remaining tasks before completing the review.`, 409);
    await tx.update(projectSchedules).set({ lastReviewAt: new Date(), lastReviewBy: scope.userId }).where(eq(projectSchedules.id, schedule.id));
    await event(tx, scope, "review_completed", { periodStart }, { tasks: review.outstandingIds.length });
    await refreshScheduleAlerts(scope, tx);
  });
}
export async function configureSchedule(scope: ScheduleScope, raw: unknown) {
  const values = z.object({ reviewIntervalDays: z.number().int().min(1).max(365) }).strict().parse(raw);
  await db.transaction(async tx => {
    await lockProject(tx, scope);
    const { schedules } = await records(scope, tx);
    const schedule = currentSchedule(schedules);
    if (!schedule) throw new ScheduleError("Create a schedule first.");
    await tx.update(projectSchedules).set(values).where(eq(projectSchedules.id, schedule.id));
    await event(tx, scope, "review_settings_updated", { reviewIntervalDays: schedule.reviewIntervalDays }, values);
    await refreshScheduleAlerts(scope, tx);
  });
}
export async function lockScheduleBaseline(scope: ScheduleScope, raw: unknown) {
  z.object({ action: z.literal("lock"), confirmed: z.literal(true) }).strict().parse(raw);
  await db.transaction(async tx => {
    await lockProject(tx, scope);
    const { rows, schedules } = await records(scope, tx);
    if (!schedules.length) throw new ScheduleError("Create a schedule first.");
    if (schedules.every(s => !!s.baselineLockedAt)) return;
    for (const row of rows.filter(r => applicable(r))) {
      const start = row.targetStartDate || row.startDate, end = row.targetEndDate || row.endDate;
      if (start && end && end < start) throw new ScheduleError(`${row.name}: review its original dates before locking.`);
      await tx.update(tasks).set({ targetStartDate: start, targetEndDate: end, revision: row.revision + 1 }).where(eq(tasks.id, row.id));
    }
    for (const schedule of schedules.filter(s => !s.baselineLockedAt)) {
      await tx.update(projectSchedules).set({ baselineLockedAt: new Date(), baselineLockedBy: scope.userId }).where(eq(projectSchedules.id, schedule.id));
    }
    await event(tx, scope, "baseline_locked", null, rows.map(r => ({ id: r.id, name: r.name, start: r.targetStartDate || r.startDate, finish: r.targetEndDate || r.endDate })));
    await refreshScheduleAlerts(scope, tx);
  });
}
export async function scheduleHistory(scope: ScheduleScope) {
  const events = await db.select().from(schedulingEvents).where(and(eq(schedulingEvents.projectId, scope.projectId), eq(schedulingEvents.orgId, scope.orgId)))
    .orderBy(desc(schedulingEvents.createdAt)).limit(1000);
  const ids = Array.from(new Set(events.map(e => e.actorId)));
  const actors = ids.length ? await db.select({ id: users.id, firstName: users.firstName, lastName: users.lastName }).from(users).where(inArray(users.id, ids)) : [];
  return events.map(e => {
    const actor = actors.find(a => a.id === e.actorId);
    return { ...e, actorName: actor ? [actor.firstName, actor.lastName].filter(Boolean).join(" ") || "Workspace member" : "Workspace member" };
  });
}
/** Also callable by the independent command; no browser or email delivery is needed. */
export async function refreshScheduleAlerts(scope: ScheduleScope, transaction?: Tx) {
  if (!transaction) return db.transaction(async tx => { await lockProject(tx, scope); await refreshScheduleAlerts(scope, tx); });
  const tx = transaction;
  const { rows, schedules } = await records(scope, tx);
  const schedule = currentSchedule(schedules);
  const today = scheduleToday();
  const interval = schedule?.reviewIntervalDays || 7;
  const existing = await tx.select().from(taskAlerts).where(and(eq(taskAlerts.orgId, scope.orgId), inArray(taskAlerts.taskId, rows.map(r => r.id))));
  const validKeys = new Set<string>();
  for (const row of rows) {
    // Never broadcast to all staff; an unassigned row remains visible in the project's Alerts tab.
    if (!row.assignedTo) continue;
    const role = await storage.getUserRoleForOrg(row.assignedTo, scope.orgId);
    if (!role || !["admin", "designer", "project_manager"].includes(role.role)) continue;
    const allowed = await storage.getProjectsForUser(row.assignedTo, role.role, scope.orgId);
    if (!allowed.some(p => p.id === scope.projectId)) continue;
    for (const type of taskAlertsFor(row, today, interval)) {
      const reviewAnchor = scheduleToday(new Date(schedule?.lastReviewAt || schedule?.uploadedAt || row.createdAt));
      const period = Math.floor(Math.max(0, dayDifference(today, reviewAnchor)) / interval);
      // Unchanged date alerts stay deduplicated; an ignored stale review can
      // remind again next review period without creating one alert per run.
      const key = `${scope.orgId}:${scope.projectId}:${row.id}:${row.assignedTo}:${type}${type === "stale" ? `:${period}` : ""}`;
      validKeys.add(key);
      const previous = existing.find(a => a.reminderKey === key);
      const message = `${ALERT_LABELS[type]}: ${row.name}`;
      if (!previous) await tx.insert(taskAlerts).values({
        taskId: row.id, userId: row.assignedTo, orgId: scope.orgId, alertType: type, message, reminderKey: key,
      }).onConflictDoNothing({ target: taskAlerts.reminderKey });
      else if (previous.resolvedAt) await tx.update(taskAlerts).set({ resolvedAt: null, isRead: false, triggeredAt: new Date(), message }).where(eq(taskAlerts.id, previous.id));
    }
  }
  const obsolete = existing.filter(a => a.reminderKey && !a.resolvedAt && !validKeys.has(a.reminderKey)).map(a => a.id);
  if (obsolete.length) await tx.update(taskAlerts).set({ resolvedAt: new Date() }).where(inArray(taskAlerts.id, obsolete));
}
