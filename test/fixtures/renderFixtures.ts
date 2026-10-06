import type { SceneManifest } from "../../shared/renderWorkspace";
export const renderIds = {
  document: "11111111-1111-4111-8111-111111111111",
  source: "22222222-2222-4222-8222-222222222222",
  image: "33333333-3333-4333-8333-333333333333",
};
export function measuredScene(): SceneManifest {
  return {
    version: 1, mode: "scene", sourceFileId: renderIds.source, sourceUnits: "m", sourceUpAxis: "y",
    measurements: [
      { label: "Room width", start: [0, 0, 0], end: [6, 0, 0], expectedMeters: 6 },
      { label: "Ceiling height", start: [0, 0, 0], end: [0, 2.8, 0], expectedMeters: 2.8 },
    ], unitsConfirmed: true,
    camera: { type: "perspective", position: [8, 5, 8], target: [3, 1, 2], up: [0, 1, 0], fov: 50, orthoHeight: 6, aspect: 16 / 9 },
    lighting: { exposure: 1, ambient: .8, sunIntensity: 2, sunPosition: [4, 8, 3], background: "#e8e8e8" },
    assets: [],
  };
}
// A 6m × 4m room with 2.8m walls, metres/Y-up, and a named camera.
// Minimal deterministic fixture: no conversion software or remote resources.
export function measuredRoomGLB(overrides: Record<string, unknown> = {}) {
  const positions = new Float32Array([
    0,0,0, 6,0,0, 6,0,4, 0,0,4,
    0,2.8,0, 6,2.8,0, 0,2.8,4,
  ]);
  const indices = new Uint16Array([0,2,1,0,3,2, 0,1,5,0,5,4, 0,4,6,0,6,3]);
  const geometry = Buffer.concat([Buffer.from(positions.buffer), Buffer.from(indices.buffer)]);
  const model = {
    asset: { version: "2.0", generator: "Measured-room regression fixture" },
    scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [{ mesh: 0, name: "Locked room 6 x 4 x 2.8 metres" }, { camera: 0, name: "Reference camera", translation: [3, 1.6, 6] }],
    cameras: [{ type: "perspective", perspective: { yfov: Math.PI / 3, znear: .01, zfar: 100, aspectRatio: 16 / 9 } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ name: "Original warm plaster", doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [.8, .76, .68, 1], roughnessFactor: .9, metallicFactor: 0 } }],
    buffers: [{ byteLength: geometry.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength }, { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 7, type: "VEC3", min: [0, 0, 0], max: [6, 2.8, 4] },
      { bufferView: 1, componentType: 5123, count: indices.length, type: "SCALAR" }],
    ...overrides,
  };
  const text = Buffer.from(JSON.stringify(model));
  const padded = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 0x20)]);
  const binary = Buffer.concat([geometry, Buffer.alloc((4 - geometry.length % 4) % 4)]);
  const header = Buffer.alloc(20); header.writeUInt32LE(0x46546c67); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + padded.length + 8 + binary.length, 8); header.writeUInt32LE(padded.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  const binHeader = Buffer.alloc(8); binHeader.writeUInt32LE(binary.length); binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, padded, binHeader, binary]);
}
export function storedZip(entries: { name: string; data: Buffer; declaredSize?: number }[]) {
  const locals: Buffer[] = [], central: Buffer[] = []; let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name), size = entry.declaredSize ?? entry.data.length;
    let crc = 0xffffffff;
    for (const byte of entry.data) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(entry.data.length, 18); local.writeUInt32LE(size, 22); local.writeUInt16LE(name.length, 26);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6);
    directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(entry.data.length, 20); directory.writeUInt32LE(size, 24);
    directory.writeUInt16LE(name.length, 28); directory.writeUInt32LE(offset, 42);
    central.push(directory, name); locals.push(local, name, entry.data);
    offset += local.length + name.length + entry.data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
