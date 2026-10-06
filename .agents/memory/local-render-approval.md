---
name: Local final-render approval boundary
description: Approved local pilot and initial recipe; production orchestration and external rendering remain out of scope.
---

On 2026-10-06 the user explicitly approved the local Blender Cycles pilot and its initial recipe: Blender 4.4.3 CPU, 128 samples, 8 bounces, fixed seed, no denoising, existing lighting mapped without extra lights/HDR/DOF, 2048-pixel fixed-camera export, Standard color transform and retained exposure. Neutral OBJ Phong shininess-to-roughness approximation was disclosed.

**Why:** Final rendering was evaluation-only until explicit approval. This approval is local and limited, not authorization to alter the accepted scene or publish automatically.

**How to apply:** Keep source manifests immutable and outputs separate. Do not introduce paid farms, external asset transfer, native SKP conversion, web job orchestration or a different appearance recipe under this approval. Real-project input collection belongs to the existing fidelity-check work; do not duplicate its asset request. Synthetic validation does not certify real-project appearance.
