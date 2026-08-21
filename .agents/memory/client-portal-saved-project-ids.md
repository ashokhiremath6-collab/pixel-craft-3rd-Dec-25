---
name: Client portal saved project IDs
description: Covers validation of the project remembered by Client Portal preview across workspaces and access changes.
---

A project ID remembered by Client Portal preview must be checked against the current `/api/client-portal/projects` result before any project-specific request is made.

**Why:** A stale project ID from another workspace or an older access grant caused the portal to query an inaccessible project. The resulting 403 responses looked like a proposal-stage lock even though the client had valid assignments.

**How to apply:** Derive the effective selection only from currently accessible project IDs, replace invalid persisted selections with the first accessible project, and clear the saved value when none remain.