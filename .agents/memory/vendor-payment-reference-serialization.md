---
name: Vendor payment reference serialization
description: Why vendor-ledger writes use per-vendor transaction locks instead of a database unique index.
---

All vendor-payment writers, including startup reconciliation, must serialize by vendor and recheck a trimmed, case-insensitive payment reference inside the same transaction before inserting.

**Why:** Historical ledger data can already contain duplicate references, so adding a unique database index is not safely deployable without a separate reconciliation. Read-then-insert checks alone race under simultaneous confirmations, imports, or application starts. References are unique per vendor, not globally.

**How to apply:** Any new path that creates a vendor-ledger payment must participate in the same per-vendor transaction-lock protocol. Historical project attribution may update only an unambiguous vendor/workspace/reference match; never guess when multiple payment requests match.