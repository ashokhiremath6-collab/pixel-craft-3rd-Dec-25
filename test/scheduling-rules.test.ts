import { describe, expect, it } from "vitest";
import { describeSchedulePatchFields, formatScheduleTaskUpdateDescription, mergeScheduleFieldChanges } from "../server/scheduling/service";
import { addDays, applicable, durationDays, normalizedStatus, reviewState, rowKind, scheduleSummary, scheduleToday, taskAlertsFor } from "../shared/scheduling";
import type { Task, ProjectSchedule } from "../shared/schema";
import { readScheduleMaster } from "../server/scheduling/master";
import { batchSchema, validatedTaskPatch } from "../server/scheduling/validation";

const task = (patch: Partial<Task> = {}): Task => ({
  id: "task", name: "Civil installation", status: "not_started", rowKind: "task", included: true,
  progressPercentage: "0", startDate: null, endDate: null, targetStartDate: null, targetEndDate: null,
  createdAt: new Date("2026-11-01T00:00:00Z"), ...patch,
} as Task);
describe("approved scheduling master and calendar rules", () => {
  it("preserves all 249 ordered source rows, blank LINK IDs, exact names and outlines", () => {
    const rows = readScheduleMaster();
    expect(rows).toHaveLength(249);
    expect(rows.filter(r => r.rowKind === "task")).toHaveLength(203);
    expect(rows.filter(r => r.rowKind === "heading")).toHaveLength(36);
    expect(rows.filter(r => r.rowKind === "reference")).toHaveLength(10);
    rows.forEach((r, index) => {
      expect(r.rowIndex).toBe(index);
      expect(r.name).toBe(r.sourceData.Name);
      expect(r.outlineLevel).toBe(Number(r.sourceData["Outline Level"]));
      if (r.rowKind === "reference") expect(r.taskId).toBeNull();
      expect(r.startDate).toBeNull();
    });
  });
  it("never treats headings or dependency instructions as tasks, progress or alerts", () => {
    const rows = readScheduleMaster().map(r => task(r as any));
    const summary = scheduleSummary(rows, "2026-12-07");
    expect(summary.applicable).toBe(203);
    expect(summary.progress).toBe(0);
    for (const row of rows.filter(r => rowKind(r) !== "task")) {
      expect(applicable(row)).toBe(false);
      expect(taskAlertsFor(row, "2026-12-07")).toEqual([]);
      expect(() => validatedTaskPatch(row, { startDate: "2026-12-01" })).toThrow(/reference rows/);
    }
  });
  it("uses inclusive calendar days and the application timezone, including midnight", () => {
    expect(durationDays("2026-12-07", "2026-12-07")).toBe(1);
    expect(durationDays(null, "2026-12-07")).toBeNull();
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(scheduleToday(new Date("2026-12-06T19:00:00Z"))).toBe("2026-12-07");
  });
  it("tests today/15/16 day upcoming boundaries and never lets a forecast hide overdue work", () => {
    expect(taskAlertsFor(task({ endDate: "2026-12-07" }), "2026-12-07")).toContain("upcoming");
    expect(taskAlertsFor(task({ endDate: "2026-12-22" }), "2026-12-07")).toContain("upcoming");
    expect(taskAlertsFor(task({ endDate: "2026-12-23" }), "2026-12-07")).not.toContain("upcoming");
    expect(taskAlertsFor(task({ endDate: "2027-01-01", targetEndDate: "2026-12-01", revisedExpectedDate: "2027-02-01" }), "2026-12-07")).toContain("overdue");
  });
  it("keeps On Hold overdue but excludes Completed, NA and excluded tasks", () => {
    const overdue = task({ status: "on_hold", startDate: "2026-12-01", endDate: "2026-12-02" });
    expect(taskAlertsFor(overdue, "2026-12-07")).toContain("overdue");
    for (const patch of [{ status: "completed" }, { status: "not_applicable" }, { included: false }]) {
      expect(taskAlertsFor({ ...overdue, ...patch }, "2026-12-07")).toEqual([]);
    }
    expect(normalizedStatus(task({ status: "blocked" }))).toBe("on_hold");
    expect(normalizedStatus(task({ status: "overdue" }))).toBe("not_started");
  });
  it("acknowledgement clears stale status only, without hiding overdue/delayed dates", () => {
    const t = task({ startDate: "2026-12-01", endDate: "2026-12-02", lastAcknowledgedAt: new Date("2026-12-07T00:00:00Z") });
    expect(taskAlertsFor(t, "2026-12-07")).toEqual(["overdue", "delayed"]);
    expect(t.lastStatusAt).toBeUndefined();
  });
  it("requires every outstanding actual task to be updated or acknowledged in a review", () => {
    const schedule = { uploadedAt: new Date("2026-11-30"), reviewIntervalDays: 7 } as ProjectSchedule;
    const rows = [task(), task({ id: "link", name: "LINK • dependency", rowKind: "reference" }),
      task({ id: "done", status: "completed" }), task({ id: "na", status: "not_applicable" })];
    expect(reviewState(rows, schedule, "2026-12-07")).toMatchObject({ due: true, remainingIds: ["task"] });
    rows[0].lastAcknowledgedAt = new Date("2026-12-07");
    expect(reviewState(rows, schedule, "2026-12-07").remainingIds).toEqual([]);
    schedule.lastReviewAt = new Date("2026-12-07T01:00:00Z");
    expect(reviewState(rows, schedule, "2026-12-07").remainingIds).toEqual([]);
    expect(reviewState(rows, schedule, "2026-12-14").remainingIds).toEqual(["task"]);
  });
  it("validates whole batches, real dates and actual/planned order, and records completion", () => {
    expect(batchSchema.safeParse({ changes: [{ id: "t", revision: 0, changes: { startDate: "2026-02-30" } }] }).success).toBe(false);
    expect(() => validatedTaskPatch(task(), { startDate: "2026-12-08", endDate: "2026-12-07" })).toThrow();
    expect(() => validatedTaskPatch(task(), { actualStartDate: "2026-12-08", actualCompletionDate: "2026-12-07" })).toThrow();
    const saved = validatedTaskPatch(task(), { status: "completed" }, new Date("2026-12-07T08:00:00Z"));
    expect(saved).toMatchObject({ status: "completed", progressPercentage: "100", actualCompletionDate: "2026-12-07" });
  });
  it("summarizes and merges rapid field edits for a single schedule task activity card", () => {
    const first = describeSchedulePatchFields(
      task({ startDate: "2026-12-01", progressPercentage: "20" }),
      { startDate: "2026-12-03", progressPercentage: "40" },
    );
    expect(formatScheduleTaskUpdateDescription("Working Drawings Ground floor", first))
      .toBe('Updated "Working Drawings Ground floor" (dates, progress 40%)');

    const second = describeSchedulePatchFields(
      task({ progressPercentage: "40", notes: "" }),
      { progressPercentage: "60", notes: "Sent to site" },
    );
    const merged = mergeScheduleFieldChanges(first, second);
    expect(formatScheduleTaskUpdateDescription("Working Drawings Ground floor", merged))
      .toBe('Updated "Working Drawings Ground floor" (dates, progress 60%, notes)');
  });
});
