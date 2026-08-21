---
name: Durable deletion across database and object storage
description: How to safely delete records that own private object-storage files.
---

Use a durable pending-deletion state for records whose deletion spans PostgreSQL and object storage. Commit the pending state first, exclude pending records from reads and downloads, then delete objects idempotently and remove metadata only after cleanup succeeds.

**Why:** A database transaction cannot roll back an external object deletion. Deleting files inside a SQL transaction can leave visible records with broken attachments after partial failure, while deleting metadata first can leave private files reachable without a durable retry path.

**How to apply:** Any feature that owns object-storage files should make cleanup retryable across process restarts, treat missing objects as already deleted, and serialize edits/deletes so no new files can be attached after deletion begins.