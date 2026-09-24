---
name: Vendor GPay QR storage
description: Why vendor payment QR images use private object storage without a vendor database column
---

Store vendor GPay QR images at a deterministic path in private object storage. Never expose the bucket path to clients: the server resolves it only after checking workspace/vendor access or a valid payment-request link.

**Why:** Production Neon DDL is unreliable for new vendor columns, and payment QR images must be replaceable without embedding large image data in relational records. A fixed object key makes replacement and removal possible without a new schema migration.

**How to apply:** Future QR-related features should use the same private object identity and access rules, and check object existence rather than infer it from a database field. When deleting vendors permanently, clean up their QR object too.