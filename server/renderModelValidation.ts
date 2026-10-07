import path from "node:path";
import yauzl from "yauzl";
import sharp from "sharp";
import { RENDER_LIMITS, sketchupImportSchema, type SketchupImport } from "@shared/renderWorkspace";

export type PackageResource = { name: string; buffer: Buffer; mime: string };
export type ValidatedRenderUpload = {
  format: "glb" | "obj" | "image" | "skp"; root: string; resources: PackageResource[];
  triangles: number; texturePixels: number; imageAspect?: number;
  sketchup?: SketchupImport;
};
export function safeResourceName(name: string): string {
  const value = name.replace(/\\/g, "/");
  if (!value || value.startsWith("/") || /[:\x00-\x1f?#%]/.test(value) ||
      value.split("/").some(part => part === ".." || part === "." || !part)) {
    throw new Error("Package contains an unsafe resource path.");
  }
  return value;
}
function resolveReference(from: string, target: string, resources: Map<string, Buffer>) {
  if (/^(?:[a-z]+:|\/|\\)/i.test(target)) throw new Error("External model resources are not permitted.");
  const normalized = path.posix.normalize(path.posix.join(path.posix.dirname(from), target.replace(/\\/g, "/")));
  safeResourceName(normalized);
  if (!resources.has(normalized)) throw new Error(`Missing packaged resource: ${normalized}`);
  return normalized;
}
async function imageStats(buffer: Buffer) {
  const data = await sharp(buffer, { limitInputPixels: RENDER_LIMITS.texturePixels }).metadata();
  if (!["png", "jpeg", "webp"].includes(data.format || "") || !data.width || !data.height || (data.pages || 1) > 1) {
    throw new Error("Use a single PNG, JPEG or WebP image.");
  }
  const portraitExif = [5, 6, 7, 8].includes(data.orientation || 0);
  return { pixels: data.width * data.height, aspect: portraitExif ? data.height / data.width : data.width / data.height,
    mime: data.format === "jpeg" ? "image/jpeg" : `image/${data.format}` };
}
async function unzip(buffer: Buffer): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true }, (error, zip) => {
      if (error || !zip) return reject(new Error("Invalid OBJ package ZIP."));
      const resources = new Map<string, Buffer>();
      let bytes = 0, count = 0, stopped = false;
      const fail = (cause: unknown) => { if (!stopped) { stopped = true; zip.close(); reject(cause); } };
      zip.on("error", fail);
      zip.on("end", () => { if (!stopped) resolve(resources); });
      zip.on("entry", entry => {
        try {
          if (++count > RENDER_LIMITS.packageEntries) throw new Error("Package exceeds 150 entries.");
          if ((entry.generalPurposeBitFlag & 1) || ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000) {
            throw new Error("Encrypted entries and symbolic links are not allowed.");
          }
          if (entry.fileName.endsWith("/")) { safeResourceName(entry.fileName.slice(0, -1)); zip.readEntry(); return; }
          const name = safeResourceName(entry.fileName);
          if (!/\.(obj|glb|mtl|png|jpe?g|webp)$/i.test(name) && name !== "pixelcraft.json") throw new Error(`Unsupported packaged resource: ${name}`);
          if (resources.has(name)) throw new Error("Duplicate resource names are not permitted.");
          bytes += entry.uncompressedSize;
          if (bytes > RENDER_LIMITS.expandedBytes || entry.uncompressedSize > RENDER_LIMITS.uploadBytes ||
              entry.uncompressedSize / Math.max(1, entry.compressedSize) > 200) throw new Error("Package expansion exceeds safe limits.");
          zip.openReadStream(entry, (error, stream) => {
            if (error || !stream) return fail(error || new Error("Cannot read ZIP entry."));
            const chunks: Buffer[] = []; let actual = 0;
            stream.on("data", chunk => {
              actual += chunk.length;
              if (actual > entry.uncompressedSize || actual > RENDER_LIMITS.uploadBytes) {
                stream.destroy(); fail(new Error("Package resource is larger than declared."));
              } else chunks.push(chunk);
            });
            stream.on("error", fail);
            stream.on("end", () => {
              if (!stopped) { resources.set(name, Buffer.concat(chunks)); zip.readEntry(); }
            });
          });
        } catch (cause) { fail(cause); }
      });
      zip.readEntry();
    });
  });
}
export async function validateRenderUpload(buffer: Buffer, filename: string, kind: string): Promise<ValidatedRenderUpload> {
  const maximum = kind === "native" ? RENDER_LIMITS.nativeUploadBytes : RENDER_LIMITS.uploadBytes;
  if (!buffer.length || buffer.length > maximum) throw new Error(kind === "native" ? "Maximum native SketchUp size is 100 MB." : "Maximum upload size is 50 MB.");
  if (kind === "native") {
    if (!/\.skp$/i.test(filename) || !buffer.subarray(0, 128).toString("utf16le").includes("SketchUp Model")) {
      throw new Error("Choose an original SketchUp .skp file. It will be stored unchanged and must be converted using the desktop helper.");
    }
    return { format: "skp", root: "original.skp", resources: [{ name: "original.skp", buffer, mime: "application/octet-stream" }],
      triangles: 0, texturePixels: 0 };
  }
  if (/\.skp$/i.test(filename)) throw new Error("Use native SketchUp import, then send a converted model using the desktop helper. A .skp cannot be rendered directly.");
  if (kind !== "model") {
    const stats = await imageStats(buffer);
    return { format: "image", root: "image", resources: [{ name: "image", buffer, mime: stats.mime }],
      triangles: 0, texturePixels: stats.pixels, imageAspect: stats.aspect };
  }
  if (/\.glb$/i.test(filename)) {
    if (buffer.length < 20 || buffer.readUInt32LE(0) !== 0x46546c67 || buffer.readUInt32LE(4) !== 2 ||
        buffer.readUInt32LE(8) !== buffer.length || buffer.readUInt32LE(16) !== 0x4e4f534a) throw new Error("Invalid GLB 2.0 file.");
    const length = buffer.readUInt32LE(12);
    if (length > buffer.length - 20) throw new Error("Truncated GLB.");
    const model = JSON.parse(buffer.subarray(20, 20 + length).toString("utf8"));
    if (model.asset?.version !== "2.0") throw new Error("Only glTF 2.0 is supported.");
    if ((model.nodes || []).length > 10000 || (model.meshes || []).length > 2000) throw new Error("Model hierarchy exceeds 10,000 nodes or 2,000 meshes. Simplify the export.");
    const parents = new Set<number>();
    const visited = new Set<number>(), active = new Set<number>();
    const visit = (index: number) => {
      if (!Number.isInteger(index) || !model.nodes?.[index]) throw new Error("Invalid model node reference.");
      if (active.has(index)) throw new Error("Model hierarchy contains a cycle.");
      if (visited.has(index)) return;
      active.add(index);
      const node = model.nodes[index];
      for (const values of [node.translation, node.rotation, node.scale, node.matrix].filter(Boolean)) {
        if (!Array.isArray(values) || values.some(value => typeof value !== "number" || !Number.isFinite(value))) throw new Error("Invalid node transform.");
      }
      for (const child of node.children || []) {
        if (parents.has(child)) throw new Error("Model node has multiple parents.");
        parents.add(child); visit(child);
      }
      active.delete(index); visited.add(index);
    };
    (model.nodes || []).forEach((_node: unknown, index: number) => visit(index));
    if ((model.buffers || []).some((item: any) => item.uri) || (model.images || []).some((item: any) => item.uri)) {
      throw new Error("GLB must be self-contained with embedded buffers and textures.");
    }
    if ((model.extensionsUsed || model.extensionsRequired || []).some((ext: string) => !["KHR_materials_unlit", "KHR_materials_clearcoat",
      "KHR_materials_transmission", "KHR_materials_ior", "KHR_materials_specular", "KHR_materials_emissive_strength",
      "KHR_materials_sheen", "KHR_materials_volume", "KHR_materials_iridescence", "KHR_materials_anisotropy",
      "KHR_texture_transform", "KHR_mesh_quantization", "KHR_lights_punctual"].includes(ext))) {
      throw new Error("Export an uncompressed GLB with standard embedded PNG/JPEG textures; required compression/extensions are unsupported.");
    }
    let triangles = 0, texturePixels = 0;
    const meshCounts = (model.meshes || []).map((mesh: any) => mesh.primitives.reduce((sum: number, primitive: any) => {
      const accessor = model.accessors?.[primitive.indices ?? primitive.attributes?.POSITION];
      if (!accessor || !Number.isSafeInteger(accessor.count) || accessor.count < 0) throw new Error("Invalid mesh accessor.");
      const mode = primitive.mode ?? 4;
      if (![4, 5, 6].includes(mode)) throw new Error("Only triangle geometry is supported.");
      return sum + (mode === 4 ? Math.ceil(accessor.count / 3) : Math.max(0, accessor.count - 2));
    }, 0));
    // Count all nodes, including repeated mesh references: no hidden budget bypass.
    for (const node of model.nodes || []) if (node.mesh !== undefined) triangles += meshCounts[node.mesh] || 0;
    if (!triangles) throw new Error("Model contains no triangle geometry.");
    const binOffset = 20 + length;
    const binLength = binOffset + 8 <= buffer.length ? buffer.readUInt32LE(binOffset) : 0;
    if (binOffset + 8 + binLength > buffer.length) throw new Error("Invalid GLB binary chunk.");
    for (const image of model.images || []) {
      const view = model.bufferViews?.[image.bufferView];
      if (!view || view.buffer !== 0 || !Number.isSafeInteger(view.byteLength) ||
          (view.byteOffset || 0) < 0 || (view.byteOffset || 0) + view.byteLength > binLength) throw new Error("Invalid embedded texture.");
      const begin = binOffset + 8 + (view.byteOffset || 0);
      const stats = await imageStats(buffer.subarray(begin, begin + view.byteLength));
      texturePixels += stats.pixels;
    }
    enforceBudget(triangles, texturePixels);
    return { format: "glb", root: "model.glb", resources: [{ name: "model.glb", buffer, mime: "model/gltf-binary" }],
      triangles, texturePixels };
  }
  if (!/\.(zip|obj)$/i.test(filename)) throw new Error("Upload a .glb or .zip containing one OBJ, its MTL and textures.");
  const entries = /\.obj$/i.test(filename) ? new Map([[safeResourceName(filename), buffer]]) : await unzip(buffer);
  let sketchup: SketchupImport | undefined;
  const metadata = entries.get("pixelcraft.json");
  if (metadata) {
    if (metadata.length > 128 * 1024) throw new Error("SketchUp camera metadata is too large.");
    sketchup = sketchupImportSchema.parse(JSON.parse(metadata.toString("utf8")));
  }
  const glbs = Array.from(entries.keys()).filter(name => /\.glb$/i.test(name));
  const objs = Array.from(entries.keys()).filter(name => /\.obj$/i.test(name));
  if (glbs.length) {
    if (glbs.length !== 1 || objs.length || Array.from(entries.keys()).some(name => name !== glbs[0] && name !== "pixelcraft.json")) {
      throw new Error("A GLB package must contain one self-contained GLB and optional pixelcraft.json only.");
    }
    if (sketchup && sketchup.sourceUpAxis !== "y") throw new Error("GLB helper metadata must use Y-up.");
    const glb = await validateRenderUpload(entries.get(glbs[0])!, glbs[0], "model");
    return { ...glb, sketchup, resources: [...glb.resources, ...(metadata ? [{ name: "pixelcraft.json", buffer: metadata, mime: "application/json" }] : []),
      { name: "_original.zip", buffer, mime: "application/zip" }] };
  }
  if (objs.length !== 1) throw new Error("Package must contain exactly one OBJ model.");
  if (sketchup && sketchup.sourceUpAxis !== "z") throw new Error("SketchUp OBJ helper metadata must use Z-up.");
  const root = objs[0]; let triangles = 0, texturePixels = 0;
  let vertices = 0;
  for (const line of entries.get(root)!.toString("utf8").split(/\r?\n/)) {
    if (/^\s*f\s/.test(line)) {
      const refs = line.trim().split(/\s+/).slice(1);
      if (refs.length < 3 || refs.some(ref => {
        const vertex = Number(ref.split("/")[0]);
        return !Number.isInteger(vertex) || vertex === 0 || vertex > vertices || vertex < -vertices;
      })) throw new Error("Invalid OBJ face references. Export faces after vertices.");
      triangles += refs.length - 2;
    }
    if (/^\s*mtllib\s/.test(line)) resolveReference(root, line.trim().slice(7).trim(), entries);
    if (/^\s*v\s/.test(line)) {
      const coordinates = line.trim().split(/\s+/).slice(1, 4);
      if (coordinates.length !== 3 || coordinates.some(value => !Number.isFinite(Number(value)))) throw new Error("Invalid OBJ coordinates.");
      vertices++;
    }
  }
  if (!triangles) throw new Error("Model contains no faces.");
  const resources: PackageResource[] = [];
  for (const [name, data] of Array.from(entries)) {
    if (/\.mtl$/i.test(name)) {
      for (const line of data.toString("utf8").split(/\r?\n/)) {
        if (/^\s*(map_\w+|bump|norm|disp|decal|refl)\s/i.test(line)) {
          const tokens = line.trim().split(/\s+/);
          resolveReference(name, tokens[tokens.length - 1].replace(/^["']|["']$/g, ""), entries);
        }
      }
    }
    let mime = name === "pixelcraft.json" ? "application/json" : "text/plain";
    if (/\.(png|jpe?g|webp)$/i.test(name)) {
      const stats = await imageStats(data); texturePixels += stats.pixels; mime = stats.mime;
    }
    resources.push({ name, buffer: data, mime });
  }
  enforceBudget(triangles, texturePixels);
  if (/\.zip$/i.test(filename)) resources.push({ name: "_original.zip", buffer, mime: "application/zip" });
  return { format: "obj", root, resources, triangles, texturePixels, sketchup };
}
function enforceBudget(triangles: number, pixels: number) {
  if (triangles > RENDER_LIMITS.triangles || pixels > RENDER_LIMITS.texturePixels) {
    throw new Error("Scene budget exceeded: maximum 2 million triangles and 64 million texture pixels.");
  }
}
