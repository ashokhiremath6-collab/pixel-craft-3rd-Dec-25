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