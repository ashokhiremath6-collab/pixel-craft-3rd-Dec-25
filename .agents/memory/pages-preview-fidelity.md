---
name: Pages preview fidelity
description: Limits established by testing local Apple Pages conversion.
---

Local LibreOffice conversion successfully produced a readable PDF from a supplied modern Pages meeting-minutes document, but fonts, line wrapping and pagination differed from the Apple Pages screenshot. This is evidence for a readable-preview approach, not universal Pages compatibility or exact layout fidelity.

**Why:** The user wants meeting minutes readable in the app without manually exporting or sending confidential documents to a public converter.

**How to apply:** If implementing automatic conversion, preserve the original file, describe the result as a converted preview, handle conversion failures explicitly, and do not promise exact Apple Pages rendering.
