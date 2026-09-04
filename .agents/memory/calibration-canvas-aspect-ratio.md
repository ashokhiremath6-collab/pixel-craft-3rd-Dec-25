---
name: Calibration canvas aspect ratio
description: Display rule for dimensionally calibrated elevation and room canvases.
---

Calibration canvases must preserve their source image aspect ratio; never force full width while independently capping height. Both elevation outlines and composed room artwork must use one uniform local scale so entered width-to-height ratios remain correct when marked wall proportions disagree with entered wall dimensions.

**Why:** Independent display constraints and unequal homography axis scales made correctly entered portrait artwork appear nearly square in both the elevation outline and composed room render.

**How to apply:** Keep canvas width and height automatic and constrain only with proportional maximum bounds. Any overlay must share the canvas's final displayed box. For both elevation and room targets, retain the projected local axis directions but normalize them to one shared scale before constructing the artwork quad.