---
name: Artwork placement marker contrast
description: Visibility rule for persistent artwork placement markers on scaled elevation drawings.
---

All saved artwork placement outlines and centre targets must remain high-contrast; do not weaken inactive markers merely to distinguish the selected artwork.

**Why:** On scaled elevation drawings, a thinner green inactive outline blended into drawing lines and looked as though the saved placement had disappeared, even though its centre remained stored.

**How to apply:** Keep every saved marker visually strong and persistent. Show current selection through the artwork card or another independent treatment rather than reducing marker contrast.

Measurement controls must clear a saved placement only when the numeric value or unit actually changes, not whenever a browser emits a change/blur event with the existing value.

**Why:** Safari can emit field events while focus moves between artwork cards; unconditional placement clearing makes the previous outline and centre target disappear.

**How to apply:** Compare the next measurement with the stored value before resetting placement state.