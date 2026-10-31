import { validatePaymentConfirmationReference } from "./paymentConfirmationReference";

interface RequestRecord {
  id: string;
  status: string;
  vendorId: string;
  clientUtr: string | null;
}
interface ConfirmationStore<T extends RequestRecord> {
  find: (token: string) => Promise<T | undefined>;
  paymentMethod: (vendorId: string) => Promise<string | null | undefined>;
  /** Must update only pending/acknowledged requests, atomically. */
  record: (id: string, token: string, reference: string) => Promise<T | undefined>;
}

export async function confirmPublicPayment<T extends RequestRecord>(
  token: string, submittedReference: string, store: ConfirmationStore<T>,
): Promise<{ status: number; body: T | { error: string; code?: string } }> {
  const reference = submittedReference.trim();
  function completed(pr: T) {
    if (pr.status !== "client_paid" && pr.status !== "confirmed") return null;
    // Retrying a successful submission never rewrites the reference or timestamps.
    if (reference && reference === pr.clientUtr) return { status: 200, body: pr };
    return {
      status: 409,
      body: pr.status === "confirmed"
        ? { code: "PAYMENT_VERIFIED", error: "Your designer has already verified this payment. No further submission is needed." }
        : { code: "REFERENCE_RECORDED", error: "A payment reference is already recorded and is awaiting your designer's verification. Contact your designer if it needs correcting." },
    };
  }
  const pr = await store.find(token);
  if (!pr) return { status: 404, body: { error: "Payment request not found" } };
  const existing = completed(pr);
  if (existing) return existing;
  if (!["pending", "acknowledged"].includes(pr.status)) {
    return { status: 409, body: { error: "This payment request is no longer active" } };
  }
  const validated = validatePaymentConfirmationReference(reference, await store.paymentMethod(pr.vendorId));
  if (validated.error) return { status: 400, body: { error: validated.error } };
  const updated = await store.record(pr.id, token, validated.value!);
  if (updated) return { status: 200, body: updated };
  // Another submission or designer action won the race. Never overwrite it.
  const current = await store.find(token);
  if (current) {
    const result = completed(current);
    if (result) return result;
  }
  return { status: 409, body: { error: "The payment request changed. Please reload this page before trying again." } };
}
