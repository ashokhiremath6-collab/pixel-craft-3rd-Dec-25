---
name: Render accuracy requirements
description: Product requirements for geometry-preserving renders, faithful assets, and reversible edits.
---

Designers can provide SketchUp 3D model exports together with screenshots showing the intended view. They use desktop SketchUp on Mac or Windows. Native SketchUp files may also arrive as Google Drive links, with separate product photos and collaged moodboards. Furniture and other assets can be supplied as 3D models and reference images. The user wants guidance on what inputs are genuinely needed for the best results.

The requested workflow must preserve source-model dimensions, reproduce supplied assets faithfully, support a full composition beyond the existing small reference limit, and avoid irreversible changes.

**Why:** The user reported that current generated renders lose dimensional integrity and some changes are irreversible. They specifically requested advice and a plan before implementation.

**How to apply:** Distinguish deterministic rendering of verified model geometry from AI concept imagery. Do not promise exact dimensions or unseen asset reconstruction from screenshots/photos alone; clarify camera and unit requirements. Preserve original sources and accepted versions, and review the agreed project plan before building.

The local offline final-render pilot and initial appearance recipe were explicitly approved on 2026-10-06; see local-render-approval.md for the approval boundary. No paid render farm or third-party asset transfer is authorized. Native SketchUp intake is a separate import requirement described below. Preserve the accepted manifest and fixed camera; use an approved appearance recipe and reversible output.

**Why:** The final-render follow-up explicitly requires cost/infrastructure comparison before integration and does not authorize paid services or native conversion under that rendering approval. Input hashes establish byte identity, not evidence that an uploaded image was rendered from those inputs.

**How to apply:** Keep real-time previews and conceptual AI separate. Require a trusted worker receipt before asserting image-to-scene fidelity; never use generative redrawing to finish verified structure.

The user requested both supported model exports and native SketchUp/Google Drive intake on 2026-10-07. Exported models remain the recommended path; native intake requires a separately validated deterministic conversion path.

**Why:** The user explicitly asked to allow both options after selecting export-first. This expands import planning beyond the local final-render approval, but does not authorize paid services or third-party transfer of design files.

**How to apply:** Plan both input paths into the same immutable scene/version workflow. Do not advertise native import as render-ready without a functioning conversion solution, and never substitute photo-based AI reconstruction for source geometry.

On 2026-10-07, the user explicitly approved a desktop SketchUp helper for native conversion, alongside direct exported-model intake. This is not approval for a server-side SketchUp SDK, an external converter, or a render farm.

**Why:** Designers have desktop SketchUp on Mac or Windows, and the user selected the desktop-helper option after requesting both import paths.

**How to apply:** Use the designer's installed SketchUp exporter and normal app sign-in. Preserve the native original and require review of the converted geometry, camera and measurements before acceptance. Be explicit about exporter/material limitations and desktop-host verification still needed.

The user reported on 2026-10-07 that OBJ export takes at least an hour and is not practical. A native-file workflow must not depend on repeating that slow manual export.

**Why:** Accepting an original for storage did not provide the usable native rendering workflow the user expected.

**How to apply:** Clearly distinguish file acceptance from geometry decoding and rendering. Check available native SketchUp renderers and faster, instance-preserving handoffs before recommending another export. New renderer licences or native conversion infrastructure still require explicit approval.

The designer's reported setup on 2026-10-07 is SketchUp 2022 with Enscape already installed.

**Why:** This offers an existing native-scene rendering route without the impractical OBJ export or another renderer purchase.

**How to apply:** Prefer a test render using the installed compatible Enscape version before proposing new infrastructure. Do not assume the latest Enscape supports SketchUp 2022, or claim that an Enscape-to-app automation bridge is already implemented or approved.

The user reports that the current Enscape renders are not good enough in quality.

**Why:** Faster transfer into the app would not resolve the visual-quality problem if the same scene and renderer settings remain unchanged.

**How to apply:** Inspect and benchmark an actual lobby render against the supplied references before recommending an Enscape-based production integration. Separate render quality, geometric fidelity and workflow speed; do not promise that automation alone improves all three.
