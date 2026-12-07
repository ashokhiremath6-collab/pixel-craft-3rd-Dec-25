---
name: External agency access boundaries
description: Product intent and conservative scope of external contributors.
---

External agencies may view and upload only in explicitly assigned projects and explicitly selected document sections. They are not organisation administrators and must not inherit access to another workspace.

**Why:** The owner requested a distinct external role and chose “View and upload selected sections.” Treating that as Designer or Project Manager access would grant unrelated editing, deletion, approval and administration powers.

**How to apply:** Keep the real external role throughout authorization rather than impersonating another role. Default-deny unsupported actions and require project-specific checks after multipart parsing. Initial supported sections are project viewing, moodboards, renders, the three drawing sections, meeting minutes and progress reports. Expanding into shared libraries, financial records or AI tools requires deliberate access design; never enable them just by adding another role string to a staff check.
