export function PaymentPurposePreview({ description, remarks }: { description: string; remarks?: string }) {
  return (
    <section aria-label="Client email preview" className="rounded-lg border bg-muted/40 p-3 text-sm space-y-2">
      <p className="font-semibold">Client email preview</p>
      <div>
        <p className="font-medium">Purpose of payment</p>
        <p className="whitespace-pre-wrap break-words">{description?.trim() ? description : "Enter what this payment is for above."}</p>
      </div>
      {remarks?.trim() && (
        <div>
          <p className="font-medium">Payment terms / remarks</p>
          <p className="whitespace-pre-wrap break-words">{remarks}</p>
        </div>
      )}
    </section>
  );
}
