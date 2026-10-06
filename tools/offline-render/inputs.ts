import { createHash } from "node:crypto";
import { readFile, realpath, stat, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { LocalBundle } from "./contract";
import { validateGLBCompatibility } from "./contract";
import { RENDER_LIMITS, type RenderFile } from "../../shared/renderWorkspace";
import { safeResourceName, validateRenderUpload } from "../../server/renderModelValidation";

export const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
export type InputDigest = { fileId: string; role: "resource" | "original"; name: string; path: string; sha256: string; bytes: number };
export async function readLocalInput(base: string, relative: string, expected: string) {
  safeResourceName(relative);
  const root = await realpath(base);
  const file = await realpath(path.join(root, relative));
  if (!file.startsWith(root + path.sep)) throw new Error("Input escapes the bundle directory.");
  const info = await stat(file);
  if (!info.isFile() || info.size > RENDER_LIMITS.expandedBytes) throw new Error("Input is not a bounded regular file.");
  const bytes = await readFile(file);
  if (sha256(bytes) !== expected) throw new Error(`Input digest mismatch: ${relative}`);
  return bytes;
}
export async function stageInputs(bundle: LocalBundle, base: string, result: string) {
  const routes = new Map<string, { bytes: Buffer; mime: string }>();
  const descriptors: RenderFile[] = [], digests: InputDigest[] = [];
  const extensions: Record<string, string[]> = {};
  let totalBytes = 0;
  for (const file of bundle.files) {
    const resources: Record<string, string> = {};
    const bytesByName = new Map<string, Buffer>();
    let texturePixels = 0, imageAspect: number | undefined, triangles = 0;
    for (const [name, resource] of Object.entries(file.resources)) {
      safeResourceName(name);
      const bytes = await readLocalInput(base, resource.path, resource.sha256);
      totalBytes += bytes.length;
      if (totalBytes > 512 * 1024 * 1024) throw new Error("Local bundle exceeds the 512 MB staging limit.");
      bytesByName.set(name, bytes);
      const route = `/inputs/${file.id}/${name.split("/").map(encodeURIComponent).join("/")}`;
      const target = `inputs/${file.id}/${name}`;
      await mkdir(path.dirname(path.join(result, target)), { recursive: true });
      await writeFile(path.join(result, target), bytes, { flag: "wx", mode: 0o600 });
      let mime = name.endsWith(".mtl") || name.endsWith(".obj") ? "text/plain" : "application/octet-stream";
      if (file.format === "image" || /\.(png|jpe?g|webp)$/i.test(name)) {
        const meta = await sharp(bytes, { limitInputPixels: RENDER_LIMITS.texturePixels }).metadata();
        if (!meta.width || !meta.height || !["png", "jpeg", "webp"].includes(meta.format || "") || (meta.pages ?? 1) !== 1) throw new Error("Unsupported image resource.");
        if (meta.orientation && meta.orientation !== 1) throw new Error("EXIF-oriented images need a normalized accepted source; no offline rotation is permitted.");
        mime = meta.format === "jpeg" ? "image/jpeg" : `image/${meta.format}`;
        texturePixels += meta.width * meta.height;
        if (name === file.root) imageAspect = meta.width / meta.height;
      }
      routes.set(route, { bytes, mime }); resources[name] = route;
      digests.push({ fileId: file.id, role: "resource", name, path: target, sha256: resource.sha256, bytes: bytes.length });
    }
    for (const [i, original] of file.originals.entries()) {
      const bytes = await readLocalInput(base, original.path, original.sha256);
      totalBytes += bytes.length;
      if (totalBytes > 512 * 1024 * 1024) throw new Error("Local bundle exceeds the 512 MB staging limit.");
      const target = `originals/${file.id}/${i}.bin`;
      await mkdir(path.dirname(path.join(result, target)), { recursive: true });
      await writeFile(path.join(result, target), bytes, { flag: "wx", mode: 0o600 });
      digests.push({ fileId: file.id, role: "original", name: original.path, path: target, sha256: original.sha256, bytes: bytes.length });
    }
    const root = bytesByName.get(file.root)!;
    if (file.format === "glb") {
      if (bytesByName.size !== 1) throw new Error("GLB must have one self-contained root resource.");
      extensions[file.id] = validateGLBCompatibility(root);
      const validated = await validateRenderUpload(root, "model.glb", "model");
      triangles = validated.triangles; texturePixels = validated.texturePixels;
    } else if (file.format === "obj") {
      if (!file.root.toLowerCase().endsWith(".obj")) throw new Error("OBJ root requires .obj extension.");
      const libraries = [...bytesByName.keys()].filter(name => /\.mtl$/i.test(name));
      if (libraries.length > 1) throw new Error("Preview only loads one MTL library; multiple libraries are unsupported.");
      for (const [name, bytes] of bytesByName) {
        if (!/\.(obj|mtl|png|jpe?g|webp)$/i.test(name)) throw new Error("Unsupported OBJ resource.");
        if (/\.mtl$/i.test(name)) {
          // MTLLoader silently ignores unknown directives. Reject them rather than dropping material data.
          const supported = new Set(["newmtl", "ka", "kd", "ks", "ke", "ns", "d", "tr", "illum", "ni",
            "map_kd", "map_ks", "map_ke", "map_d", "map_bump", "bump", "norm"]);
          for (const line of bytes.toString().split(/\r?\n/)) {
            const key = line.trim().split(/\s+/)[0].toLowerCase();
            if (key && !key.startsWith("#") && !supported.has(key)) throw new Error(`Unsupported MTL directive: ${key}`);
            if (/^(map_|bump|norm)/.test(key) && /(?:https?:|file:|\/\/)/i.test(line)) throw new Error("External MTL texture is forbidden.");
            // Three only handles -bm, -s, -o; ambiguous flags must not be silently read as file names.
            if (/^(map_|bump|norm)/.test(key)) {
              for (const flag of line.match(/(?:^|\s)-[a-z]+/gi) ?? []) {
                if (!["-bm", "-s", "-o"].includes(flag.trim().toLowerCase())) throw new Error(`Unsupported MTL texture option: ${flag}`);
              }
            }
          }
        }
      }
    }
    descriptors.push({
      id: file.id, name: file.name, kind: file.kind, format: file.format,
      url: resources[file.root], resources, byteSize: root.length, triangles, texturePixels, imageAspect,
    });
  }
  const byId = new Map(descriptors.map(f => [f.id, f]));
  const scene = bundle.revision.manifest;
  for (const asset of scene.assets) if (asset.kind === "artwork") {
    const aspect = byId.get(asset.fileId)!.imageAspect!;
    if (Math.abs(aspect - asset.widthMeters! / asset.heightMeters!) > Math.max(.001, aspect * .005)) throw new Error("Artwork image ratio differs from accepted dimensions.");
  }
  return { routes, descriptors, digests, extensions };
}
