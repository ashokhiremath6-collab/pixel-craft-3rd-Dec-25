---
name: Client access authority
description: Defines the security boundary between project contact metadata and Client portal authorization.
---

`project_clients` is the only source of Client project authorization. A project's `clientEmail` field is contact metadata only and must never be read, copied, synchronized, or backfilled into access-control decisions.

**Why:** If ordinary project saves or startup backfills recreate access from contact metadata, an Admin's explicit revocation is silently undone and non-Admin project editors can indirectly grant Client portal access.

**How to apply:** Create, replace, and revoke Client access only through the Admin-controlled Client access workflow. Require the active workspace role to be exactly `client` before honoring a case-normalized, active-org `project_clients` mapping.