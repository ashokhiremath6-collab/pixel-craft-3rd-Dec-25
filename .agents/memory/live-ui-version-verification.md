---
name: Repeated live UI failures
description: Distinguish an unpublished fix from a failed fix when the user reports the same problem again.
---

When a user reports that a UI fix is still broken, verify which implementation the published site actually serves before editing it again.

**Why:** A repeated GPay scrolling failure was traced to the live site still serving the original unbounded dialog, while the preview fix passed actual browser wheel tests at desktop and phone viewport sizes with the QR image present.

**How to apply:** Obtain the production URL through deployment metadata, follow the main bundle to the relevant lazy-loaded component, and compare the specific changed behavior. State plainly when publication is required rather than claiming a second code fix.
