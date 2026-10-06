/**
 * Synthetic local pilot fixture; never contacts application data or asks for designer assets.
 * npx tsx tools/offline-render/fixture.ts /tmp/local-cycles-fixture
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { measuredRoomGLB, measuredScene, renderIds } from "../../test/fixtures/renderFixtures";
import { sha256 } from "./inputs";
const directory = path.resolve(process.argv[2] ?? "/tmp/local-cycles-fixture");
await mkdir(directory, { recursive: true, mode: 0o700 });
const productId = "44444444-4444-4444-8444-444444444444";
const objId = "55555555-5555-4555-8555-555555555555";
const overrideId = "66666666-6666-4666-8666-666666666666";
const manifest = measuredScene();
manifest.assets = [
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", fileId: productId, name: "Nested product override", kind: "model", units: "m",
    position: [1, .2, 1], rotation: [15, 30, -10], scale: .12, visible: true,
    material: { color: "#5b97bb", roughness: .4, metalness: .2, textureFileId: overrideId, repeatMeters: 2 } },
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", fileId: productId, name: "Reused hidden product", kind: "model", units: "m",
    position: [2, .2, 1], rotation: [-10, 80, 25], scale: .08, visible: false },
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3", fileId: renderIds.image, name: "Original 2:1 artwork", kind: "artwork", units: "m",
    position: [3, 1.5, .015], rotation: [0, 0, 0], scale: 1, visible: true, widthMeters: 2, heightMeters: 1 },
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4", fileId: objId, name: "Centimetre OBJ with MTL", kind: "model", units: "cm",
    position: [4, 0, 1], rotation: [0, 30, 0], scale: 1, visible: true },
];
const room = measuredRoomGLB();
// Add real UVs to the deterministic room primitive reused as a product.
function withUVs(bytes: Buffer) {
  const jsonLength = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString());
  const binary = bytes.subarray(28 + jsonLength);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0, 0]);
  const bin = Buffer.concat([binary, Buffer.from(uv.buffer)]);
  const view = gltf.bufferViews.length, accessor = gltf.accessors.length;
  gltf.bufferViews.push({ buffer: 0, byteOffset: binary.length, byteLength: uv.byteLength });
  gltf.accessors.push({ bufferView: view, componentType: 5126, count: 7, type: "VEC2" });
  gltf.meshes[0].primitives[0].attributes.TEXCOORD_0 = accessor;
  gltf.buffers[0].byteLength = bin.length;
  const text = Buffer.from(JSON.stringify(gltf));
  const json = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 32)]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + bin.length, 8);
  header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, json, bh, bin]);
}
const product = withUVs(measuredRoomGLB({
  scene: 0, scenes: [{ nodes: [0] }],
  nodes: [{ name: "Parent", translation: [1, 2, 3], rotation: [0, Math.sin(.2), 0, Math.cos(.2)], children: [1] },
    { name: "Negative-scale child", mesh: 0, scale: [-1, 1, 1] }],
  extensionsUsed: ["KHR_materials_clearcoat", "KHR_materials_ior", "KHR_materials_emissive_strength"],
  materials: [{
    name: "Coated product", doubleSided: true,
    pbrMetallicRoughness: { baseColorFactor: [.7, .5, .2, 1], metallicFactor: .3, roughnessFactor: .4 },
    extensions: { KHR_materials_clearcoat: { clearcoatFactor: .6, clearcoatRoughnessFactor: .2 },
      KHR_materials_ior: { ior: 1.4 }, KHR_materials_emissive_strength: { emissiveStrength: 2 } },
  }],
}));
const art = await sharp({ create: { width: 64, height: 32, channels: 4, background: { r: 220, g: 30, b: 10, alpha: 1 } } }).png().toBuffer();
const checker = await sharp(Buffer.from(`<svg width="32" height="32"><rect width="32" height="32" fill="#fff"/><rect x="0" y="0" width="16" height="16" fill="#000"/><rect x="16" y="16" width="16" height="16" fill="#000"/></svg>`)).png().toBuffer();
const obj = Buffer.from("mtllib chair.mtl\nv 0 0 0\nv 100 0 0\nv 0 100 0\nv 100 100 0\nvt 0 0\nvt 1 0\nvt 0 1\nvt 1 1\nusemtl fabric\nf 1/1 2/2 3/3\nusemtl trim\nf 2/2 4/4 3/3\n");
const mtl = Buffer.from("newmtl fabric\nKd 0.8 0.3 0.1\nKs 0.04 0.04 0.04\nNs 30\nmap_Kd fabric.png\nnewmtl trim\nKd 0.1 0.1 0.1\nKs 0.04 0.04 0.04\nNs 80\n");
const files: any[] = [];
async function add(id: string, name: string, format: string, resources: Record<string, Buffer>, root: string) {
  const descriptors: Record<string, unknown> = {};
  for (const [resourceName, bytes] of Object.entries(resources)) {
    const relative = `${id}/${resourceName}`;
    await mkdir(path.dirname(path.join(directory, relative)), { recursive: true });
    await writeFile(path.join(directory, relative), bytes);
    descriptors[resourceName] = { path: relative, sha256: sha256(bytes) };
  }
  files.push({ id, name, kind: format === "image" ? "image" : "model", format, root, resources: descriptors, originals: [] });
}
await add(renderIds.source, "Measured room", "glb", { "room.glb": room }, "room.glb");
await add(productId, "Nested product", "glb", { "product.glb": product }, "product.glb");
await add(renderIds.image, "Artwork", "image", { "art.png": art }, "art.png");
await add(overrideId, "Repeat texture", "image", { "checker.png": checker }, "checker.png");
await add(objId, "OBJ / MTL", "obj", { "chair.obj": obj, "chair.mtl": mtl, "fabric.png": checker }, "chair.obj");
const bundle = { version: 1,
  revision: { id: "77777777-7777-4777-8777-777777777777", documentId: renderIds.document, status: "accepted", manifest }, files };
await writeFile(path.join(directory, "bundle.json"), JSON.stringify(bundle, null, 2));
console.log(`Synthetic accepted local fixture: ${path.join(directory, "bundle.json")}`);
