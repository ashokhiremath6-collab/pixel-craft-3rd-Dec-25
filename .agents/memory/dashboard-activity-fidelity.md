---
name: Dashboard activity fidelity
description: Dashboard activity must open the original item rather than a general page or a newer file
---

Dashboard activities should open the specific file or record represented by that event. If there are several attachments, offer a file chooser. Non-file activities should open the matching record or message.

**Why:** The user explicitly requested this across all dashboard activities after invoice activity opened Accounts instead of the uploaded invoice. Substituting a newer file or a general page makes an activity link misleading.

**How to apply:** Preserve original file and revision identifiers in newly recorded events. For historical events, resolve only unambiguous matches. If the original is unavailable or ambiguous, explain that rather than guessing or silently opening the latest version. Retain existing file authorization.
