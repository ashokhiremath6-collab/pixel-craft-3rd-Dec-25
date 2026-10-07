---
name: Render accuracy requirements
description: Product requirements for geometry-preserving renders, faithful assets, and reversible edits.
---

Designers can provide SketchUp 3D model exports together with screenshots showing the intended view. Native SketchUp files may also arrive as Google Drive links, with separate product photos and collaged moodboards. Furniture and other assets can be supplied as 3D models and reference images. The user wants guidance on what inputs are genuinely needed for the best results.

The requested workflow must preserve source-model dimensions, reproduce supplied assets faithfully, support a full composition beyond the existing small reference limit, and avoid irreversible changes.

**Why:** The user reported that current generated renders lose dimensional integrity and some changes are irreversible. They specifically requested advice and a plan before implementation.

**How to apply:** Distinguish deterministic rendering of verified model geometry from AI concept imagery. Do not promise exact dimensions or unseen asset reconstruction from screenshots/photos alone; clarify camera and unit requirements. Preserve original sources and accepted versions, and review the agreed project plan before building.

The local offline final-render pilot and initial appearance recipe were explicitly approved on 2026-10-06; see local-render-approval.md for the approval boundary. No paid render farm, third-party asset transfer or native SKP conversion is authorized. Preserve the accepted manifest and fixed camera; use an approved appearance recipe and reversible output.

**Why:** The follow-up explicitly requires cost/infrastructure comparison before integration and does not authorize paid services or native conversion. Input hashes establish byte identity, not evidence that an uploaded image was rendered from those inputs.

**How to apply:** Keep real-time previews and conceptual AI separate. Require a trusted worker receipt before asserting image-to-scene fidelity; never use generative redrawing to finish verified structure.
