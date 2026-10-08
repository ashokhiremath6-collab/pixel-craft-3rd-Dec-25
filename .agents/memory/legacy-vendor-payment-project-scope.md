---
name: Legacy vendor payment project scope
description: Project-filtering rule for imported vendor payments that predate project assignment.
---

Legacy vendor payments with no project ID may appear only under the vendor's sole linked project. If a vendor is linked to zero or multiple projects, do not infer ownership.

**Why:** Historical date-and-amount imports were stored without a project and consequently appeared in every project ledger for that vendor.

**How to apply:** Filter vendor-payment responses by the selected project. Include null-project legacy rows only when the vendor has exactly one project link and it matches the selection. Stamp the selected project on every new import.

Payments belong to their assigned project, not to every project that employs the vendor.

**Why:** The user reported a large Delville payment being counted in Shamrock because the contractor serves both projects. Correcting the account must not delete the genuine payment.

**How to apply:** Preserve the payment and its original ownership. Never broaden explicit project attribution using vendor membership or a bank reference alone; require vendor/workspace matching for legacy reference inference.

Determine sole-project legacy ownership from all of the vendor's project links, not only projects visible to the caller.

**Why:** A client authorized for just one of a vendor's several projects would otherwise appear to be the vendor's sole-project client and inherit unrelated unassigned transactions.

**How to apply:** Apply the same inference rule to Client portal payments, invoices and vendor lists. Authorize the selected project first, then filter financial records; caller visibility must not change ownership inference.