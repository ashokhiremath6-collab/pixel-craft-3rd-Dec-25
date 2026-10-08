import { loadClientPortalProjectLedger } from "./lib/clientPortalProjectLedger";

/** Call only after authorizing the caller for this project and active workspace. */
export async function getClientPortalAccounts(orgId: string, projectId: string, vendorId?: string) {
  const ledger = await loadClientPortalProjectLedger(orgId, projectId);
  const invoices = ledger.invoices.filter(invoice => !vendorId || invoice.vendorId === vendorId);
  const seen = new Set<string>();
  const payments = ledger.payments.filter(payment => {
    if (vendorId && payment.vendorId !== vendorId) return false;
    const key = payment.paymentReference ? `${payment.vendorId}:${payment.paymentReference}` : payment.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // Preserve the portal's transaction-only picker and duplicate-reference display
  // handling while sharing the strict project/workspace projection with all reads.
  const visibleVendors = new Map<string, { id: string; name: string }>();
  for (const record of [...invoices, ...payments]) {
    visibleVendors.set(record.vendorId, { id: record.vendorId, name: record.vendorName });
  }
  return {
    invoices, payments,
    vendors: Array.from(visibleVendors.values()).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
