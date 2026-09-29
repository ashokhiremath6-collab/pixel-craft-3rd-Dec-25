---
name: Progress report attachment staging
description: Avoid long database transactions while adding files to existing reports
---

For progress-report edits, upload attachments to object storage before acquiring a database transaction and report row lock. If database persistence fails, clean up staged objects.

**Why:** A project manager saw a generic save failure while a previously saved report had a summary but no attachment. Earlier reports had similarly sized attachments, so per-file size was unlikely. The edit path previously waited on network uploads while holding a database transaction open; that can cause timeouts, although the original failure was not conclusively captured in production logs.

**How to apply:** Keep network I/O out of transaction callbacks in new report/attachment workflows. Preserve transactional attachment-limit checks and cleanup of staged files if a save fails. Do not claim a production upload is verified until one completes after publishing.