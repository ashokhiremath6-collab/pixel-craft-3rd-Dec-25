---
name: Browser testing fallback
description: What to do when the documented specialized testing helper is unavailable in this workspace.
---

If creating the documented specialized testing helper returns “Unknown config kind: testing,” use a documented general helper for the same browser-verification scope rather than retrying the unavailable kind.

**Why:** The platform rejected the specialized kind despite its presence in the testing instructions. A general helper successfully verified the protected rendering workflow using the installed browser tooling.

**How to apply:** Only when testing instructions require delegated browser verification and the specialized kind is rejected. Keep the helper testing-only, use disposable synthetic login data, and never change shipped authentication to make testing possible. Recheck availability in a future environment rather than assuming the limitation is permanent.
