---
name: Offline assembly parity
description: Why local finals use the existing browser assembly and reject preview ambiguities rather than repairing imports.
---

The offline pilot must capture the actual assembled Three scene rather than import raw models independently in Blender. Preserve accepted quirks (including untagged override textures) and fail explicit ambiguities; do not silently repair differences during conversion.

**Why:** Browser loaders and overrides change imported material state. Some single-material OBJ/MTL files are assigned a material array without draw groups by the preview, so a second importer would render geometry the preview does not draw. Input hash equality alone would hide this discrepancy.

**How to apply:** Fix preview bugs as separate work, with fidelity validation of any affected accepted scene. Keep strict missing-UV/material-group checks in the adapter. Blender float32 values require toleranced geometry/camera comparisons, not strict double equality; transformed screen-space checks are more useful than visual resemblance alone.

Normalize both Blender pixel-aspect components to at least 1 when compensating for integer output-size rounding.

**Why:** Blender clamps a component below 1 without throwing. A portrait accepted aspect can otherwise acquire a small but measurable framing change despite the correct camera matrix and vertical scale.

**How to apply:** Set the ratio using X or Y as appropriate, then verify projected coordinates against Three, including fractional portrait aspects. Do not loosen the projection tolerance to conceal clamping.
