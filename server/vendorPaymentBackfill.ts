import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { paymentRequests, vendorPayments } from "@shared/schema";
import { db } from "./db";
import { lockVendorPaymentLedger, vendorPaymentReferenceExists } from "./vendorPaymentDedup";
import { dateOnlyInIndia } from "@shared/financialYear";

/**
 * Reconciles historical confirmed payment requests that do not yet have a
 * vendor-ledger entry. Each request is handled in its own transaction so
 * startup does not hold locks for unrelated vendors.
 */
export async function backfillConfirmedPaymentRequestPayments(
  requestIds?: string[],
): Promise<number> {
  if (requestIds?.length === 0) return 0;

  const where = requestIds
    ? and(eq(paymentRequests.status, "confirmed"), inArray(paymentRequests.id, requestIds))
    : eq(paymentRequests.status, "confirmed");
  const confirmedRequests = await db.select({
    id: paymentRequests.id,
    vendorId: paymentRequests.vendorId,
    amount: paymentRequests.amount,
    description: paymentRequests.description,
    clientUtr: paymentRequests.clientUtr,
    clientPaidAt: paymentRequests.clientPaidAt,
    confirmedAt: paymentRequests.confirmedAt,
    confirmedBy: paymentRequests.confirmedBy,
    requestedBy: paymentRequests.requestedBy,
    orgId: paymentRequests.orgId,
    projectId: paymentRequests.projectId,
  })
    .from(paymentRequests)
    .where(where)
    .orderBy(asc(paymentRequests.vendorId), asc(paymentRequests.id));

  let insertedCount = 0;
  for (const request of confirmedRequests) {
    const createdBy = request.confirmedBy || request.requestedBy;
    if (!createdBy) continue;
    const paymentReference = request.clientUtr || `PR-${request.id.substring(0, 8).toUpperCase()}`;
    const paymentDate = dateOnlyInIndia(request.clientPaidAt || request.confirmedAt || new Date());

    const inserted = await db.transaction(async (tx) => {
      await lockVendorPaymentLedger(tx, request.vendorId);
      if (await vendorPaymentReferenceExists(tx, request.vendorId, paymentReference)) {
        return false;
      }
      await tx.insert(vendorPayments).values({
        vendorId: request.vendorId,
        paymentDate,
        paymentReference,
        amount: request.amount,
        paymentMethod: "bank_transfer",
        notes: `Payment received from client. UTR: ${request.clientUtr || "N/A"}. ${request.description}`,
        createdBy,
        orgId: request.orgId,
        projectId: request.projectId,
        createdAt: request.confirmedAt || new Date(),
      });
      return true;
    });
    if (inserted) insertedCount += 1;
  }

  return insertedCount;
}

/**
 * Repairs legacy payment rows that predate project attribution. Vendor and
 * workspace matching prevent a shared bank reference from crossing projects.
 */
export async function backfillVendorPaymentProjectIds(): Promise<void> {
  await db.execute(sql`
    WITH unique_matches AS (
      SELECT vp.id AS payment_id, MIN(pr.project_id) AS project_id
      FROM vendor_payments vp
      INNER JOIN payment_requests pr
        ON vp.vendor_id = pr.vendor_id
       AND (vp.org_id = pr.org_id OR vp.org_id IS NULL)
       AND lower(trim(vp.payment_reference)) = lower(trim(
         COALESCE(NULLIF(trim(pr.client_utr), ''), 'PR-' || UPPER(SUBSTRING(pr.id::text, 1, 8)))
       ))
      WHERE vp.project_id IS NULL
        AND pr.status = 'confirmed'
        AND pr.project_id IS NOT NULL
      GROUP BY vp.id
      HAVING COUNT(*) = 1
    )
    UPDATE vendor_payments vp
    SET project_id = unique_matches.project_id
    FROM unique_matches
    WHERE vp.id = unique_matches.payment_id
      AND vp.project_id IS NULL
  `);
}