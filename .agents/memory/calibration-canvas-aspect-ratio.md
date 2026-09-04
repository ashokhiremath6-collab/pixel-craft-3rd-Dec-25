---
name: Calibration canvas aspect ratio
description: Display rule for dimensionally calibrated elevation and room canvases.
---

Calibration canvases must preserve their source image aspect ratio; never force full width while independently capping height. Artwork outlines on scaled elevations must also use one uniform drawing scale so their entered width-to-height ratio stays visible even when marked wall proportions disagree with entered wall dimensions. Keep full projective distortion for room placement only.

**Why:** Independent display constraints and unequal homography axis scales both made correctly entered portrait artwork outlines appear nearly square, misleading users about their dimensions.

**How to apply:** Keep canvas width and height automatic and constrain only with proportional maximum bounds. Any overlay must share the canvas's final displayed box. Normalize local elevation axes to one scale for artwork outlines; do not apply that normalization to the perspective room projection.