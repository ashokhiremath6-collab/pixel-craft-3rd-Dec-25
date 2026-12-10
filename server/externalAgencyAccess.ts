import type { RequestHandler } from "express";
import { storage } from "./storage";
import { isExternalAgencyRead, isExternalAgencyUpload } from "@shared/externalAgency";

// Default-deny protects routes outside the existing project/feature guards.
// Allowed document routes must still run their normal resource-level checks.
export const enforceExternalAgencyAccess: RequestHandler = async (req, res, next) => {
  if (!req.user || (!req.path.startsWith("/api/") &&
      !req.path.startsWith("/objects/") && !req.path.startsWith("/uploads/"))) return next();
  try {
    const user = req.user as any;
    const orgId = (req as any).orgId ?? user.orgId;
    if (!orgId) return next();
    const role = await storage.getUserRoleForOrg(user.id, orgId);
    if (role?.role !== "external_agency") return next();
    (req as any).orgId = orgId;
    const selfWorkspaceRead = req.method === "GET" &&
      req.path === `/api/organisations/${orgId}`;
    const ownSessionAction = req.method === "POST" &&
      ["/api/auth/logout", "/api/user/switch-org", "/api/member-preview/exit"].includes(req.path);
    const publicInviteLookup = (req.method === "GET" && /^\/api\/invitations\/token\/[^/]+$/.test(req.path)) ||
      (req.method === "POST" && /^\/api\/invitations\/token\/[^/]+\/accept$/.test(req.path));
    // Cleanup only discards this session's unused upload tickets, never saved reports.
    const discardOwnStagedUpload = req.method === "DELETE" && req.path === "/api/progress-reports/uploads";
    if (selfWorkspaceRead || ownSessionAction || publicInviteLookup || discardOwnStagedUpload ||
        (req.method === "GET" && isExternalAgencyRead(req.path)) ||
        isExternalAgencyUpload(req.method, req.path)) return next();
    return res.status(403).json({
      error: "External agencies may only view and upload in their assigned project sections.",
    });
  } catch {
    return res.status(500).json({ error: "Could not verify external agency access" });
  }
};
