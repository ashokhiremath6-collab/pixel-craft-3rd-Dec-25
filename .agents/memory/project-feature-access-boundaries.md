---
name: Project feature access boundaries
description: Authorization rules that keep per-project feature selection separate from workspace roles and portal access.
---

## Rule
Per-project feature selections control which project areas a staff member may enter. Admin is unrestricted; Designers and Project Managers require an explicit project assignment plus an explicitly saved feature checklist.

**Why:** Feature checks alone are not a complete authorization layer. An unscoped role lookup can accidentally borrow privileges from another workspace, while applying the staff checklist to client or vendor portals can break their established project access.

**How to apply:**
- Resolve role checks against `req.orgId`; never use an unscoped role lookup on a multi-workspace request.
- Treat an explicit empty feature list and a missing permission row as denial. Role defaults may prefill the admin's checklist UI, but only the saved checklist grants server access.
- Scope both Designers and Project Managers to assigned projects; only Admin may bypass assignment checks.
- Apply the feature checklist to staff roles. Client and vendor portal routes retain their existing project-membership and role checks.
- For resource-ID routes and exports, resolve every resource to its project and enforce that project's feature selection before reading or mutating it.
- Access preview must run read-only under the selected member's server-side identity/context; never combine admin API data with simulated staff navigation.