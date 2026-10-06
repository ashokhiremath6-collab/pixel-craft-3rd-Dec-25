/** Explicit opt-in integration checks; uses synthetic data only. */
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { Matrix4, Vector3, PerspectiveCamera, OrthographicCamera } from "three";
import { execute, runLocal, captureLocalScene } from "./cli";
import { validateBundle, blenderMatrix, type SceneSnapshot } from "./contract";
import { stageInputs, sha256 } from "./inputs";

const [blender, browser, existingResult] = process.argv.slice(2);
if (!blender || !browser) throw new Error("Usage: npx tsx tools/offline-render/verify.ts /absolute/blender /absolute/chromium [completed-result-directory]");
const base = await mkdtemp(path.join(os.tmpdir(), "offline-cycles-verification-"));
const input = path.join(base, "fixture");
await execute(process.execPath, ["--import", "tsx", "tools/offline-render/fixture.ts", input], path.join(base, "fixture.log"));
const raw = JSON.parse(await readFile(path.join(input, "bundle.json"), "utf8"));

function close(a: number, b: number, context: string, tolerance = 2e-5) {
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${context}: ${a} differs from ${b}`);
}
function compare(snapshot: SceneSnapshot, receipt: any) {
  assert.equal(receipt.meshes.length, snapshot.meshes.length);
  assert.equal(receipt.hierarchy.length, snapshot.hierarchy.length);
  for (const node of snapshot.hierarchy) {
    const got = receipt.hierarchy.find((item: any) => item.path === node.path);
    assert.equal(got.parent, node.parent);
    blenderMatrix(node.matrixWorld).forEach((v, i) => close(got.matrixWorld[i], v, `hierarchy ${node.path}`));
  }
  for (const mesh of snapshot.meshes) {
    const got = receipt.meshes.find((item: any) => item.path === mesh.path);
    assert.equal(got.triangles, mesh.indices.length / 3); assert.equal(got.vertices, mesh.positions.length / 3);
    assert.equal(got.visible, mesh.visible); assert.equal(got.instanceId, mesh.instanceId);
    const expected = blenderMatrix(mesh.matrixWorld);
    expected.forEach((v, i) => close(got.matrixWorld[i], v, `mesh matrix ${mesh.path}`));
    const points = [];
    for (let i = 0; i < mesh.positions.length; i += 3) {
      points.push(new Vector3(...mesh.positions.slice(i, i + 3)).applyMatrix4(new Matrix4().fromArray(expected)));
    }
    for (let axis = 0; axis < 3; axis++) {
      close(got.bounds.min[axis], Math.min(...points.map(p => p.getComponent(axis))), "mesh min bounds");
      close(got.bounds.max[axis], Math.max(...points.map(p => p.getComponent(axis))), "mesh max bounds");
    }
  }
  blenderMatrix(snapshot.cameraMatrixWorld).forEach((v, i) => close(receipt.cameraMatrixWorld[i], v, "fixed camera basis"));
  const c = snapshot.manifest.camera;
  const camera = c.type === "perspective" ? new PerspectiveCamera(c.fov, c.aspect, .01, 100000)
    : new OrthographicCamera(-c.orthoHeight * c.aspect / 2, c.orthoHeight * c.aspect / 2, c.orthoHeight / 2, -c.orthoHeight / 2, .01, 100000);
  camera.matrixWorld.fromArray(snapshot.cameraMatrixWorld);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  for (const probe of receipt.projectionProbes) {
    const mesh = snapshot.meshes.find(m => m.path === probe.path)!;
    const source = new Vector3(...mesh.positions.slice(probe.vertex * 3, probe.vertex * 3 + 3)).applyMatrix4(new Matrix4().fromArray(mesh.matrixWorld));
    const ndc = source.clone().project(camera);
    close(probe.uv[0], (ndc.x + 1) / 2, "screen X");
    close(probe.uv[1], (ndc.y + 1) / 2, "screen Y");
    close(probe.uv[2], -source.applyMatrix4(camera.matrixWorldInverse).z, "view depth");
  }
  receipt.measurements.forEach((m: any, i: number) => close(m.distance, snapshot.manifest.measurements[i].expectedMeters, "measurement"));
  close(receipt.camera.clipStart, .01, "near clip"); close(receipt.camera.clipEnd, 100000, "far clip");
}

async function assembly(label: string, inputBundle: any) {
  const result = path.join(base, label); await mkdir(result);
  const bundle = validateBundle(inputBundle);
  const staged = await stageInputs(bundle, input, result);
  const { snapshot } = await captureLocalScene(bundle.revision.manifest, staged, browser);
  for (const t of snapshot.textures) {
    await mkdir(path.join(result, "textures"), { recursive: true });
    await writeFile(path.join(result, "textures", `${t.id}.png`), Buffer.from(t.png, "base64"));
    t.png = `textures/${t.id}.png`;
  }
  await writeFile(path.join(result, "snapshot.json"), JSON.stringify(snapshot));
  await writeFile(path.join(result, "recipe.json"), await readFile("tools/offline-render/recipe.json"));
  await execute(blender, ["--background", "--factory-startup", "--disable-autoexec", "--threads", "2", "--python-exit-code", "1",
    "--python", path.resolve("tools/offline-render/cycles.py"), "--", result, "--verify-only"], path.join(result, "assembly.log"), 120000);
  const receipt = JSON.parse(await readFile(path.join(result, "verification.json"), "utf8"));
  compare(snapshot, receipt);
  console.log(`PASS ${label}: geometry, hierarchy, units, instances, visibility, fixed-camera projection`);
  return { snapshot, receipt };
}

const perspective = await assembly("perspective", raw);
const hidden = perspective.snapshot.meshes.find(m => m.instanceId === raw.revision.manifest.assets[1].id)!;
assert.equal(hidden.visible, false);
const artwork = perspective.snapshot.meshes.find(m => m.instanceId === raw.revision.manifest.assets[2].id)!;
const artMaterial = perspective.snapshot.materials.find(m => m.id === artwork.materials[0])!;
assert.equal(artMaterial.roughness, .85); assert.equal(artMaterial.side, 2);
assert.equal(artwork.positions[0], -1); assert.equal(Math.abs(artwork.positions[1]), .5);
const material = perspective.snapshot.materials.find(m => m.id === perspective.snapshot.meshes.find(m => m.instanceId === raw.revision.manifest.assets[0].id)!.materials[0])!;
close(material.roughness, .4, "override roughness"); close(material.metalness, .2, "override metalness");
assert.equal(material.clearcoat, .6); close(material.ior, 1.4, "IOR extension"); close(material.emissiveIntensity, 2, "emissive extension");
const repeated = perspective.snapshot.textures.find(t => t.id === material.maps.map)!;
assert.equal(repeated.wrapS, 1000); assert.equal(repeated.wrapT, 1000); close(repeated.matrix[0], .5, "UV repeat");
assert.equal(repeated.colorSpace, ""); // Exact preview override behavior: no hidden sRGB repair.

const ortho = structuredClone(raw);
ortho.revision.manifest.camera.type = "orthographic";
ortho.revision.manifest.camera.aspect = .333;
await assembly("orthographic-rounding", ortho);

const zup = structuredClone(raw);
zup.revision.manifest.sourceFileId = raw.files.find((f: any) => f.format === "obj").id;
zup.revision.manifest.sourceUnits = "cm"; zup.revision.manifest.sourceUpAxis = "z";
zup.revision.manifest.assets = [];
zup.revision.manifest.measurements = [
  { label: "OBJ width", start: [0, 0, 0], end: [1, 0, 0], expectedMeters: 1 },
  { label: "OBJ converted depth", start: [0, 0, 0], end: [0, 0, -1], expectedMeters: 1 },
];
await assembly("obj-centimetres-z-up", zup);

// Truly embedded texture with transform, unlit material and quantized positions (not just declared extensions).
function extensionGLB(bytes: Buffer, image: Buffer) {
  const jl = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.subarray(20, 20 + jl).toString());
  const bin = bytes.subarray(28 + jl);
  const offset = bin.length;
  const view = gltf.bufferViews.length;
  const quant = new Int16Array(21);
  const old = gltf.bufferViews[0];
  for (let i = 0; i < 21; i++) quant[i] = Math.round(bin.readFloatLE(old.byteOffset + i * 4) * 10);
  const qoffset = offset + image.length + (4 - image.length % 4) % 4;
  const binary = Buffer.concat([bin, image, Buffer.alloc((4 - image.length % 4) % 4), Buffer.from(quant.buffer), Buffer.alloc(2)]);
  gltf.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: image.length });
  gltf.bufferViews.push({ buffer: 0, byteOffset: qoffset, byteLength: quant.byteLength });
  gltf.accessors[0] = { bufferView: view + 1, componentType: 5122, count: 7, type: "VEC3", min: [0, 0, 0], max: [60, 28, 40] };
  gltf.nodes[1].scale = [-.1, .1, .1];
  gltf.images = [{ bufferView: view, mimeType: "image/png" }]; gltf.textures = [{ source: 0 }];
  gltf.samplers = [{ wrapS: 33648, wrapT: 33071 }]; gltf.textures[0].sampler = 0;
  gltf.materials = [{
    name: "Unlit transformed quantized fixture", doubleSided: true,
    pbrMetallicRoughness: { baseColorFactor: [.3, .6, .9, .75],
      baseColorTexture: { index: 0, extensions: { KHR_texture_transform: { offset: [.1, .2], rotation: .3, scale: [2, 3] } } } },
    extensions: { KHR_materials_unlit: {} }, alphaMode: "MASK", alphaCutoff: .5,
  }];
  gltf.extensionsUsed = ["KHR_texture_transform", "KHR_mesh_quantization", "KHR_materials_unlit"];
  gltf.buffers[0].byteLength = binary.length;
  const text = Buffer.from(JSON.stringify(gltf)), json = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 32)]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + binary.length, 8);
  header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(binary.length); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, json, bh, binary]);
}
const extensions = structuredClone(raw);
const productFile = extensions.files.find((f: any) => f.name === "Nested product");
const entry = productFile.resources[productFile.root];
const extBytes = extensionGLB(await readFile(path.join(input, entry.path)), await readFile(path.join(input, raw.files.find((f: any) => f.name === "Repeat texture").resources["checker.png"].path)));
await writeFile(path.join(input, "extensions.glb"), extBytes);
entry.path = "extensions.glb"; entry.sha256 = sha256(extBytes);
extensions.revision.manifest.assets = [extensions.revision.manifest.assets[1]];
extensions.revision.manifest.assets[0].visible = true;
const extResult = await assembly("embedded-extensions", extensions);
const unlit = extResult.snapshot.materials.find(m => m.type === "basic")!;
assert.equal(unlit.alphaTest, .5);
const embedded = extResult.snapshot.textures.find(t => t.id === unlit.maps.map)!;
assert.equal(embedded.colorSpace, "srgb"); assert.equal(embedded.flipY, false);
assert.equal(embedded.wrapS, 1002); assert.equal(embedded.wrapT, 1001);
assert.ok(Math.abs(embedded.matrix[1]) > 0);
console.log("PASS supported extensions: clearcoat, IOR, emissive strength, unlit, texture transform, quantization");

const pbr = structuredClone(extensions);
const jl = extBytes.readUInt32LE(12), gltf = JSON.parse(extBytes.subarray(20, 20 + jl).toString());
gltf.textures.push({ source: 0 });
gltf.extensionsUsed = ["KHR_materials_clearcoat", "KHR_materials_ior", "KHR_materials_emissive_strength", "KHR_mesh_quantization"];
gltf.materials = [{
  name: "Mapped PBR fixture", doubleSided: true, alphaMode: "BLEND",
  pbrMetallicRoughness: { baseColorFactor: [.5, .7, .9, .8], baseColorTexture: { index: 0 },
    metallicFactor: .4, roughnessFactor: .6, metallicRoughnessTexture: { index: 0 } },
  normalTexture: { index: 1, scale: .5 }, emissiveFactor: [.1, .2, .3], emissiveTexture: { index: 0 },
  extensions: { KHR_materials_clearcoat: { clearcoatFactor: .7, clearcoatRoughnessFactor: .2,
    clearcoatTexture: { index: 1 }, clearcoatRoughnessTexture: { index: 1 }, clearcoatNormalTexture: { index: 1, scale: .25 } },
    KHR_materials_ior: { ior: 1.3 }, KHR_materials_emissive_strength: { emissiveStrength: 2.5 } },
}];
const text = Buffer.from(JSON.stringify(gltf)), json = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 32)]);
const bin = extBytes.subarray(20 + jl), header = Buffer.from(extBytes.subarray(0, 20));
header.writeUInt32LE(20 + json.length + bin.length, 8); header.writeUInt32LE(json.length, 12);
const mappedBytes = Buffer.concat([header, json, bin]);
await writeFile(path.join(input, "mapped.glb"), mappedBytes);
const mappedFile = pbr.files.find((f: any) => f.id === productFile.id);
mappedFile.resources[mappedFile.root] = { path: "mapped.glb", sha256: sha256(mappedBytes) };
const mapped = await assembly("pbr-maps-and-alpha", pbr);
const mappedMesh = mapped.snapshot.meshes.find(m => m.instanceId)!;
const mappedMat = mapped.snapshot.materials.find(m => m.id === mappedMesh.materials[0])!;
assert.equal(mappedMat.transparent, true); close(mappedMat.opacity, .8, "accepted opacity");
assert.equal(mappedMat.maps.roughnessMap, mappedMat.maps.metalnessMap);
const nodes = mapped.receipt.materials.find((m: any) => m.id === mappedMat.id);
assert.equal(nodes.nodes.filter((name: string) => name === "ShaderNodeNormalMap").length, 2);
assert.ok(nodes.images.some((image: any) => image.colorSpace === "sRGB"));
assert.ok(nodes.images.some((image: any) => image.colorSpace === "Non-Color"));
for (const name of ["Base Color", "Roughness", "Metallic", "Normal", "Coat Normal"]) {
  assert.ok(nodes.principled.find((socket: any) => socket.name === name).linked, `${name} is not silently dropped`);
}
console.log("PASS PBR color/data texture spaces, roughness/metallic channels, normal/coat maps and alpha node assembly");

// Missing UV and unsupported conversions must fail, never produce plausible replacements.
const invalid = structuredClone(raw);
invalid.revision.manifest.assets[0].fileId = invalid.revision.manifest.sourceFileId;
await assert.rejects(assembly("missing-uv-rejected", invalid), /matching UV/);
const digestFailure = structuredClone(raw);
digestFailure.files[0].resources[digestFailure.files[0].root].sha256 = "0".repeat(64);
const failureBundle = path.join(input, "bad-digest.json");
await writeFile(failureBundle, JSON.stringify(digestFailure));
await assert.rejects(runLocal(failureBundle, path.join(base, "failed-results"), blender, browser), /digest mismatch/);
console.log("PASS missing UV and digest mismatch fail explicitly and retain a separate failed record");

const completed = existingResult ?? await runLocal(path.join(input, "bundle.json"), path.join(base, "results"), blender, browser);
const record = JSON.parse(await readFile(path.join(completed, "record.json"), "utf8"));
const snapshot = JSON.parse(await readFile(path.join(completed, "snapshot.json"), "utf8"));
const receipt = JSON.parse(await readFile(path.join(completed, "receipt.json"), "utf8"));
compare(snapshot, receipt);
assert.equal(record.status, "complete"); assert.equal(record.outputDigest, sha256(await readFile(path.join(completed, "final.png"))));
assert.equal(receipt.settings.samples, 128); assert.equal(receipt.settings.maxBounces, 8);
assert.equal(receipt.settings.seed, 0); assert.equal(receipt.settings.denoising, false);
console.log(`PASS complete pinned 2048px Cycles render and output/input/recipe/adapter/receipt digests: ${completed}`);
console.log(`Synthetic verification artifacts: ${base}`);
