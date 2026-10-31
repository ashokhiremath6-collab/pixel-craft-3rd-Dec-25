export const PAYMENT_EMAIL_TAG = "Pixelcraft Payment";

/** Public request ID only; never use the confirmation-link bearer token. */
export function paymentEmailReference(requestId: string): string {
  return requestId.slice(0, 8).replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

export function paymentEmailSearch(requestId: string): string {
  const reference = paymentEmailReference(requestId);
  // The plain reference is also present in previously sent email subjects.
  return reference ? `in:anywhere subject:${reference}` : `in:anywhere subject:"${PAYMENT_EMAIL_TAG}"`;
}

export function paymentEmailGmailUrl(requestId: string): string {
  return `https://mail.google.com/mail/#search/${encodeURIComponent(paymentEmailSearch(requestId))}`;
}
