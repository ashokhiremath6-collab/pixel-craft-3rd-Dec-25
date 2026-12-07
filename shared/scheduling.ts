import type { Task, ProjectSchedule } from "./schema";

export const SCHEDULE_STATUSES = ["not_started", "in_progress", "on_hold", "completed", "not_applicable"] as const;
export const STATUS_LABELS: Record<string, string> = {
  not_started: "Not Started", in_progress: "In Progress", on_hold: "On Hold",
  completed: "Completed", not_applicable: "Not Applicable",
};
export type ScheduleStatus = typeof SCHEDULE_STATUSES[number];
export type ScheduleRow = Task;
export const ALERT_LABELS: Record<string, string> = {
  upcoming: "Due within 15 days", overdue: "Overdue", delayed: "Delayed start",
  stale: "Status review needed", unscheduled: "Unscheduled",
};
export type ScheduleAlert = keyof typeof ALERT_LABELS;
export type ScheduleWorkspace = {
  tasks: Task[]; schedules: ProjectSchedule[]; today: string; canEdit: boolean;
  members: { id: string; name: string }[];
  categories: string[]; rooms: string[];
  review: { due: boolean; periodStart: string; outstandingIds: string[]; remainingIds: string[]; nextDue: string };
  reminderService: { active: false; message: string };
};
export const EDITABLE_FIELDS = [
  "name", "description", "category", "subcategory", "phase", "room", "owner", "assignedTo",
  "startDate", "endDate", "status", "progressPercentage", "actualStartDate",
  "actualCompletionDate", "revisedExpectedDate", "remarks", "included",
] as const;
export type ScheduleEditableField = typeof EDITABLE_FIELDS[number];
export type SchedulePatch = Partial<Pick<Task, ScheduleEditableField>>;
export type ScheduleChange = { id: string; revision: number; changes: SchedulePatch };

/** No inferred locale conversions: these are ISO calendar days in Asia/Kolkata. */
export function scheduleToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}
export function dayDifference(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
}
export function durationDays(start?: string | null, end?: string | null): number | null {
  return start && end ? dayDifference(end, start) + 1 : null;
}
export function rowKind(task: Pick<Task, "name"> & Partial<Pick<Task, "rowKind" | "outlineLevel">>): "heading" | "reference" | "task" {
  if (task.rowKind === "heading" || task.rowKind === "reference" || task.rowKind === "task") return task.rowKind;
  if (/^LINK\s*[•:\-]/i.test(task.name)) return "reference";
  if (/^(PHASE|PACKAGE|EXECUTE)\s*[•:\-]/i.test(task.name)) return "heading";
  return "task";
}
export function normalizedStatus(task: Pick<Task, "status" | "progressPercentage">): ScheduleStatus {
  const status = task.status.trim().toLowerCase().replace(/[ -]+/g, "_");
  if (status === "blocked") return "on_hold";
  if (status === "overdue") return Number(task.progressPercentage) >= 100 ? "completed" : Number(task.progressPercentage) > 0 ? "in_progress" : "not_started";
  return SCHEDULE_STATUSES.includes(status as ScheduleStatus) ? status as ScheduleStatus : "not_started";
}
export function applicable(task: Task): boolean {
  return rowKind(task) === "task" && task.included !== false && normalizedStatus(task) !== "not_applicable";
}
export function outstanding(task: Task): boolean {
  return applicable(task) && normalizedStatus(task) !== "completed";
}
export function originalStart(task: Task): string | null { return task.targetStartDate || task.startDate; }
export function originalEnd(task: Task): string | null { return task.targetEndDate || task.endDate; }
export function taskAlertsFor(task: Task, today: string, interval = 7): ScheduleAlert[] {
  if (!outstanding(task)) return [];
  const alerts: ScheduleAlert[] = [];
  const start = originalStart(task), finish = originalEnd(task);
  if (!task.startDate || !task.endDate) alerts.push("unscheduled");
  if (finish && finish < today) alerts.push("overdue");
  if (finish && finish >= today && finish <= addDays(today, 15)) alerts.push("upcoming");
  if (start && start < today && !task.actualStartDate && Number(task.progressPercentage || 0) === 0 && normalizedStatus(task) !== "in_progress") alerts.push("delayed");
  const latest = [task.lastStatusAt, task.lastAcknowledgedAt, task.createdAt].filter(Boolean).map(v => new Date(v!).getTime());
  const cutoff = Date.parse(`${addDays(today, -interval)}T00:00:00+05:30`);
  if (Math.max(...latest) <= cutoff) alerts.push("stale");
  return alerts;
}
export function reviewState(rows: Task[], schedule: ProjectSchedule | undefined, today: string) {
  const periodStart = new Date(schedule?.lastReviewAt || schedule?.uploadedAt || `${today}T00:00:00+05:30`).toISOString();
  const interval = schedule?.reviewIntervalDays || 7;
  const active = rows.filter(outstanding);
  const remaining = active.filter(t => Math.max(
    t.lastStatusAt ? new Date(t.lastStatusAt).getTime() : 0,
    t.lastAcknowledgedAt ? new Date(t.lastAcknowledgedAt).getTime() : 0,
  ) <= Date.parse(periodStart));
  const nextDue = addDays(scheduleToday(new Date(periodStart)), interval);
  const due = today >= nextDue;
  // A completed weekly review stays complete until its next review window.
  // Otherwise completing it immediately makes the same unchanged rows look
  // unreviewed again, because their acknowledgements precede lastReviewAt.
  const remainingIds = schedule?.lastReviewAt && !due ? [] : remaining.map(t => t.id);
  return { due, periodStart, outstandingIds: active.map(t => t.id), remainingIds, nextDue };
}
export function scheduleSummary(rows: Task[], today: string, interval = 7) {
  const active = rows.filter(applicable);
  const count = (status: ScheduleStatus) => active.filter(t => normalizedStatus(t) === status).length;
  const latest = (dates: (string | null | undefined)[]) => dates.filter(Boolean).sort().at(-1) || null;
  return {
    applicable: active.length, completed: count("completed"), in_progress: count("in_progress"),
    not_started: count("not_started"), on_hold: count("on_hold"),
    progress: active.length ? Math.round(active.reduce((s, t) => s + Number(t.progressPercentage || 0), 0) / active.length) : 0,
    ...Object.fromEntries(Object.keys(ALERT_LABELS).map(a => [a, rows.filter(t => taskAlertsFor(t, today, interval).includes(a)).length])),
    plannedFinish: latest(active.map(originalEnd)),
    forecastFinish: latest(active.map(t => t.actualCompletionDate || t.revisedExpectedDate || t.endDate)),
  };
}
