import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "./db";
import { projectVendors, vendorInvoices, vendorPayments, vendors } from "@shared/schema";
import { paymentsForProject } from "@shared/vendorPaymentScope";

/** Call only after authorizing the caller for this project and active workspace. */
export async function getClientPortalAccounts(orgId: string, projectId: string, vendorId?: string) {
  const vendorScope = and(eq(vendors.orgId, orgId), vendorId ? eq(vendors.id, vendorId) : undefined);
  const [paymentRows, invoiceRows] = await Promise.all([
    db.select({ payment: vendorPayments, vendorName: vendors.name })
      .from(vendorPayments).innerJoin(vendors, eq(vendors.id, vendorPayments.vendorId))
      .where(and(vendorScope,
        or(eq(vendorPayments.orgId, orgId), isNull(vendorPayments.orgId)),
        or(eq(vendorPayments.projectId, projectId), isNull(vendorPayments.projectId))))
      .orderBy(desc(vendorPayments.paymentDate)),
    db.select({ invoice: vendorInvoices, vendorName: vendors.name })
      .from(vendorInvoices).innerJoin(vendors, eq(vendors.id, vendorInvoices.vendorId))
      .where(and(vendorScope,
        or(eq(vendorInvoices.orgId, orgId), isNull(vendorInvoices.orgId)),
        or(eq(vendorInvoices.projectId, projectId), isNull(vendorInvoices.projectId))))
      .orderBy(desc(vendorInvoices.invoiceDate)),
  ]);
  const vendorIds = Array.from(new Set([
    ...paymentRows.map(row => row.payment.vendorId),
    ...invoiceRows.map(row => row.invoice.vendorId),
  ]));
  if (!vendorIds.length) return { invoices: [], payments: [], vendors: [] };
  // Count every distinct vendor link, not only links visible to this client.
  // Otherwise a client of one project could incorrectly inherit ambiguous legacy rows.
  const links = await db.selectDistinct({
    vendorId: projectVendors.vendorId, projectId: projectVendors.projectId,
  }).from(projectVendors).where(inArray(projectVendors.vendorId, vendorIds));
  const invoices = paymentsForProject(
    invoiceRows.map(row => ({ ...row.invoice, vendorName: row.vendorName })), projectId, links,
  );
  const scopedPayments = paymentsForProject(
    paymentRows.map(row => ({ ...row.payment, vendorName: row.vendorName })), projectId, links,
  );
  const seen = new Set<string>();
  const payments = scopedPayments.filter(payment => {
    const key = payment.paymentReference ? `${payment.vendorId}:${payment.paymentReference}` : payment.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const visibleVendors = new Map<string, { id: string; name: string }>();
  for (const record of [...invoices, ...payments]) {
    visibleVendors.set(record.vendorId, { id: record.vendorId, name: record.vendorName });
  }
  return {
    invoices, payments,
    vendors: Array.from(visibleVendors.values()).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
