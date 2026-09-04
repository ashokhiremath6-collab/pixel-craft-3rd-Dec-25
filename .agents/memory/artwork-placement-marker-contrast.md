---
name: Artwork placement marker contrast
description: Visibility rule for persistent artwork placement markers on scaled elevation drawings.
---

All saved artwork placement outlines and centre targets must remain high-contrast; do not weaken inactive markers merely to distinguish the selected artwork.

**Why:** On scaled elevation drawings, a thinner green inactive outline blended into drawing lines and looked as though the saved placement had disappeared, even though its centre remained stored.

**How to apply:** Keep every saved marker visually strong and persistent. Show current selection through the artwork card or another independent treatment rather than reducing marker contrast.

Measurement controls must preserve a saved placement when the numeric value or unit changes; update the marker at the existing centre and clamp that centre only if the new dimensions approach a wall edge.

**Why:** Safari can emit transient field events while focus moves between artwork cards; any placement-clearing behavior can make the previous outline and centre target disappear.

**How to apply:** Compare the next measurement with the stored value, retain the centre, and pass it through the wall-clamping calculation when the dimensions genuinely change.

After placing an artwork, automatically select the next unplaced artwork. Otherwise, a user's next elevation click moves the same numbered marker instead of placing the next image.