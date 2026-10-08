import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "./db";
import { projects, userProjectAssignments, userProjectFeaturePermissions } from "@shared/schema";

export async function getWorkspaceAssignmentAccess(orgId: string, userId?: string) {
  const rows = await db.select({
    assignment: userProjectAssignments,
    permissionId: userProjectFeaturePermissions.id,
    features: userProjectFeaturePermissions.features,
  }).from(userProjectAssignments)
    .innerJoin(projects, eq(projects.id, userProjectAssignments.projectId))
    .leftJoin(userProjectFeaturePermissions, and(
      eq(userProjectFeaturePermissions.userId, userProjectAssignments.userId),
      eq(userProjectFeaturePermissions.projectId, userProjectAssignments.projectId),
      eq(userProjectFeaturePermissions.orgId, orgId),
    ))
    .where(and(
      eq(projects.orgId, orgId),
      or(eq(userProjectAssignments.orgId, orgId), isNull(userProjectAssignments.orgId)),
      userId ? eq(userProjectAssignments.userId, userId) : undefined,
    ));
  return rows.map(row => ({
    ...row.assignment,
    features: row.features ?? [],
    featuresExplicit: row.permissionId !== null,
  }));
}
