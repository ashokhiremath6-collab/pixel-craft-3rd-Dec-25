---
name: Project feature access boundaries
description: Authorization rules that keep per-project feature selection separate from workspace roles and portal access.
---

## Rule
Per-project feature selections control which project areas a staff member may enter. They never grant edit powers beyond the member's role in the active workspace.

**Why:** Feature checks alone are not a complete authorization layer. An unscoped role lookup can accidentally borrow privileges from another workspace, while applying the staff checklist to client or vendor portals can break their established project access.

**How to apply:**
- Resolve role checks against `req.orgId`; never use an unscoped role lookup on a multi-workspace request.
- Treat an explicit empty feature list as a deliberate denial. A missing permission row continues to use role defaults for legacy assignments.
- Apply the feature checklist to staff roles. Client and vendor portal routes retain their existing project-membership and role checks.
- For resource-ID routes and exports, resolve every resource to its project and enforce that project's feature selection before reading or mutating it.