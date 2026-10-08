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

A checked assignment is not proof of usable feature access. Distinguish an assignment whose checklist has never been saved from one deliberately saved with no enabled features; do not infer blanket permission from either.

**Why:** Existing assigned staff can have historical assignments without a saved checklist. Treating the checkbox as complete access makes missing projects look like a selector failure; silently repairing it with all features would defeat the explicit-access policy.

**How to apply:** Surface missing configuration to admins and require an explicit checklist save. For legacy assignments without workspace attribution, validate the project's active workspace and the target's membership before permitting access edits.