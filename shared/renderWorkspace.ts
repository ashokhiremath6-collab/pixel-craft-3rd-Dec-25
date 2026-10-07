import { z } from "zod";

export const RENDER_LIMITS = {
  uploadBytes: 50 * 1024 * 1024,
  nativeUploadBytes: 100 * 1024 * 1024,
  expandedBytes: 100 * 1024 * 1024,
  packageEntries: 150,
  distinctAssets: 20,
  instances: 100,
  triangles: 2_000_000,
  texturePixels: 64_000_000,
  exportLongEdge: 2048,
} as const;
const finite = z.number().finite();
export const vectorSchema = z.tuple([finite.min(-100000).max(100000), finite.min(-100000).max(100000), finite.min(-100000).max(100000)]);
export const renderUnitsSchema = z.enum(["m", "cm", "mm", "in", "ft"]);
export type RenderUnits = z.infer<typeof renderUnitsSchema>;
export const METRES_PER_UNIT: Record<RenderUnits, number> = { m: 1, cm: .01, mm: .001, in: .0254, ft: .3048 };
const id = z.string().uuid();
const materialSchema = z.object({
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  roughness: finite.min(0).max(1),
  metalness: finite.min(0).max(1),
  textureFileId: id.optional(),
  repeatMeters: finite.positive().max(100).optional(),
});
export const sceneAssetSchema = z.object({
  id,
  fileId: id,
  name: z.string().trim().min(1).max(150),
  kind: z.enum(["model", "artwork"]),
  units: renderUnitsSchema,
  position: vectorSchema,
  rotation: vectorSchema, // Degrees, in world metres, Y up.
  scale: finite.positive().max(10000),
  visible: z.boolean(),
  widthMeters: finite.positive().max(1000).optional(),
  heightMeters: finite.positive().max(1000).optional(),
  material: materialSchema.optional(),
}).superRefine((value, ctx) => {
  if (value.kind === "artwork" && (!value.widthMeters || !value.heightMeters)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Artwork requires physical width and height." });
  }
});
export const sceneCameraSchema = z.object({
  type: z.enum(["perspective", "orthographic"]),
  position: vectorSchema, target: vectorSchema, up: vectorSchema,
  fov: finite.min(5).max(150), orthoHeight: finite.positive().max(100000),
  aspect: finite.min(.1).max(10),
});
export const sketchupImportSchema = z.object({
  version: z.literal(1), format: z.literal("pixelcraft-sketchup"),
  sourceUnits: z.literal("m"), sourceUpAxis: z.enum(["y", "z"]),
  camera: sceneCameraSchema,
  componentNames: z.array(z.string().max(150)).max(500).default([]),
});
export type SketchupImport = z.infer<typeof sketchupImportSchema>;
export const sceneManifestSchema = z.object({
  version: z.literal(1),
  mode: z.literal("scene"),
  sourceFileId: id,
  sourceUnits: renderUnitsSchema,
  sourceUpAxis: z.enum(["y", "z"]),
  screenshotFileId: id.optional(),
  measurements: z.array(z.object({
    label: z.string().trim().min(1).max(100),
    start: vectorSchema,
    end: vectorSchema,
    expectedMeters: finite.positive().max(100000),
  })).max(20),
  unitsConfirmed: z.boolean(),
  camera: sceneCameraSchema,
  lighting: z.object({
    exposure: finite.min(.1).max(5),
    ambient: finite.min(0).max(5),
    sunIntensity: finite.min(0).max(10),
    sunPosition: vectorSchema,
    background: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  }),
  assets: z.array(sceneAssetSchema).max(RENDER_LIMITS.instances),
}).superRefine((value, ctx) => {
  if (new Set(value.assets.map(asset => asset.fileId)).size > RENDER_LIMITS.distinctAssets) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Maximum 20 distinct assets; reuse assets as instances." });
  }
  if (new Set(value.assets.map(asset => asset.id)).size !== value.assets.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Asset instance IDs must be unique." });
  }
});
export const conceptManifestSchema = z.object({
  version: z.literal(1),
  mode: z.literal("concept"),
  imageFileId: id,
  sourceFileId: id.optional(),
  styleId: z.string().max(100),
  styleName: z.string().max(200),
  prompt: z.string().max(10000).optional(),
});
export const renderManifestSchema = z.union([sceneManifestSchema, conceptManifestSchema]);
export type SceneManifest = z.infer<typeof sceneManifestSchema>;
export type SceneAsset = z.infer<typeof sceneAssetSchema>;
export type RenderManifest = z.infer<typeof renderManifestSchema>;
export type RenderFile = {
  id: string; name: string; kind: "model" | "image" | "output" | "native";
  format: "glb" | "obj" | "image" | "skp"; url: string; resources: Record<string, string>;
  byteSize: number; storageBytes?: number; triangles: number; texturePixels: number;
  imageAspect?: number;
  sketchup?: SketchupImport;
};
export type RenderRevision = {
  id: string; documentId: string; parentId: string | null; status: "candidate" | "accepted" | "discarded";
  label: string; manifest: RenderManifest; createdAt: string;
};
export type RenderDocument = {
  id: string; projectId: string; name: string; mode: "scene" | "concept"; headId: string | null;
  lockVersion: number; createdAt: string;
};
export type RenderDocumentDetail = RenderDocument & { revisions: RenderRevision[]; files: RenderFile[] };
export function measurementDistance(measurement: SceneManifest["measurements"][number]) {
  return Math.hypot(...measurement.start.map((value, i) => value - measurement.end[i]));
}
// OrbitControls introduces floating point round-off even without user edits.
// Never persist that noise as a changed camera or clear a pending candidate.
export function camerasEquivalent(a: SceneManifest["camera"], b: SceneManifest["camera"]): boolean {
  if (a.type !== b.type) return false;
  const left = [...a.position, ...a.target, ...a.up, a.fov, a.orthoHeight, a.aspect];
  const right = [...b.position, ...b.target, ...b.up, b.fov, b.orthoHeight, b.aspect];
  return left.every((value, i) => Math.abs(value - right[i]) <= 1e-8);
}
export function sceneVerificationErrors(scene: SceneManifest): string[] {
  const errors: string[] = [];
  if (!scene.unitsConfirmed) errors.push("Confirm model units before exporting.");
  if (scene.measurements.length < 2) errors.push("Verify at least two known measurements.");
  scene.measurements.forEach(measurement => {
    const actual = measurementDistance(measurement);
    if (Math.abs(actual - measurement.expectedMeters) > Math.max(.001, measurement.expectedMeters * .001)) {
      errors.push(`${measurement.label} does not match within 1 mm or 0.1%. Correct units or measurement endpoints; geometry is never stretched to fit.`);
    }
  });
  if (Math.hypot(...scene.camera.up) < .001) errors.push("Camera up vector cannot be zero.");
  if (Math.hypot(...scene.camera.position.map((v, i) => v - scene.camera.target[i])) < .001) errors.push("Camera position and target must differ.");
  return errors;
}
export function referencedFileIds(manifest: RenderManifest): string[] {
  return manifest.mode === "concept"
    ? [manifest.imageFileId, ...(manifest.sourceFileId ? [manifest.sourceFileId] : [])]
    : [manifest.sourceFileId, ...(manifest.screenshotFileId ? [manifest.screenshotFileId] : []),
      ...manifest.assets.flatMap(asset => [asset.fileId, ...(asset.material?.textureFileId ? [asset.material.textureFileId] : [])])];
}
