import type { ActivityLog } from "@shared/schema";

export interface ReportActivityRow {
  id: string;
  projectId: string;
  orgId: string | null;
  createdBy: string;
  title: string;
  createdAt: Date;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
}

export function visibleReportProjectIds(
  accessibleProjectIds: Set<string>,
  role: string,
  canViewDashboard: (projectId: string) => boolean,
  canViewReports: (projectId: string) => boolean,
  requestedProjectId?: string | null,
): string[] {
  if (!["admin", "designer", "project_manager"].includes(role)) return [];
  return Array.from(accessibleProjectIds).filter(id =>
    (!requestedProjectId || id === requestedProjectId) &&
    canViewDashboard(id) &&
    canViewReports(id)
  );
}

export function reportAsActivity(report: ReportActivityRow): ActivityLog {
  const authorName = [report.firstName, report.lastName].filter(Boolean).join(" ") || report.email || "Team member";
  return {
    id: `progress-report:${report.id}`,
    orgId: report.orgId,
    projectId: report.projectId,
    userId: report.createdBy,
    userName: authorName,
    userEmail: report.email || "",
    activityType: "progress_report_create",
    fileName: report.title,
    filePath: null,
    description: "posted a progress report",
    metadata: { reportId: report.id },
    createdAt: report.createdAt,
  };
}

export function mergeReportActivities(
  activities: ActivityLog[],
  reports: ReportActivityRow[],
  limit: number,
): ActivityLog[] {
  return [...activities, ...reports.map(reportAsActivity)]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, limit);
}