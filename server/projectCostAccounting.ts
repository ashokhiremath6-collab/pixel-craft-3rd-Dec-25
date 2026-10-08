import { and, desc, eq, isNull, or } from "drizzle-orm";
import { db } from "./db";
import { projectVendors, projects, vendorCategories, vendorInvoices, vendorPayments, vendors } from "@shared/schema";
import { projectCostAccounting } from "@shared/projectCostAccounting";

export async function getProjectCostAccounting(projectId: string, orgId: string) {
  const [payments, invoices, vendorRows, categories, links] = await Promise.all([
    db.select({
      id: vendorPayments.id, vendorId: vendorPayments.vendorId,
      projectId: vendorPayments.projectId, amount: vendorPayments.amount,
      paymentReference: vendorPayments.paymentReference,
    }).from(vendorPayments).innerJoin(vendors, eq(vendors.id, vendorPayments.vendorId))
      .where(and(eq(vendors.orgId, orgId),
        or(eq(vendorPayments.orgId, orgId), isNull(vendorPayments.orgId)),
        or(eq(vendorPayments.projectId, projectId), isNull(vendorPayments.projectId))))
      .orderBy(desc(vendorPayments.paymentDate)),
    db.select({
      id: vendorInvoices.id, vendorId: vendorInvoices.vendorId,
      projectId: vendorInvoices.projectId, amount: vendorInvoices.amount,
    }).from(vendorInvoices).innerJoin(vendors, eq(vendors.id, vendorInvoices.vendorId))
      .where(and(eq(vendors.orgId, orgId),
        or(eq(vendorInvoices.orgId, orgId), isNull(vendorInvoices.orgId)),
        or(eq(vendorInvoices.projectId, projectId), isNull(vendorInvoices.projectId)))),
    db.select({ id: vendors.id, name: vendors.name, categoryId: vendors.categoryId })
      .from(vendors).where(eq(vendors.orgId, orgId)),
    db.select({ id: vendorCategories.id, name: vendorCategories.name, parentId: vendorCategories.parentId })
      .from(vendorCategories).where(or(eq(vendorCategories.orgId, orgId), isNull(vendorCategories.orgId))),
    db.selectDistinct({
      vendorId: projectVendors.vendorId, projectId: projectVendors.projectId,
      categoryId: projectVendors.categoryId, category: projectVendors.category,
    }).from(projectVendors).innerJoin(projects, eq(projects.id, projectVendors.projectId))
      .innerJoin(vendors, eq(vendors.id, projectVendors.vendorId))
      .where(and(eq(projects.orgId, orgId), eq(vendors.orgId, orgId))),
  ]);
  return projectCostAccounting(projectId, payments, invoices, vendorRows, categories, links);
}
