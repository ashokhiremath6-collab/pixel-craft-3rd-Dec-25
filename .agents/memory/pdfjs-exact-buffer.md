---
name: PDF.js exact buffer boundaries
description: Why server-side PDF extraction must not pass pooled Node Buffers directly to older PDF.js builds.
---

When passing uploaded PDF data to the bundled older PDF.js parser, first copy it into an exact-sized `Uint8Array`. Route all server-side PDF text extraction through the shared helper that enforces this boundary.

**Why:** Older PDF.js builds can ignore a Node Buffer's byte offset and inspect the full pooled backing `ArrayBuffer`. That caused valid PDFs to fail with `bad XRef entry` and produced warnings showing unrelated pooled-memory bytes being interpreted as PDF data.

**How to apply:** Any new PDF extraction path should use the shared server PDF text/layout helper rather than calling the parser package with a raw upload Buffer.