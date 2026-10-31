---
name: GPay payment references
description: Distinguish Google Pay confirmation IDs from bank transfer UTRs
---

Require a Google Pay transaction ID when a client or staff member confirms a GPay payment; bank transfers continue to use a UTR. The existing `clientUtr` payment-request field stores either reference depending on the vendor payment method.

**Why:** The ledger already uses that field as its payment reference. Adding a separate column would require a production migration and risk breaking existing payment matching. The user explicitly wants a Google Pay number rather than a bank UTR on GPay payments.

**How to apply:** Use method-specific labels and validate both public-link and authenticated confirmation endpoints. Keep payment ledger matching against the stored reference, but don't call it a UTR in GPay-facing views.

## Submission is not verification
Client submission means the reference is recorded and awaiting designer verification; only the designer-confirmed state means verified.

**Why:** A fresh request could display “Already confirmed” after a reference had been recorded moments earlier, even though the designer had not verified it. Retried submissions must not become misleading errors.

**How to apply:** A repeat of the same reference is idempotent and preserves timestamps. Different references must not overwrite existing submissions. Use conditional updates for active requests and re-read after a competing update; keep the public page's status current.