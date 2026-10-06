---
name: Render accuracy requirements
description: Product requirements for geometry-preserving renders, faithful assets, and reversible edits.
---

Designers can provide SketchUp 3D model exports together with screenshots showing the intended view. Furniture and other assets can be supplied as 3D models and reference images. The user wants guidance on what inputs are genuinely needed for the best results.

The requested workflow must preserve source-model dimensions, reproduce supplied assets faithfully, support a full composition beyond the existing small reference limit, and avoid irreversible changes.

**Why:** The user reported that current generated renders lose dimensional integrity and some changes are irreversible. They specifically requested advice and a plan before implementation.

**How to apply:** Distinguish deterministic rendering of verified model geometry from AI concept imagery. Do not promise exact dimensions or unseen asset reconstruction from screenshots/photos alone; clarify camera and unit requirements. Preserve original sources and accepted versions, and review the agreed project plan before building.
