import { z } from "zod";
import { sceneManifestSchema, sceneVerificationErrors, referencedFileIds, type SceneManifest } from "../../shared/renderWorkspace";
import { Matrix4, Vector3 } from "three";

export const ADAPTER_VERSION = "assembled-three-cycles-v1";
export const BLENDER_VERSION = "4.4.3";
export const THREE_VERSION = "0.186.1";
export const APPROVED_RECIPE_SHA256 = "b0bb555542f20a277c4134d498aa2217fe270adead5439400c81963764b8dbb8";
export const SUPPORTED_EXTENSIONS = new Set([
  "KHR_materials_unlit", "KHR_materials_clearcoat", "KHR_materials_ior",
  "KHR_materials_emissive_strength", "KHR_texture_transform", "KHR_mesh_quantization",
]);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const resource = z.object({ path: z.string().min(1), sha256: digest }).strict();
export const bundleSchema = z.object({
  version: z.literal(1),
  revision: z.object({
    id: z.string().uuid(), documentId: z.string().uuid(), status: z.literal("accepted"),
    manifest: sceneManifestSchema,
  }).strict(),
  files: z.array(z.object({
    id: z.string().uuid(), name: z.string().min(1), kind: z.enum(["model", "image"]),
    format: z.enum(["glb", "obj", "image"]),
    root: z.string().min(1),
    resources: z.record(resource),
    // Optional original ZIP/export package bytes, retained and hashed, never executed.
    originals: z.array(resource).default([]),
  }).strict()).max(150),
}).strict();
export type LocalBundle = z.infer<typeof bundleSchema>;
export function validateBundle(input: unknown): LocalBundle {
  const bundle = bundleSchema.parse(input);
  const errors = sceneVerificationErrors(bundle.revision.manifest);
  if (errors.length) throw new Error(errors.join(" "));
  if (new Set(bundle.files.map(f => f.id)).size !== bundle.files.length) throw new Error("Duplicate file IDs.");
  const files = new Map(bundle.files.map(f => [f.id, f]));
  const scene = bundle.revision.manifest;
  for (const id of new Set(referencedFileIds(scene))) {
    if (!files.has(id)) throw new Error(`Missing referenced file ${id}`);
  }
  for (const file of bundle.files) {
    if (!file.resources[file.root]) throw new Error(`Missing root resource for ${file.id}`);
    if ((file.kind === "image") !== (file.format === "image")) throw new Error("File kind/format mismatch.");
  }
  const source = files.get(scene.sourceFileId)!;
  if (source.kind !== "model") throw new Error("Source must be a model.");
  if (source.format === "glb" && (scene.sourceUnits !== "m" || scene.sourceUpAxis !== "y")) throw new Error("GLB source must use metres/Y-up.");
  for (const asset of scene.assets) {
    const file = files.get(asset.fileId)!;
    if ((asset.kind === "model") !== (file.kind === "model")) throw new Error("Asset kind/format mismatch.");
    if (file.format === "glb" && asset.units !== "m") throw new Error("GLB instances must use metres.");
    if (asset.material?.textureFileId && files.get(asset.material.textureFileId)!.format !== "image") throw new Error("Override texture must be an image.");
  }
  if (scene.screenshotFileId && files.get(scene.screenshotFileId)!.format !== "image") throw new Error("View reference must be an image.");
  // A parallel up vector makes lookAt invent a new camera orientation.
  const direction = new Vector3(...scene.camera.target).sub(new Vector3(...scene.camera.position)).normalize();
  if (direction.cross(new Vector3(...scene.camera.up).normalize()).length() < 1e-8) throw new Error("Camera up is parallel to view direction.");
  // Zod trims labels and strips unknown keys. Never use that sanitized copy as the accepted input.
  bundle.revision.manifest = structuredClone((input as LocalBundle).revision.manifest);
  return bundle;
}

// Proper rotation (determinant +1), not an axis swap/reflection: (x,y,z) -> (x,-z,y).
export const BASIS = new Matrix4().makeRotationX(Math.PI / 2);
export function blenderPoint(point: number[]) {
  return new Vector3(point[0], point[1], point[2]).applyMatrix4(BASIS).toArray();
}
export function blenderMatrix(matrix: number[]) {
  // Local mesh coordinates are retained verbatim. Only its world basis changes.
  return BASIS.clone().multiply(new Matrix4().fromArray(matrix)).toArray();
}
export function outputSize(camera: SceneManifest["camera"], edge = 2048) {
  return {
    width: Math.round(edge * Math.min(1, camera.aspect)),
    height: Math.round(edge * Math.min(1, 1 / camera.aspect)),
  };
}
export function validateGLBCompatibility(bytes: Buffer) {
  if (bytes.length < 20 || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2 ||
      bytes.readUInt32LE(8) !== bytes.length || bytes.readUInt32LE(16) !== 0x4e4f534a ||
      bytes.readUInt32LE(12) > bytes.length - 20) throw new Error("Invalid GLB 2.0.");
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  const declared = new Set<string>([...(gltf.extensionsUsed || []), ...(gltf.extensionsRequired || [])]);
  // Also inspect undeclared extensions. Importers may apply them even without extensionsUsed.
  const inspect = (value: any) => {
    if (!value || typeof value !== "object") return;
    if (value.extensions) Object.keys(value.extensions).forEach(ext => declared.add(ext));
    Object.values(value).forEach(inspect);
  };
  inspect(gltf);
  for (const ext of declared) if (!SUPPORTED_EXTENSIONS.has(ext)) throw new Error(`Unsupported Cycles conversion: ${ext}`);
  if (gltf.animations?.length || gltf.skins?.length) throw new Error("Animated/skinned models are unsupported.");
  for (const mesh of gltf.meshes || []) for (const p of mesh.primitives || []) {
    if ((p.mode ?? 4) !== 4 || p.targets?.length) throw new Error("Only static triangle primitives are supported.");
  }
  if ([...(gltf.buffers || []), ...(gltf.images || [])].some(r => r.uri)) throw new Error("GLB must be self-contained.");
  return [...declared].sort();
}

export type TextureSnapshot = {
  id: string; png: string; width: number; height: number; colorSpace: string;
  matrix: number[]; flipY: boolean; wrapS: number; wrapT: number; channel: number;
};
export type MaterialSnapshot = {
  id: string; type: "standard" | "phong" | "basic"; name: string;
  color: number[]; emissive: number[]; emissiveIntensity: number;
  roughness: number; metalness: number; shininess: number; specular: number;
  opacity: number; alphaTest: number; side: number; transparent: boolean;
  normalScale: number[]; bumpScale: number; aoIntensity: number;
  ior: number; clearcoat: number; clearcoatRoughness: number; clearcoatNormalScale: number[];
  vertexColors: boolean; flatShading: boolean;
  maps: Record<string, string>;
};
export type MeshSnapshot = {
  name: string; path: string; instanceId: string | null; visible: boolean;
  matrixWorld: number[]; positions: number[]; normals: number[]; indices: number[];
  uvs: Record<string, number[]>; colors: number[] | null; colorSize: number;
  groups: { start: number; count: number; materialIndex: number }[];
  materials: string[];
};
export type SceneSnapshot = {
  version: 1; adapter: string; threeRevision: string; manifest: SceneManifest;
  meshes: MeshSnapshot[]; materials: MaterialSnapshot[]; textures: TextureSnapshot[];
  cameraMatrixWorld: number[]; sunTarget: number[]; sourceBounds: { min: number[]; max: number[] };
  hierarchy: { path: string; parent: string | null; matrix: number[]; matrixWorld: number[]; visible: boolean; type: string }[];
};
