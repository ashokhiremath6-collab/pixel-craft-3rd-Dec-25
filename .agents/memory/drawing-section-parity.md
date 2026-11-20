---
name: Drawing section parity
description: Permission drawings reuse the Working Drawings workflow while retaining independent records and access.
---

Permission drawings is a separate section with the same functions as Working Drawings, not a new statutory-approval workflow.

**Why:** The user explicitly confirmed this scope on 2026-10-08. Preserve the established drawing workflow rather than inventing an approval process.

**How to apply:** Keep uploaded records and access selections separate by drawing section. Exercise the shared revision-history, upload, viewing, edit and delete paths when adding or changing a drawing section: reuse can expose inherited failures that a list-only test misses.

Project selectors must use the current section's saved access, not require unrelated access to the general Projects area.

**Why:** A staff member can legitimately receive access to just one drawing section. A generic Projects-only selector would hide their assigned project despite the correct section access.

**How to apply:** Keep section-specific project queries distinct in the cache. Do not automatically expand existing saved checklists when adding new sections.

CAD and PDF counterparts in Permission drawings should remain separate files; do not automatically overwrite the CAD or treat the PDF as its next revision.

**Why:** A PDF counterpart failed after a successful CAD upload because both defaulted to the same extension-free title. Retaining format distinctions resolves the collision without altering the accepted CAD record or changing the revision workflow.

**How to apply:** Preserve filename extensions in this section's default upload titles. Explicit duplicate titles should ask the user to change the title or deliberately upload a revision, not silently replace existing content.

Forward drawings as actual PDF attachments, not private app URLs or temporary signed links. Prepare the file before the share-button click.

**Why:** Recipients may not have app access, signed links expire, and iOS native sharing requires a fresh user gesture; waiting for a file download inside that gesture can lose permission to open the share sheet.

**How to apply:** Keep the existing authorization on file retrieval, pass a prepared PDF File to native sharing, and offer an explicit file-download alternative when sharing is unsupported.

Direct email from Pixelcraft is the approved drawing-forwarding workflow, alongside native sharing for WhatsApp and other apps.

**Why:** The user confirmed forwarding worked but found the Acrobat email with a storage-ID filename inelegant; they explicitly chose direct email while keeping native sharing.

**How to apply:** Use the project, drawing title and selected revision in the email and attachment name. Attach the actual PDF, not a private viewer link, and never claim a send succeeded when no mail service is configured.

CAD downloads must retain the original filename, including its extension, independent of the storage ID.

**Why:** A browser can ignore a page's suggested name on a cross-origin storage link, leaving the downloaded drawing hard to identify or open.

**How to apply:** Send a named attachment from the authenticated app origin. Preserve the file bytes and apply the same drawing, revision, and project access checks as for preview. Keep DWG download distinct from in-app preview.
