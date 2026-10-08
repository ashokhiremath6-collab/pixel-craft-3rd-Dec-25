import { and, desc, eq, isNull, or } from "drizzle-orm";
import { projectVendors, vendorInvoices, vendorPayments, vendors } from "@shared/schema";
import { paymentsForProject } from "@shared/vendorPaymentScope";
import { db } from "../db";

/** Read-only projection: never repair or reassign historical payment records. */
export async function loadClientPortalProjectLedger(orgId: string, projectId: string) {
  const [links, invoices, candidates] = await Promise.all([
    // Count ALL links for workspace vendors, not just the client's accessible
    // projects. Otherwise a shared vendor can look like a sole-project vendor.
    db.select({
      vendorId: projectVendors.vendorId,
      projectId: projectVendors.projectId,
    }).from(projectVendors)
      .innerJoin(vendors, eq(vendors.id, projectVendors.vendorId))
      .where(eq(vendors.orgId, orgId)),
    db.select({ invoice: vendorInvoices, vendorName: vendors.name })
      .from(vendorInvoices)
      .innerJoin(vendors, eq(vendors.id, vendorInvoices.vendorId))
      .where(and(
        eq(vendors.orgId, orgId),
        eq(vendorInvoices.orgId, orgId),
        or(eq(vendorInvoices.projectId, projectId), isNull(vendorInvoices.projectId)),
      ))
      .orderBy(desc(vendorInvoices.invoiceDate)),
    db.select({ payment: vendorPayments, vendorName: vendors.name })
      .from(vendorPayments)
      .innerJoin(vendors, eq(vendors.id, vendorPayments.vendorId))
      .where(and(
        eq(vendors.orgId, orgId),
        eq(vendorPayments.orgId, orgId),
        or(eq(vendorPayments.projectId, projectId), isNull(vendorPayments.projectId)),
      ))
      .orderBy(desc(vendorPayments.paymentDate)),
  ]);

  const payments = paymentsForProject(
    candidates.map(({ payment, vendorName }) => ({ ...payment, vendorName })),
    projectId,
    links,
  );
  const scopedInvoices = paymentsForProject(
    invoices.map(({ invoice, vendorName }) => ({ ...invoice, vendorName })),
    projectId,
    links,
  );
  return {
    invoices: scopedInvoices,
    payments,
  };
}
