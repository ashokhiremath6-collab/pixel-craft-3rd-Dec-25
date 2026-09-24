/**
 * The legacy column is named clientUtr, but for GPay it stores the Google Pay
 * transaction ID (UPI reference), not a bank UTR.
 */
export function validatePaymentConfirmationReference(
  value: unknown,
  paymentMethod: string | null | undefined,
): { value: string; error?: never } | { value?: never; error: string } {
  const isGpay = paymentMethod === "gpay" || paymentMethod === "upi";
  const label = isGpay ? "GPay transaction ID" : "UTR / transaction reference";
  if (typeof value !== "string") return { error: `${label} is required` };
  const reference = value.trim();
  if (!reference) return { error: `${label} is required` };
  if (reference.length > 120) return { error: `${label} must be 120 characters or fewer` };
  return { value: reference };
}