---
name: Legacy home-workspace roles
description: Safe compatibility rule for old user role records that have no workspace ID.
---

## Rule
An active legacy role with no workspace ID may be treated as the user's role only when the requested workspace matches the user's home workspace. An explicit workspace-scoped role always takes precedence.

**Why:** Older workspaces can have valid role records with no workspace ID. Ignoring them makes workspace switching fall back elsewhere, while applying them globally would create cross-workspace privilege escalation. Home-workspace-only membership checks also rejected listed multi-workspace staff when admins assigned projects.

**How to apply:** Use the same home-workspace-only fallback for role lookup, workspace member listing, and role changes. A role change must persist an explicit workspace scope and must not report success if no record was updated. A workspace switch must verify that an effective role exists and persist the session before returning success.