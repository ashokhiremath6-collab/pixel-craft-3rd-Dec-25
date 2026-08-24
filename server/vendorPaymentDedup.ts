import { and, eq, sql } from "drizzle-orm";
import { vendorPayments } from "@shared/schema";

const lockKeyForVendor = (vendorId: string) => `vendor-payment-ledger:${vendorId}`;

/**
 * Serialises every vendor-payment writer for one vendor for the duration of
 * its transaction. This protects legacy databases where duplicate rows already
 * prevent adding a unique index safely.
 */
export async function lockVendorPaymentLedger(tx: any, vendorId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKeyForVendor(vendorId)}))`);
}

export async function vendorPaymentReferenceExists(
  tx: any,
  vendorId: string,
  paymentReference: string,
): Promise<boolean> {
  const [existing] = await tx.select({ id: vendorPayments.id })
    .from(vendorPayments)
    .where(and(
      eq(vendorPayments.vendorId, vendorId),
      sql`lower(trim(${vendorPayments.paymentReference})) = lower(trim(${paymentReference}))`,
    ))
    .limit(1);
  return Boolean(existing);
}