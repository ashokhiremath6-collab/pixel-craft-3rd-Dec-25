---
name: Multer fieldSize vs base64 in text fields
description: "AI Service Busy" toast can mask MulterError "Field value too long" when base64 image data rides in a multipart text field
---
Rule: any multer-handled endpoint whose text fields may carry base64 image data (e.g. AI render `referenceItems` JSON with saved-asset imageData) must set `limits.fieldSize` well above the default 1 MB.

**Why:** Multer's default fieldSize (1 MB) rejected an AI render request whose referenceItems JSON embedded a saved asset's base64 image; the client's generic error mapping surfaced it as "AI Service Busy — auto-retry in 30s", hiding the real cause. Seen in production deployment logs as `MulterError: Field value too long`.

**How to apply:** When a client packs binary data into a multipart *field* (not a file part), either bump `fieldSize` on that multer instance or, better, send it as a file part. When users report "AI Service Busy", check deployment logs for MulterError before blaming the AI provider.
