---
name: Project cost payment and invoice policy
description: User-required treatment of paid costs without invoices and the limits of invoice coverage alerts.
---

Recorded payments must appear in Project Cost even if no quote or invoice exists. Users must be prompted to upload the missing invoice.

**Why:** The user reported Delville showing a blank project cost despite payments being recorded in Accounts.

**How to apply:** Keep quoted, paid and invoiced amounts distinct. Paying an invoice does not incur that cost twice. Do not hide a vendor because it lacks a selected quote or a category link. Differences compare vendor totals within the project; without explicit allocations they cannot certify reconciliation of particular payments and invoices.

Only call an invoice missing when no invoice record exists for the vendor in that project. Where invoices already exist, offer review of the existing invoices/payments rather than asking for another upload.

**Why:** The user reported that “Invoice needed” warnings were asking for invoices already uploaded. A positive payment/invoice difference is not proof of a missing document.

**How to apply:** Determine existence from invoice counts, not a positive monetary total (a zero-value invoice may still have been recorded). Preserve the actual totals and project/workspace isolation; do not erase differences or auto-assign invoices to make reminders disappear.
