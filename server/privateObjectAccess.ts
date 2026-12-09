import type { Request } from "express";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { getEffectiveFeatureContext, hasFeatureOnProject, hasFeatureOnAnyProject } from "./projectFeatureAccess";
import type { EffectiveFeatureContext } from "./projectFeatureAccess";
import type { ProjectFeatureKey } from "@shared/projectFeatures";
import { storage } from "./storage";

export interface FileScope {
  orgId: string | null;
  projectId: string | null;
  feature: ProjectFeatureKey;
  identity?: boolean;
  vendorId?: string | null;
}

const clientFeatures = new Set<ProjectFeatureKey>([
  "project_brief", "project_scheduling", "renders", "moodboards",
  "concept_drawings", "working_drawings", "permission_drawings",
  "specifications", "catalogues", "meeting_minutes", "progress_reports",
  "chat", "accounts", "vendors", "comparative_quotes", "unit_rate_quotes",
  "works_orders", "boq_estimation", "accessories_checklist",
]);

export function canReadFileScope(ctx: EffectiveFeatureContext, scope: FileScope, linkedVendorId?: string | null): boolean {
  if (!ctx.orgId || scope.orgId !== ctx.orgId) return false;
  if (scope.identity) return true; // Active-workspace logo or this user's own avatar.
  if (ctx.role === "vendor") {
    return !!linkedVendorId && scope.vendorId === linkedVendorId
      && ["comparative_quotes", "vendors"].includes(scope.feature);
  }
  if (ctx.role === "client") {
    if (!scope.projectId) return ["specifications", "catalogues"].includes(scope.feature);
    if (!clientFeatures.has(scope.feature)) return false;
  }
  if (ctx.role === "external_agency" && !scope.projectId) return false;
  if (!["admin", "designer", "project_manager", "external_agency", "client"].includes(ctx.role)) return false;
  if (!scope.projectId) {
    return ctx.role === "admin" || scope.feature === "sops"
      || hasFeatureOnAnyProject(ctx, scope.feature);
  }
  // hasFeatureOnProject deliberately short-circuits admins; still check project membership.
  return ctx.accessibleProjectIds.has(scope.projectId)
    && hasFeatureOnProject(ctx, scope.projectId, scope.feature);
}

// Only these server-controlled tables/columns can grant access. Activity logs,
// arbitrary JSON/notes and uploader ownership are deliberately not authorities.
const sources: Array<{ table: string; fields: string[]; feature: string; join?: string; project?: string; vendor?: string }> = [
  { table: "floor_plans", fields: ["file_path"], feature: "'concept_drawings'" },
  { table: "moodboards", fields: ["file_path"], feature: "CASE t.asset_type WHEN 'render' THEN 'renders' WHEN 'working_drawing' THEN 'working_drawings' WHEN 'concept_drawing' THEN 'concept_drawings' WHEN 'permission_drawing' THEN 'permission_drawings' ELSE 'moodboards' END" },
  { table: "project_schedules", fields: ["file_path"], feature: "'project_scheduling'" },
  { table: "meeting_minutes", fields: ["file_path"], feature: "'meeting_minutes'" },
  { table: "project_messages", fields: ["attachment_path"], feature: "'chat'" },
  { table: "vendor_invoices", fields: ["attachment_path"], feature: "'accounts'" },
  { table: "vendor_payments", fields: ["attachment_path"], feature: "'accounts'" },
  { table: "project_vendors", fields: ["quotation_file"], feature: "'comparative_quotes'" },
  { table: "quote_files", fields: ["file_path"], feature: "'comparative_quotes'", join: "JOIN project_vendors parent ON parent.id = t.project_vendor_id", project: "parent.project_id", vendor: "parent.vendor_id" },
  { table: "drawing_revisions", fields: ["file_path"], feature: "CASE parent.drawing_type WHEN 'permission' THEN 'permission_drawings' WHEN 'concept' THEN 'concept_drawings' ELSE 'working_drawings' END", join: "JOIN drawings parent ON parent.id = t.drawing_id", project: "parent.project_id" },
  { table: "progress_report_attachments", fields: ["file_path"], feature: "'progress_reports'", join: "JOIN progress_reports parent ON parent.id = t.report_id", project: "parent.project_id" },
  { table: "works_orders", fields: ["draft_file_path", "signed_file_path"], feature: "'works_orders'", join: "JOIN project_vendors parent ON parent.id = t.project_vendor_id", project: "parent.project_id" },
  { table: "works_order_files", fields: ["file_path"], feature: "'works_orders'", join: "JOIN works_orders wo ON wo.id = t.works_order_id JOIN project_vendors parent ON parent.id = wo.project_vendor_id", project: "parent.project_id" },
  { table: "works_order_signatures", fields: ["signature_path"], feature: "'works_orders'", join: "JOIN works_orders wo ON wo.id = t.works_order_id JOIN project_vendors parent ON parent.id = wo.project_vendor_id", project: "parent.project_id" },
  { table: "catalogue_items", fields: ["file_path", "ai_image_path"], feature: "'catalogues'", project: "NULL::varchar" },
  { table: "object_assets", fields: ["original_file_path", "processed_file_path", "thumbnail_path", "transparent_path"], feature: "'asset_ingestion'", project: "NULL::varchar" },
  { table: "saved_assets", fields: ["file_path", "thumbnail_path"], feature: "'asset_ingestion'", project: "NULL::varchar" },
  { table: "specifications", fields: ["file_path"], feature: "'specifications'", project: "NULL::varchar" },
  { table: "works_order_templates", fields: ["object_path"], feature: "'works_orders'", project: "NULL::varchar" },
  { table: "sops", fields: ["file_path"], feature: "'sops'", project: "NULL::varchar" },
  { table: "vendor_documents", fields: ["file_path"], feature: "'vendors'", project: "NULL::varchar" },
  { table: "invitations", fields: ["rfq_document_path"], feature: "'vendors'", project: "NULL::varchar" },
  { table: "quote_templates", fields: ["template_file"], feature: "'quote_templates'", project: "NULL::varchar" },
];

export async function canReadPrivateObject(req: Request, objectPath: string): Promise<boolean> {
  if (!/^\/(?:objects|uploads)\/[^?#\\]+$/.test(objectPath)
      || objectPath.split("/").some(part => part === "." || part === "..")
      || objectPath.startsWith("/objects/render-workspaces/")) return false;
  const ctx = await getEffectiveFeatureContext(req);
  if (!ctx.orgId) return false;
  const queries = sources.map(source => {
    const project = source.project ?? "t.project_id";
    const from = sql.raw(`${source.table} t ${source.join ?? ""} LEFT JOIN projects p ON p.id = ${project}`);
    const matches = sql.join(source.fields.map(field => sql`${sql.raw(`t.${field}`)} = ${objectPath}`), sql` OR `);
    // A project's org is authoritative; a conflicting row org is never accepted.
    return sql`SELECT COALESCE(p.org_id, to_jsonb(t)->>'org_id') AS "orgId",
      ${sql.raw(project)} AS "projectId", ${sql.raw(source.feature)} AS feature, false AS identity,
      ${sql.raw(source.vendor ?? "to_jsonb(t)->>'vendor_id'")} AS "vendorId"
      FROM ${from}
      WHERE (${matches})
      AND (to_jsonb(t)->>'org_id' IS NULL OR p.org_id IS NULL OR to_jsonb(t)->>'org_id' = p.org_id)`;
  });
  // Brief reference files are structured attachments, not arbitrary text matches.
  queries.push(sql`SELECT t.org_id AS "orgId", t.project_id AS "projectId", 'project_brief' AS feature, false AS identity, NULL::varchar AS "vendorId"
    FROM client_briefs t LEFT JOIN projects p ON p.id = t.project_id
    WHERE (t.project_id IS NULL OR p.org_id = t.org_id)
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(t.reference_files) f WHERE f->>'path' = ${objectPath})`);
  queries.push(sql`SELECT id AS "orgId", NULL::varchar AS "projectId", 'projects' AS feature, true AS identity, NULL::varchar AS "vendorId"
    FROM organisations WHERE logo_url = ${objectPath}`);
  queries.push(sql`SELECT ${ctx.orgId} AS "orgId", NULL::varchar AS "projectId", 'projects' AS feature, true AS identity, NULL::varchar AS "vendorId"
    FROM users WHERE id = ${ctx.userId} AND profile_image_url = ${objectPath}`);
  const result = await db.execute(sql.join(queries, sql` UNION ALL `));
  const vendorRole = ctx.role === "vendor"
    ? await storage.getUserRoleForOrg(ctx.userId, ctx.orgId)
    : null;
  const scopes = result.rows as unknown as FileScope[];
  // A copied/forged reference must not turn another studio's or project's
  // private object into an accessible attachment. Ambiguous sharing fails closed.
  return scopes.length > 0
    && scopes.every(scope => canReadFileScope(ctx, scope, vendorRole?.linkedVendorId));
}
