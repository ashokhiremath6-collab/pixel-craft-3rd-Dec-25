---
name: Vitest DOM coverage configuration
description: Vite transformer requirements and test-discovery boundaries for browser-style Vitest tests.
---

Use `oxc.jsx.runtime: "automatic"` for Vitest when a DOM test imports TSX files. Keep test discovery scoped to the repository's `test/` directory.

**Why:** Vitest's bundled Vite uses OXC; the project TypeScript configuration preserves JSX, which otherwise reaches import analysis untransformed. Unscoped discovery can also collect vendored `.cache` test sources.

**How to apply:** When adding or adjusting DOM-based tests, retain the OXC JSX setting and the first-party test include glob in the Vitest configuration. Do not rely on the application Vite config to supply this test transform.