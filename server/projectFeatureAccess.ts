/**
 * server/projectFeatureAccess.ts
 *
 * Shared helpers for per-project feature-access enforcement.
 *
 * Design principles:
 *  - Admins (role === 'admin') always pass every feature check.
 *  - For non-admin staff the effective feature set per project is:
 *      • the stored explicit permission row when one exists (even if empty), or
 *      • no features when no explicit row exists.
 *  - getProjectsForUser is always used for project membership; storage.getUser().orgId
 *    is never used as the workspace source — req.orgId (stamped by requireAuth) is used.
 *  - Clients and vendors are excluded from the staff feature check: only roles
 *    'admin', 'designer', 'project_manager', and 'external_agency' participate.
 */

import type { Request, Response, NextFunction } from "express";
import { storage } from "./storage";
import { externalAgencyFeatures } from "@shared/externalAgency";
import {
  ALL_PROJECT_FEATURES,
  type ProjectFeatureKey,
} from "@shared/projectFeatures";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface EffectiveFeatureContext {
  userId: string;
  orgId: string | null;
  role: string;
  /** null means "admin – unrestricted". Otherwise a map of projectId → feature set. */
  projectFeatures: Map<string, ProjectFeatureKey[]> | null;
  /** IDs of projects the user can access (per getProjectsForUser). */
  accessibleProjectIds: Set<string>;
  /** Staff roles use the checklist; clients/vendors keep their existing portal access rules. */
  staffFeatureChecksEnabled: boolean;
}

// ─── Core helper ─────────────────────────────────────────────────────────────

/**
 * Build the effective feature context for the request's effective user.
 * Reads req.orgId (set by requireAuth) so workspace-switching is respected.
 * During a team member preview, the preview middleware replaces req.user before
 * this runs, so project assignments and explicit feature rows belong to the
 * selected member rather than the signed-in admin.
 */
export async function getEffectiveFeatureContext(req: Request): Promise<EffectiveFeatureContext> {
  const user = req.user as any;
  const userId: string = user.id;
  const orgId: string | null = (req as any).orgId ?? null;

  const roleRecord = orgId
    ? await storage.getUserRoleForOrg(userId, orgId)
    : await storage.getUserRole(userId);
  const role = roleRecord?.role?.toLowerCase() ?? "client";

  // Admins are unrestricted.
  if (role === "admin") {
    const projects = await storage.getProjectsForUser(userId, "admin", orgId);
    return {
      userId,
      orgId,
      role,
      projectFeatures: null,
      accessibleProjectIds: new Set(projects.map((p) => p.id)),
      staffFeatureChecksEnabled: false,
    };
  }

  // Non-admin staff: load project list + explicit permission rows.
  const projects = await storage.getProjectsForUser(userId, role, orgId);
  const accessibleProjectIds = new Set(projects.map((p) => p.id));

  // Clients and vendors: no feature-based access (return empty feature map).
  const staffRoles = ["designer", "project_manager", "external_agency"];
  if (!staffRoles.includes(role)) {
    return {
      userId,
      orgId,
      role,
      projectFeatures: new Map(),
      accessibleProjectIds,
      staffFeatureChecksEnabled: false,
    };
  }

  // For staff (designer / project_manager): load explicit permission overrides.
  const featurePerms = orgId
    ? await storage.getFeaturePermissionsForUser(userId, orgId)
    : [];
  const explicitMap = new Map(featurePerms.map((fp) => [fp.projectId, fp.features as ProjectFeatureKey[]]));

  const projectFeatures = new Map<string, ProjectFeatureKey[]>();
  for (const project of projects) {
    if (explicitMap.has(project.id)) {
      // Explicit row wins — even an empty list explicitly revokes all features.
      const saved = explicitMap.get(project.id)!;
      projectFeatures.set(project.id, role === "external_agency"
        ? externalAgencyFeatures(saved) : saved);
    } else {
      // No saved checklist means no project-feature access.
      projectFeatures.set(project.id, []);
    }
  }

  return {
    userId,
    orgId,
    role,
    projectFeatures,
    accessibleProjectIds,
    staffFeatureChecksEnabled: true,
  };
}

// ─── Per-project feature check ────────────────────────────────────────────────

/**
 * Returns true if the user has the given feature on the given project.
 * Admins always return true. Returns false if the project is not accessible.
 */
export function hasFeatureOnProject(
  ctx: EffectiveFeatureContext,
  projectId: string,
  feature: ProjectFeatureKey
): boolean {
  // Admin: unrestricted.
  if (ctx.projectFeatures === null) return true;

  // Project must be accessible.
  if (!ctx.accessibleProjectIds.has(projectId)) return false;
  if (!ctx.staffFeatureChecksEnabled) return true;

  const features = ctx.projectFeatures.get(projectId);
  if (!features) return false;
  return features.includes(feature);
}

/**
 * Returns true if the user has the given feature on at least one accessible project.
 */
export function hasFeatureOnAnyProject(
  ctx: EffectiveFeatureContext,
  feature: ProjectFeatureKey
): boolean {
  if (ctx.projectFeatures === null) return true; // admin
  if (!ctx.staffFeatureChecksEnabled) return ctx.accessibleProjectIds.size > 0;
  for (const features of Array.from(ctx.projectFeatures.values())) {
    if (features.includes(feature)) return true;
  }
  return false;
}

/**
 * Admins may see workspace-level activity. Everyone else must have an explicit
 * project on the activity and Dashboard access to that project.
 */
export function canViewDashboardActivity(
  ctx: EffectiveFeatureContext,
  projectId: string | null | undefined,
): boolean {
  if (ctx.projectFeatures === null) return true;
  return Boolean(projectId && hasFeatureOnProject(ctx, projectId, "dashboard"));
}

// ─── Middleware factories ─────────────────────────────────────────────────────

/**
 * Middleware that requires the feature to be enabled on the project identified
 * by req.params[paramName] (default: "projectId").
 *
 * Usage:
 *   app.get("/api/foo/:projectId", requireAuth, requireFeatureOnProject("project_cost"), handler)
 */
export function requireFeatureOnProject(
  feature: ProjectFeatureKey,
  paramName = "projectId"
): (req: Request, res: Response, next: NextFunction) => Promise<void> {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId: string | undefined = req.params[paramName];
      if (!projectId) {
        res.status(400).json({ error: "projectId is required" });
        return;
      }
      const ctx = await getEffectiveFeatureContext(req);
      if (!hasFeatureOnProject(ctx, projectId, feature)) {
        res.status(403).json({ error: `Feature '${feature}' not enabled for this project` });
        return;
      }
      next();
    } catch (err) {
      console.error(`[requireFeatureOnProject:${feature}] error:`, err);
      res.status(500).json({ error: "Failed to check feature access" });
    }
  };
}

/**
 * Middleware that requires the feature to be enabled on at least one accessible project.
 * Used for org-wide resources that are not tied to a single project.
 */
export function requireFeatureOnAnyProject(
  feature: ProjectFeatureKey
): (req: Request, res: Response, next: NextFunction) => Promise<void> {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ctx = await getEffectiveFeatureContext(req);
      if (!hasFeatureOnAnyProject(ctx, feature)) {
        res.status(403).json({ error: `Feature '${feature}' is not enabled on any of your projects` });
        return;
      }
      next();
    } catch (err) {
      console.error(`[requireFeatureOnAnyProject:${feature}] error:`, err);
      res.status(500).json({ error: "Failed to check feature access" });
    }
  };
}

// ─── Response helpers ─────────────────────────────────────────────────────────

/**
 * Returns a 403 response and false if the project lacks the feature.
 * Convenience for inline checks inside route handlers.
 *
 * Usage:
 *   if (!await checkProjectFeature(req, res, projectId, "project_cost")) return;
 */
export async function checkProjectFeature(
  req: Request,
  res: Response,
  projectId: string,
  feature: ProjectFeatureKey
): Promise<boolean> {
  try {
    const ctx = await getEffectiveFeatureContext(req);
    if (!hasFeatureOnProject(ctx, projectId, feature)) {
      res.status(403).json({ error: `Feature '${feature}' not enabled for this project` });
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[checkProjectFeature:${feature}] error:`, err);
    res.status(500).json({ error: "Failed to check feature access" });
    return false;
  }
}

/**
 * Returns a 403 response and false if no accessible project has the feature.
 */
export async function checkFeatureOnAnyProject(
  req: Request,
  res: Response,
  feature: ProjectFeatureKey
): Promise<boolean> {
  try {
    const ctx = await getEffectiveFeatureContext(req);
    if (!hasFeatureOnAnyProject(ctx, feature)) {
      res.status(403).json({ error: `Feature '${feature}' is not enabled on any of your projects` });
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[checkFeatureOnAnyProject:${feature}] error:`, err);
    res.status(500).json({ error: "Failed to check feature access" });
    return false;
  }
}

// ─── GET /api/project-feature-access/me helper ───────────────────────────────

/**
 * Build the safe response payload for GET /api/project-feature-access/me.
 *
 * Guarantees:
 *  - Admins: role + full feature list + empty projectFeatures (all projects accessible).
 *  - Staff with no saved feature row: no project-feature access is granted.
 *  - Staff with explicit rows: explicit overrides applied; inaccessible rows are dropped.
 *  - Clients / vendors: empty feature lists (no staff features).
 */
export async function buildMeResponse(req: Request): Promise<{
  role: string;
  projectFeatures: Record<string, string[]>;
  allowedFeatures: string[];
}> {
  const ctx = await getEffectiveFeatureContext(req);

  if (ctx.projectFeatures === null) {
    // Admin: all features, no per-project map needed.
    return {
      role: ctx.role,
      projectFeatures: {},
      allowedFeatures: [...ALL_PROJECT_FEATURES],
    };
  }

  const projectFeatures: Record<string, string[]> = {};
  const allAllowed = new Set<string>();

  for (const [projectId, features] of Array.from(ctx.projectFeatures.entries())) {
    // Only include projects that are currently accessible.
    if (ctx.accessibleProjectIds.has(projectId)) {
      projectFeatures[projectId] = features;
      features.forEach((f: string) => allAllowed.add(f));
    }
  }

  return {
    role: ctx.role,
    projectFeatures,
    allowedFeatures: Array.from(allAllowed),
  };
}
