---
name: Calibration canvas aspect ratio
description: Display rule for dimensionally calibrated elevation and room canvases.
---

Calibration canvases must preserve their source image aspect ratio; never force full width while independently capping height. Elevation outlines must share one global scale so different artworks compare accurately; room artwork uses one uniform scale evaluated locally for perspective.

**Why:** Independent display constraints and unequal homography axis scales made correctly entered portrait artwork appear nearly square. Using different local scales across a flat elevation also made a 43-inch artwork look taller than a 53-inch artwork.

**How to apply:** Keep canvas width and height automatic and constrain only with proportional maximum bounds. Any overlay must share the canvas's final displayed box. For elevation outlines, calculate one shared scale at the wall centre. For room targets, retain local projected axis directions and normalize them to one local scale.