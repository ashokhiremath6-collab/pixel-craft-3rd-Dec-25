---
name: Vendor payment reference serialization
description: Why vendor-ledger writes use per-vendor transaction locks instead of a database unique index.
---

All vendor-payment writers, including startup reconciliation, must serialize by vendor and recheck a trimmed, case-insensitive payment reference inside the same transaction before inserting.

**Why:** Historical ledger data can already contain duplicate references, so adding a unique database index is not safely deployable without a separate reconciliation. Read-then-insert checks alone race under simultaneous confirmations, imports, or application starts. References are unique per vendor, not globally.

**How to apply:** Any new path that creates a vendor-ledger payment must participate in the same per-vendor transaction-lock protocol. Historical project attribution may update only an unambiguous vendor/workspace/reference match; never guess when multiple payment requests match.

Historical reconciliation must use the same reference identity as payment creation, including the generated request reference when no bank reference was supplied.

**Why:** Valid older payments without a UTR can otherwise remain outside their project statement even though the payment itself is recorded.

**How to apply:** Match normalized bank references or their generated fallback consistently; repair only unassigned, unambiguous records and never create another payment merely to make a statement refresh.