---
name: GPay payment references
description: Distinguish Google Pay confirmation IDs from bank transfer UTRs
---

Require a Google Pay transaction ID when a client or staff member confirms a GPay payment; bank transfers continue to use a UTR. The existing `clientUtr` payment-request field stores either reference depending on the vendor payment method.

**Why:** The ledger already uses that field as its payment reference. Adding a separate column would require a production migration and risk breaking existing payment matching. The user explicitly wants a Google Pay number rather than a bank UTR on GPay payments.

**How to apply:** Use method-specific labels and validate both public-link and authenticated confirmation endpoints. Keep payment ledger matching against the stored reference, but don't call it a UTR in GPay-facing views.