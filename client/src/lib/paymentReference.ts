export function displayPaymentReference(reference?: string | null): string {
  return /^HIST-\d{8}-\d+-\d+$/i.test(reference?.trim() ?? "") ? "" : reference ?? "";
}