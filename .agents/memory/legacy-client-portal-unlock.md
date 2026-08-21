---
name: Legacy client portal unlock
description: Defines how the Client portal handles existing projects that never used the in-app proposal workflow.
---

An assigned project with no in-app proposal record must receive the normal, unlocked Client portal. A sent proposal awaiting acceptance remains locked, while an accepted proposal unlocks it.

**Why:** Existing projects may have completed their proposal stage outside the app. Requiring an in-app acceptance record incorrectly traps those clients on the Brief and Proposal pages.

**How to apply:** Keep proposal gating limited to projects that actually have a sent proposal awaiting acceptance; do not infer “not accepted” merely from a missing proposal record.