---
name: Mobile PDF pagination
description: Why mobile document previews use explicit page navigation instead of embedded browser PDF scrolling.
---

On narrow screens, use an explicit page renderer and navigation for multi-page PDF previews rather than placing the browser's native PDF viewer in a fixed-height transformed iframe.

**Why:** A user reported that a progress-report PDF exposed only two pages on mobile. Embedded mobile PDF viewers can trap scrolling or limit the accessible content, regardless of the underlying document's page count.

**How to apply:** When building or changing a mobile PDF preview, show a page count and controls to reach every page; preserve a download option if rendering fails. Do not infer the stored file has only two pages from what its mobile iframe displays.