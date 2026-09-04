---
name: Calibration canvas aspect ratio
description: Display rule for dimensionally calibrated elevation and room canvases.
---

Calibration canvases must preserve their source image aspect ratio; never force full width while independently capping height.

**Why:** Independent width and height constraints stretched a scaled elevation horizontally, making correctly calculated portrait artwork outlines appear nearly square and misleading users about entered dimensions.

**How to apply:** Keep canvas width and height automatic and constrain only with proportional maximum bounds. Any overlay must share the canvas's final displayed box.