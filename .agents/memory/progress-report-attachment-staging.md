---
name: Progress report attachment staging
description: Avoid long database transactions while adding files to existing reports
---

For progress-report edits, upload attachments to object storage before acquiring a database transaction and report row lock. If database persistence fails, clean up staged objects.

**Why:** A project manager saw a generic save failure while a previously saved report had a summary but no attachment. Earlier reports had similarly sized attachments, so per-file size was unlikely. The edit path previously waited on network uploads while holding a database transaction open; that can cause timeouts, although the original failure was not conclusively captured in production logs.

**How to apply:** Keep network I/O out of transaction callbacks in new report/attachment workflows. Preserve transactional attachment-limit checks and cleanup of staged files if a save fails. Do not claim a production upload is verified until one completes after publishing.

Report attachment bytes should travel directly to private storage; report saves should send only text and server-issued upload IDs.

**Why:** The user reported HTTP 413 despite the app's existing 50 MB per-file allowance. Raising the app limit cannot reliably resolve a rejection at another request boundary; production telemetry did not identify the rejecting layer.

The user subsequently confirmed that the project manager successfully uploaded a report after the direct-storage change.

**Why:** This confirms a real upload succeeded, not just automated checks. It does not identify the original rejecting layer or guarantee every future upload.

**How to apply:** Bind temporary upload IDs to the user's session, workspace and project; validate actual size and file signature before saving. Copy verified bytes to a new private object so an unexpired staging upload URL cannot overwrite a saved attachment. Retain existing project authorization, quota checks, transactional attachment limits and failed-save cleanup.