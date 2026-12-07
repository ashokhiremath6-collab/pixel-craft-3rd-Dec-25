---
name: SheetJS exports in native Node ESM
description: Why numeric Excel dates need production-shaped tests rather than only tsx/Vitest coverage.
---

For SheetJS (`xlsx`), use the CommonJS default export when accessing `SSF`. Do not assume a namespace import exposes every CommonJS property just because `read` and `utils` work.

**Why:** The development test runner exposed `SSF` through a namespace import, but the published native Node ESM runtime did not. Blank templates parsed successfully; importing designer-filled Excel date cells failed only when numeric-date conversion accessed that property.

**How to apply:** Exercise spreadsheet date conversion in a bundled native Node process matching the production module format, with real numeric Excel dates as well as empty cells. Preserve the workbook's 1900/1904 date system, and turn invalid date values into validation errors rather than server crashes.
