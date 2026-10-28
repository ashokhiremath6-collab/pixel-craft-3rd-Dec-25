---
name: Repeated live UI failures
description: Distinguish an unpublished fix from a failed fix when the user reports the same problem again.
---

When a user reports that a UI fix is still broken, verify which implementation the published site actually serves before editing it again.

**Why:** An initial repeated GPay scrolling failure coincided with the live site serving the original unbounded dialog. On a later report, the live bundle did contain the fix, so publication alone did not explain the continued problem. Browser wheel tests over just the form had missed the backdrop area.

**How to apply:** Obtain the production URL through deployment metadata, follow the main bundle to the relevant lazy-loaded component, and compare the specific changed behavior. State plainly when publication is required rather than claiming a second code fix.

For payment windows that can exceed screen height, test wheel input over both the form and the shaded surrounding area. A scrollable overlay containing the dialog supports both; an internally scrolling dialog still leaves the surrounding area scroll-locked. Keep this behavior opt-in so other dialogs retain their existing layout.
