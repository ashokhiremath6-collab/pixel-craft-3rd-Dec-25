---
name: Private file authorization
description: Why attachment references cannot independently grant private-file access.
---

## Rule
Private-file access must be scoped to the active workspace and the owning record's project/feature. Authentication, uploader ownership, activity entries and a newly added attachment reference are not sufficient.

**Why:** File paths can be copied into editable records. Allowing any one matching reference to grant access lets someone attach another project's or workspace's known private path to a record they control.

**How to apply:** Conflicting workspace/project references fail closed. Do not change this to an unrestricted “any matching reference” rule to repair a sharing issue. Intentional broader sharing needs trusted, server-established provenance and an explicit sharing policy. Preserve token-authorized public portal routes separately.

## Release boundary
Online billing remains unavailable until checkout, portal and webhook handling are configured and tested together. Hiding or disabling upgrade actions is deliberate; do not enable billing merely because a payment SDK is installed.

**Why:** The release review found visible upgrade actions pointing to disabled endpoints.

**How to apply:** Treat billing as unavailable unless the server explicitly reports it enabled; keep current plan information readable.
