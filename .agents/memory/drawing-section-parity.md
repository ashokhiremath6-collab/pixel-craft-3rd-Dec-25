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
