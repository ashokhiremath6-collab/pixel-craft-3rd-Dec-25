import { and, eq, inArray, or, isNull } from "drizzle-orm";
import { db } from "./db";
import { vendors, projects, projectVendors, vendorCategories, type InsertVendor } from "@shared/schema";

export class VendorProjectAssignmentError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

// Adding an assignment must never delete or rewrite an existing quote/payment.
// Lock the vendor so concurrent saves cannot insert duplicate project links.
export async function updateVendorWithProjects(
  vendorId: string,
  orgId: string,
  patch: Partial<InsertVendor>,
  projectIds?: string[],
) {
  return db.transaction(async tx => {
    const [existing] = await tx.select().from(vendors)
      .where(and(eq(vendors.id, vendorId), eq(vendors.orgId, orgId))).for("update");
    if (!existing) throw new VendorProjectAssignmentError("Vendor not found in this workspace.", 404);
    if (patch.categoryId) {
      const [category] = await tx.select().from(vendorCategories).where(and(
        eq(vendorCategories.id, patch.categoryId),
        or(eq(vendorCategories.orgId, orgId), isNull(vendorCategories.orgId)),
      ));
      if (!category) throw new VendorProjectAssignmentError("Category not found in this workspace.", 400);
    }
    const requestedIds = Array.from(new Set(projectIds ?? []));
    if (requestedIds.length) {
      const matching = await tx.select({ id: projects.id }).from(projects).where(and(
        eq(projects.orgId, orgId), inArray(projects.id, requestedIds),
      ));
      if (matching.length !== requestedIds.length) {
        throw new VendorProjectAssignmentError("One or more projects are not in this workspace.", 403);
      }
    }
    const [vendor] = Object.keys(patch).length
      ? await tx.update(vendors).set({ ...patch, orgId })
          .where(and(eq(vendors.id, vendorId), eq(vendors.orgId, orgId))).returning()
      : [existing];
    if (requestedIds.length) {
      const linked = await tx.select({ projectId: projectVendors.projectId }).from(projectVendors)
        .where(and(eq(projectVendors.vendorId, vendorId), inArray(projectVendors.projectId, requestedIds)));
      const existingIds = new Set(linked.map(row => row.projectId));
      const additions = requestedIds.filter(id => !existingIds.has(id));
      if (additions.length) await tx.insert(projectVendors).values(additions.map(projectId => ({
        vendorId, projectId, orgId, categoryId: vendor.categoryId,
        status: "Quoted",
      })));
    }
    return vendor;
  });
}
