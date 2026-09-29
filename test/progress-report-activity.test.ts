import { describe, expect, it } from "vitest";
import type { ActivityLog } from "@shared/schema";
import {
  mergeReportActivities,
  reportAsActivity,
  visibleReportProjectIds,
  type ReportActivityRow,
} from "../server/progressReportActivity";

const report = (id: string, timestamp: string, projectId = "allowed"): ReportActivityRow => ({
  id,
  projectId,
  orgId: "current-workspace",
  createdBy: "author",
  title: `Report ${id}`,
  createdAt: new Date(timestamp),
  firstName: "Project",
  lastName: "Manager",
  email: null,
});

describe("progress report dashboard activity", () => {
  it("maps a saved report to one stable, linked card with its author and title", () => {
    expect(reportAsActivity(report("week-4", "2026-09-28T18:14:52Z"))).toMatchObject({
      id: "progress-report:week-4",
      userName: "Project Manager",
      fileName: "Report week-4",
      metadata: { reportId: "week-4" },
      activityType: "progress_report_create",
    });
  });

  it("merges existing reports with chat activity in time order before limiting", () => {
    const chat = { id: "chat", createdAt: new Date("2026-09-28T10:00:00Z") } as ActivityLog;
    const newerChat = { id: "newer-chat", createdAt: new Date("2026-09-29T10:00:00Z") } as ActivityLog;
    const merged = mergeReportActivities(
      [newerChat, chat], [report("week-4", "2026-09-28T18:14:52Z")], 2,
    );
    expect(merged.map(item => item.id)).toEqual(["newer-chat", "progress-report:week-4"]);
  });

  it("shows an edited title without adding another event and drops deleted reports", () => {
    const saved = report("week-4", "2026-09-28T18:14:52Z");
    expect(mergeReportActivities([], [{ ...saved, title: "Revised title" }], 50))
      .toMatchObject([{ id: "progress-report:week-4", fileName: "Revised title" }]);
    expect(mergeReportActivities([], [], 50)).toEqual([]);
  });

  it("requires access to both dashboard and reports on the selected project", () => {
    const accessible = new Set(["allowed", "no-reports", "no-dashboard"]);
    const dashboard = (id: string) => id !== "no-dashboard";
    const reports = (id: string) => id !== "no-reports";
    expect(visibleReportProjectIds(accessible, "project_manager", dashboard, reports))
      .toEqual(["allowed"]);
    expect(visibleReportProjectIds(accessible, "admin", dashboard, reports, "other-workspace"))
      .toEqual([]);
    expect(visibleReportProjectIds(accessible, "client", dashboard, reports))
      .toEqual([]);
  });
});