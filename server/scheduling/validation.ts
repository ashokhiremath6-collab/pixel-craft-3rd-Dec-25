import { z } from "zod";
import type { Task } from "@shared/schema";
import { durationDays, normalizedStatus, rowKind, SCHEDULE_STATUSES, scheduleToday, type SchedulePatch } from "@shared/scheduling";

export class ScheduleError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
const nullableText = z.string().trim().max(2000).nullable();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine(value => {
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}, "Invalid calendar date").nullable();
export const patchSchema = z.object({
  name: z.string().trim().min(1).max(2000), description: nullableText,
  category: nullableText, subcategory: nullableText, phase: nullableText, room: nullableText,
  owner: nullableText, assignedTo: z.string().min(1).max(100).nullable(),
  startDate: date, endDate: date, actualStartDate: date, actualCompletionDate: date,
  revisedExpectedDate: date, status: z.enum(SCHEDULE_STATUSES),
  progressPercentage: z.union([z.number(), z.string()]).transform(v => String(v))
    .refine(v => v.trim() !== "" && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100, "Percentage must be 0–100"),
  remarks: nullableText, included: z.boolean(),
}).partial().strict();
export const batchSchema = z.object({
  changes: z.array(z.object({
    id: z.string().min(1), revision: z.number().int().nonnegative(), changes: patchSchema,
  }).strict()).min(1).max(5000),
  baselineReason: z.string().trim().min(3).max(2000).optional(),
  confirmBaselineChange: z.boolean().optional(),
}).strict().refine(v => new Set(v.changes.map(c => c.id)).size === v.changes.length, "A row may appear only once in a save.");

export function validatedTaskPatch(previous: Task, input: SchedulePatch, now = new Date()) {
  const patch: any = patchSchema.parse(input);
  if (rowKind(previous) !== "task") throw new ScheduleError("Headings and LINK instructions are reference rows, not editable tasks.");
  const next: Task = { ...previous, ...patch };
  if (patch.status === "completed" || (patch.progressPercentage !== undefined && Number(patch.progressPercentage) === 100 && patch.status === undefined)) {
    patch.status = "completed"; patch.progressPercentage = "100";
    if (!next.actualCompletionDate) patch.actualCompletionDate = scheduleToday(now);
  } else if (patch.status !== undefined && patch.status !== "completed" && Number(next.progressPercentage) === 100) {
    if (patch.progressPercentage !== undefined) throw new ScheduleError("A 100% task must have Completed status.");
    patch.progressPercentage = "0";
    if (patch.actualCompletionDate === undefined) patch.actualCompletionDate = null;
  } else if (patch.progressPercentage !== undefined && patch.status === undefined) {
    if (Number(patch.progressPercentage) > 0 && normalizedStatus(previous) === "not_started") patch.status = "in_progress";
    if (Number(patch.progressPercentage) < 100 && normalizedStatus(previous) === "completed") {
      patch.status = Number(patch.progressPercentage) ? "in_progress" : "not_started";
      patch.actualCompletionDate = null;
    }
  }
  if (patch.status === "in_progress" && !next.actualStartDate) patch.actualStartDate = scheduleToday(now);
  const final = { ...next, ...patch };
  for (const [start, end, label] of [
    [final.startDate, final.endDate, "Planned"],
    [final.actualStartDate, final.actualCompletionDate, "Actual"],
    [final.actualStartDate, final.revisedExpectedDate, "Expected"],
  ]) {
    if (start && end && end < start) throw new ScheduleError(`${previous.name}: ${label} completion cannot precede its start.`);
  }
  patch.duration = durationDays(final.startDate, final.endDate)?.toString() ?? null;
  return patch as SchedulePatch & { duration: string | null };
}
