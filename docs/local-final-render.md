# Local final images from an accepted scene

This is an offline command-line pilot, **not a web-app job queue or publication feature**.
The user explicitly approved the pilot and initial appearance recipe on 2026-10-06.
It does not enable a paid farm, external asset transfer, native SketchUp conversion,
AI redrawing, or automatic acceptance/publication.

## What stays fixed

The tool runs the existing `client/src/lib/sceneRenderer.ts` assembly in a private
local Chromium session. It captures the resulting static triangle meshes, indexed
topology, UV channels, vertex colors, normals, material groups, full parent tree,
instance/world transforms, visibility, artwork and approved camera. Blender receives
that assembled snapshot, not a second independent GLB/OBJ import. The source manifest,
original models and accepted revision are never edited.

Three.js is pinned to **0.186.1**, the adapter to **assembled-three-cycles-v1**, and
Blender to **4.4.3**. Each run records the Blender build, browser version, executable
digests, adapter source digests and lockfile. The adapter source is copied into the
run directory; Blender executes that copy. A different dependency version fails.
No automatic downloads or renderer installation are performed.

### Coordinates and camera

Scene coordinates are metres/Y-up. The proper basis rotation is
`(x, y, z) → (x, -z, y)` (determinant +1). Each Blender world matrix is
`Rx(+90°) × ThreeWorldMatrix`. Mesh-local coordinates remain unchanged. This applies
equally to room/source unit conversion, nested products, XYZ Euler rotations,
negative scales, lighting, camera position/target/up, and measurement points.
The parent tree is retained in the saved Blender file.

Perspective vertical FOV and orthographic height are retained. Clipping is
0.01–100000 metres, matching the preview. Export dimensions use the exact preview
rounding: `round(2048 × min(1, aspect))` by `round(2048 × min(1, 1/aspect))`.
Pixel aspect compensates for integer rounding, so a fractional aspect does not change
the accepted projection. No lens shift, auto-framing, fitting or camera correction
is added. A zero/parallel up vector is rejected.

Artwork uses the preview's exact physical plane dimensions and instance
scale × unit conversion. It checks the original image ratio with the same preview
tolerance and uses the same roughness (.85) and double-sided material. It never
stretches or crops an image to fit a changed ratio.

## Approved recipe and appearance limits

`tools/offline-render/recipe.json` is checked against its exact approved SHA-256 pin.
Changing appearance requires a new explicit approval, recipe ID and pin—not editing
the accepted manifest.

- Cycles CPU, 128 samples, fixed seed 0, no denoising/adaptive sampling.
- Maximum 8 bounces; diffuse/glossy 4, transmission/transparent 8, volume 0.
  Two CPU threads, no direct/indirect sample clamping.
- The existing sun becomes a zero-angle SUN with the accepted intensity and
  `#fff5e6` color. Its direction is from accepted sun position toward the assembled
  source bounding-box center, exactly as the preview defines the light target.
- Hemisphere illumination becomes a linear world sky/ground gradient using
  `#f2f0e9` / `#67665e` and the accepted ambient strength. Camera rays use the accepted
  background color. This is a documented approximation, **not an exact equivalence
  to Three hemisphere illumination**.
- Blender Standard / look None / gamma 1; exposure stops are
  `log2(accepted lighting.exposure)`. This differs from Three ACES.
- No added lights, HDR environment, depth of field, geometry repair, asset
  substitution, structural edits, or generative finishing.

Texture values and color-space flags are taken from the **assembled preview**,
not guessed from filenames. This includes the current preview's untagged
`TextureLoader` material overrides; the adapter does not silently turn those into
sRGB. Color textures tagged sRGB are decoded; linear/untagged data stay non-color.
Images use linear sampling; renderer filtering, light transport, shadow algorithms
and color transforms differ, so this is not a pixel-identical preview reproduction
or a guarantee of photographic fidelity.

### Compatibility

| Input/material feature | Local pilot |
| --- | --- |
| Static, self-contained GLB 2.0 triangle meshes | Supported; no compression or external URI |
| OBJ with local, allowlisted MTL/PNG/JPEG/WebP resources | Supported when preview draw groups are complete |
| MeshStandard / metallic-roughness | Principled base color, roughness green, metallic blue |
| MeshPhong from OBJ | Neutral specular only; approved approximation `roughness = sqrt(2/(shininess+2))`, specular IOR level = specular / .08 |
| MeshBasic / `KHR_materials_unlit` | Emission/unlit conversion with texture/color/alpha retained |
| `KHR_materials_clearcoat` | Coat weight, roughness, supported image maps/normal scale |
| `KHR_materials_ior` | Principled IOR |
| `KHR_materials_emissive_strength` | Accepted emissive color, image, intensity |
| `KHR_texture_transform` | Captured UV matrix, channel, repeat/clamp/mirror and image orientation |
| `KHR_mesh_quantization` | Actual normalized/quantized accessor values captured by Three |
| Alpha blend/mask, opacity, alpha map | Explicit transparent shader/mask conversion |
| Front/back/double side | Explicit ray-side filtering |
| Normal/bump maps, vertex colors, flat/smooth normals | Supported static mesh inputs; authored tangents with normal maps and rotated/reflected normal-map UV transforms fail explicitly |
| AO map | Rejected: no exact indirect-only Cycles equivalent in this pilot |
| Transmission, volume, sheen, iridescence, anisotropy, specular extension, punctual lights | Rejected, including undeclared extensions |
| Animation, skinning, morphs, points/lines, instanced extension, compressed textures, custom shaders | Rejected |
| Native `.skp`, `.blend` imports, external model/texture paths, EXIF-oriented images | Rejected; no conversion/repair |

Unsupported shader state, texture slots, missing UVs, incomplete/overlapping
material groups and ambiguous/missing resources fail explicitly. A known preview
issue turns some single-material OBJ/MTL meshes into a material array with no draw
groups. This pilot refuses to invent the missing draws. Repairing that preview issue
is separate work; do not alter an accepted manifest or source export to hide it.

## Preparing a local input bundle

Use the accepted revision's **exact** `SceneManifest`, document ID and revision ID.
Download its already-authorized model/image/resources locally using the existing
access controls. Do not paste session cookies or signed storage URLs into the bundle.
This adapter does not obtain credentials or fetch remote assets. Coordinate the
representative real SketchUp export, models, textures and view reference with the
existing fidelity-check task; do not request them again.

The JSON format is:

```json
{
  "version": 1,
  "revision": {
    "id": "<accepted revision UUID>",
    "documentId": "<document UUID>",
    "status": "accepted",
    "manifest": "<the complete original SceneManifest object, not a string>"
  },
  "files": [
    {
      "id": "<source or asset file UUID>",
      "name": "Room",
      "kind": "model",
      "format": "glb",
      "root": "room.glb",
      "resources": {
        "room.glb": { "path": "models/room.glb", "sha256": "<64 lowercase hex characters>" }
      },
      "originals": []
    }
  ]
}
```

For OBJ, `root` names the `.obj` and `resources` includes its MTL and all textures with
their original package-relative names. For image files, `kind` and `format` are
`image`. Include every referenced file, material override texture and screenshot.
`originals` can contain `{path, sha256}` entries for the original ZIP/export package
or other source bytes; they are copied/hashed but never opened by the renderer.
Repeated asset instances reference one file entry. Paths are relative to the
bundle's directory; traversal, absolute paths and symlink escapes are rejected.
All bytes must match their supplied SHA-256. Status/measurement declarations are
local assertions, not independent proof of acceptance or certification of model
dimensions.

For a working complete synthetic example:

```sh
npm run render:fixture -- /tmp/local-cycles-fixture
```

The tool writes `bundle.json`, a measured room, nested/reused products, 2:1 artwork,
a repeat texture and a centimetre OBJ/MTL fixture. It uses no application account
or database. **Never label this synthetic room as a supplied real-project result.**

## Running a local final

On designer-owned hardware with Node dependencies installed, Blender **4.4.3**
and a working Chromium executable:

```sh
npm run render:local -- \
  /absolute/path/to/bundle.json \
  /absolute/path/to/offline-render-results \
  /absolute/path/to/blender \
  /absolute/path/to/chromium
```

Each attempt gets a fresh UUID directory. It contains:

- Original bundle and accepted manifest copies; recipe and copied adapter sources.
- Input/resource/original-package digests and private byte copies.
- `snapshot.json`, extracted textures and their digests.
- `assembled.blend`, `final.png` and a local renderer `receipt.json` on success.
- `record.json` with pending/complete/failed/cancelled status, original
  revision/document IDs, renderer/adapter/recipe/snapshot/output/receipt digests,
  versions and timing. The receipt also records transformed geometry bounds,
  parent tree, camera matrix/projection probes, measurement coordinates,
  render settings and hardware.
- Logs and partial files for failed/cancelled attempts, never mistaken for completed
  outputs. Re-running always creates a different directory.

The capture server binds to loopback and serves only staged resources. Browser page
requests are restricted to that server/data/blob. Blender receives no remote asset
locations, imports no uploaded scripts, and runs with `--factory-startup` and
`--disable-autoexec`. The source bundle is bounded to 512 MB staged bytes; existing
mesh/texture/instance limits remain enforced. Capture has a 120-second deadline;
rendering has a 20-minute deadline and bounded logs. Ctrl-C/SIGTERM kills the local
child renderer and marks the attempt cancelled.

This is a **local-only digest receipt**, not a signed or server-attested worker
result. It cannot be passed off as trusted web-app provenance. Nothing uploads,
publishes, modifies the accepted document head, or changes storage/viewer limits.
Protect local confidential inputs and results with OS access controls. Keep source
revisions separate when archiving/removing outputs.

## Validation and interpretation

```sh
npm run render:check
npm run render:verify -- /absolute/path/to/blender /absolute/path/to/chromium
```

The first command type-checks the adapter and runs contract/unit/validation tests.
The opt-in integration command uses only synthetic local inputs: it compares
Blender matrices, geometry counts/bounds, hierarchy, measurement distances and
screen projections against Three for perspective and fractional-aspect orthographic
cameras, nested/reused/hidden products, centimetre/Z-up OBJ, artwork, overrides and
actual embedded supported extensions. It rejects missing UV/digest mismatches and
produces a full 2048-pixel, 128-sample final using the pinned recipe.

Hardware can change floating-point output, timings and noise. Hashes bind a specific
run to its inputs; they do not prove an externally supplied image came from those
inputs. Real-model/material fidelity and designer acceptance remain with the
existing representative-project fidelity check. Automatic web jobs, trusted worker
attestation, external rendering or new appearance recipes require separate approval.
