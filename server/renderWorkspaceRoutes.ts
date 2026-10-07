import type { Express, Request, Response, NextFunction } from "express";
import multer from "multer";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { requireAuth } from "./localAuth";
import { getEffectiveFeatureContext, hasFeatureOnProject } from "./projectFeatureAccess";
import { storage } from "./storage";
import { ObjectStorageService, objectStorageClient, parseObjectPath } from "./objectStorage";
import { renderStore, type StoredResource } from "./renderWorkspaceStore";
import { validateRenderUpload } from "./renderModelValidation";
import { RENDER_LIMITS, renderManifestSchema, referencedFileIds, sceneVerificationErrors, type RenderDocument, type RenderManifest } from "@shared/renderWorkspace";
import { pool } from "./db";
import { renderContentProvenance, sha256 } from "./renderProvenance";
import { downloadGoogleDriveFile } from "./googleDriveImport";
import { sketchupHelperArchive } from "./sketchupHelperArchive";

const uuid = z.string().uuid();
class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const handler = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, _next: NextFunction) => {
    void fn(req, res).catch(error => {
      if (res.headersSent) { res.destroy(); return; }
      const status = error instanceof z.ZodError ? 400 : error.status || 500;
      if (status === 500) console.error("[render-workspaces]", error);
      res.status(status).json({ error: error instanceof z.ZodError ? error.issues.map(issue => issue.message).join("; ") :
        status === 500 ? "Render workspace operation failed. Your previous accepted revision is unchanged." : error.message });
    });
  };
export async function assertRenderProjectAccess(req: Request, projectId: string, allowPortalOutput = false) {
  const orgId = (req as any).orgId;
  if (!orgId) throw new HttpError(403, "Choose an active workspace.");
  const context = await getEffectiveFeatureContext(req);
  if (!allowPortalOutput && !["admin", "designer"].includes(context.role)) throw new HttpError(403, "Only designers and admins can edit render workspaces.");
  if (!context.accessibleProjectIds.has(projectId) || (!allowPortalOutput && !hasFeatureOnProject(context, projectId, "ai_renders"))) {
    throw new HttpError(403, "You do not have AI render access to this project.");
  }
  const project = await storage.getProject(projectId);
  if (!project || project.orgId !== orgId) throw new HttpError(404, "Project not found in this workspace.");
  return { orgId, context, project };
}
async function documentForRequest(req: Request, id: string, allowPortalOutput = false): Promise<RenderDocument> {
  uuid.parse(id);
  const document = await renderStore.get(id, (req as any).orgId || "");
  if (!document) throw new HttpError(404, "Render workspace not found.");
  await assertRenderProjectAccess(req, document.projectId, allowPortalOutput);
  return document;
}
export async function validateManifestFiles(document: RenderDocument, manifest: RenderManifest) {
  if (manifest.mode !== document.mode) throw new HttpError(400, "Scene and AI concept revisions cannot be mixed.");
  const files = await renderStore.files(document.id);
  const byId = new Map(files.map(file => [file.id, file.descriptor]));
  for (const id of referencedFileIds(manifest)) {
    if (!byId.has(id)) throw new HttpError(400, "Every referenced file must belong to this render workspace.");
  }
  if (manifest.mode === "concept") {
    if (byId.get(manifest.imageFileId)?.format !== "image") throw new HttpError(400, "Concept output must be an image.");
    if (manifest.sourceFileId && byId.get(manifest.sourceFileId)?.format !== "image") throw new HttpError(400, "Concept source must be an image.");
    return;
  }
  const source = byId.get(manifest.sourceFileId)!;
  if (source.kind !== "model") throw new HttpError(400, "Scene source must be a 3D model.");
  if (source.format === "glb" && (manifest.sourceUnits !== "m" || manifest.sourceUpAxis !== "y")) {
    throw new HttpError(400, "GLB uses metres and Y up. Re-export if the source model has incorrect units.");
  }
  if (manifest.screenshotFileId && byId.get(manifest.screenshotFileId)?.format !== "image") throw new HttpError(400, "View reference must be an image.");
  let triangles = source.triangles, texturePixels = source.texturePixels;
  const countedImages = new Set<string>();
  for (const asset of manifest.assets) {
    const file = byId.get(asset.fileId)!;
    if (asset.kind === "model" && file.kind !== "model") throw new HttpError(400, "Use a 3D model for furniture.");
    if (asset.kind === "model" && file.format === "glb" && asset.units !== "m") throw new HttpError(400, "GLB asset units must be metres.");
    if (asset.kind === "artwork") {
      if (file.format !== "image" || !file.imageAspect) throw new HttpError(400, "Artwork must use an original image.");
      const ratio = asset.widthMeters! / asset.heightMeters!;
      if (Math.abs(ratio - file.imageAspect) / file.imageAspect > .005) throw new HttpError(400, "Artwork dimensions must preserve the original image aspect ratio.");
    }
    triangles += file.triangles;
    if (!countedImages.has(file.id)) { texturePixels += file.texturePixels; countedImages.add(file.id); }
    if (asset.material?.textureFileId) {
      const texture = byId.get(asset.material.textureFileId)!;
      if (texture.format !== "image") throw new HttpError(400, "Material texture must be an image.");
      if (!countedImages.has(texture.id)) { texturePixels += texture.texturePixels; countedImages.add(texture.id); }
    }
  }
  if (triangles > RENDER_LIMITS.triangles || texturePixels > RENDER_LIMITS.texturePixels) throw new HttpError(400, "Composition exceeds 2 million triangles or 64 million texture pixels. Reduce model/texture complexity; no assets were dropped.");
}

export function registerRenderWorkspaceRoutes(app: Express, assertStorageQuota: (orgId: string, bytes: number) => Promise<void>) {
  const base = "/api/render-workspaces";
  // Retire raw-image publication. Registered ahead of the legacy route so an
  // older client/tab cannot bypass the current accepted-revision check.
  app.post("/api/ai-renders/save", requireAuth, (_req, res) => {
    res.status(409).json({ error: "Raw render publishing is no longer supported. Reopen the render workspace, accept the candidate, then save the accepted revision." });
  });
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: RENDER_LIMITS.nativeUploadBytes, files: 1, fields: 2, fieldSize: 1024 } });
  const saveUpload = async (req: Request, document: RenderDocument, buffer: Buffer, filename: string, kind: "model" | "image" | "output" | "native") => {
    if (kind === "native" && document.mode !== "scene") throw new HttpError(400, "Native SketchUp sources belong in a measured scene workspace.");
    let validated;
    try { validated = await validateRenderUpload(buffer, filename, kind); }
    catch (error) { throw new HttpError(400, (error as Error).message); }
    const id = randomUUID(), orgId = (req as any).orgId;
    const storageBytes = validated.resources.reduce((sum, resource) => sum + resource.buffer.length, 0);
    await assertStorageQuota(orgId, storageBytes);
    const privateDir = new ObjectStorageService().getPrivateObjectDir();
    const resources: Record<string, StoredResource> = {}, urls: Record<string, string> = {}, written: string[] = [];
    try {
      for (const [index, resource] of Array.from(validated.resources.entries())) {
        const fullPath = `${privateDir}/render-workspaces/${orgId}/${document.id}/${id}/${index}`;
        const { bucketName, objectName } = parseObjectPath(fullPath);
        await objectStorageClient.bucket(bucketName).file(objectName).save(resource.buffer, { resumable: false, metadata: { contentType: resource.mime } });
        written.push(fullPath); resources[resource.name] = { path: fullPath, mime: resource.mime, sha256: sha256(resource.buffer) };
        urls[resource.name] = `${base}/files/${id}/content?resource=${encodeURIComponent(resource.name)}`;
      }
      const descriptor = { id, name: filename, kind, format: validated.format, url: urls[validated.root],
        resources: urls, byteSize: buffer.length, storageBytes, triangles: validated.triangles, texturePixels: validated.texturePixels,
        imageAspect: validated.imageAspect, sketchup: validated.sketchup };
      await renderStore.addFile(document.id, descriptor, resources);
      return descriptor;
    } catch (error) {
      await Promise.allSettled(written.map(fullPath => { const { bucketName, objectName } = parseObjectPath(fullPath);
        return objectStorageClient.bucket(bucketName).file(objectName).delete({ ignoreNotFound: true }); }));
      throw error;
    }
  };
  app.get(`${base}/sketchup-helper`, requireAuth, handler(async (req, res) => {
    await assertRenderProjectAccess(req, uuid.parse(req.query.projectId));
    const archive = await sketchupHelperArchive();
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", 'attachment; filename="Pixelcraft-SketchUp.rbz"');
    res.type("application/zip").send(archive);
  }));
  app.post(`${base}/:id/drive-import`, requireAuth, handler(async (req, res) => {
    const document = await documentForRequest(req, req.params.id);
    const data = z.object({ url: z.string().max(2048), kind: z.enum(["model", "native", "image"]) }).parse(req.body);
    let downloaded;
    try { downloaded = await downloadGoogleDriveFile(data.url, data.kind === "native" ? "drive-model.skp" : "drive-model.glb",
      fetch, data.kind === "native" ? RENDER_LIMITS.nativeUploadBytes : RENDER_LIMITS.uploadBytes); }
    catch (error) { throw new HttpError(400, (error as Error).message); }
    res.status(201).json(await saveUpload(req, document, downloaded.buffer, downloaded.filename, data.kind));
  }));
  app.get(base, requireAuth, handler(async (req, res) => {
    const { projectId, mode } = z.object({ projectId: uuid, mode: z.enum(["scene", "concept"]) }).parse(req.query);
    const { orgId } = await assertRenderProjectAccess(req, projectId);
    res.json(await renderStore.list(orgId, projectId, mode));
  }));
  app.post(base, requireAuth, handler(async (req, res) => {
    const data = z.object({ projectId: uuid, name: z.string().trim().min(1).max(150), mode: z.enum(["scene", "concept"]) }).parse(req.body);
    const { orgId } = await assertRenderProjectAccess(req, data.projectId);
    res.status(201).json(await renderStore.create(orgId, data.projectId, data.name, data.mode, (req.user as any).id));
  }));
  app.get(`${base}/:id`, requireAuth, handler(async (req, res) => {
    const document = await documentForRequest(req, req.params.id);
    const [revisions, files] = await Promise.all([renderStore.revisions(document.id), renderStore.files(document.id)]);
    res.json({ ...document, revisions, files: files.map(file => file.descriptor) });
  }));
  // Check authorization BEFORE multer allocates an upload buffer.
  app.post(`${base}/:id/files`, requireAuth, (req, res, next) => {
    void documentForRequest(req, req.params.id).then(document => {
      (req as any).renderDocument = document; next();
    }).catch(error => res.status(error.status || 400).json({ error: error.message }));
  }, (req, res, next) => upload.single("file")(req, res, error => {
    if (error) return res.status(400).json({ error: error.code === "LIMIT_FILE_SIZE" ? "Maximum native SketchUp upload is 100 MB; renderable files are limited to 50 MB." : "Invalid render upload." });
    next();
  }), handler(async (req, res) => {
    const document: RenderDocument = (req as any).renderDocument;
    const kind = z.enum(["model", "image", "output", "native"]).parse(req.body.kind);
    if (!req.file) throw new HttpError(400, "Choose a file.");
    res.status(201).json(await saveUpload(req, document, req.file.buffer, req.file.originalname, kind));
  }));
  const streamResource = async (req: Request, res: Response, objectRoute: boolean) => {
    uuid.parse(req.params.fileId);
    const file = await renderStore.file(req.params.fileId);
    if (!file) throw new HttpError(404, "File not found.");
    const resourceName = objectRoute ? req.params.resource : String(req.query.resource || "");
    const resource = file.resources[resourceName];
    if (!resource) throw new HttpError(404, "Resource not found.");
    const published = objectRoute && file.descriptor.format === "image" &&
      !!(await pool.query("SELECT id FROM moodboards WHERE file_path=$1", [req.path])).rowCount;
    const document = await documentForRequest(req, file.document_id, published);
    if (objectRoute && ((req as any).orgId !== req.params.orgId || document.id !== req.params.documentId)) throw new HttpError(404, "File not found.");
    const { bucketName, objectName } = parseObjectPath(resource.path);
    res.set({ "Content-Type": resource.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    const stream = objectStorageClient.bucket(bucketName).file(objectName).createReadStream();
    stream.on("error", error => { console.error("[render-file]", error); if (!res.headersSent) res.status(503).end("File unavailable"); else res.destroy(); });
    stream.pipe(res);
  };
  app.get(`${base}/files/:fileId/content`, requireAuth, handler((req, res) => streamResource(req, res, false)));
  // Published render images integrate with the existing Renders/portal viewers,
  // but source models and textures never use the broad legacy object ACL path.
  app.get("/objects/render-workspaces/:orgId/:documentId/:fileId/:resource", requireAuth, handler((req, res) => streamResource(req, res, true)));
  app.post(`${base}/:id/revisions`, requireAuth, handler(async (req, res) => {
    const document = await documentForRequest(req, req.params.id);
    const data = z.object({ manifest: renderManifestSchema, label: z.string().trim().min(1).max(200), expectedVersion: z.number().int().nonnegative(), parentId: uuid.nullable() }).parse(req.body);
    await validateManifestFiles(document, data.manifest);
    res.status(201).json(await renderStore.candidate(document, data.manifest, data.label, data.expectedVersion, data.parentId));
  }));
  for (const operation of ["accept", "restore"] as const) {
    app.post(`${base}/:id/revisions/:revisionId/${operation}`, requireAuth, handler(async (req, res) => {
      const document = await documentForRequest(req, req.params.id);
      uuid.parse(req.params.revisionId);
      const { expectedVersion } = z.object({ expectedVersion: z.number().int().nonnegative() }).parse(req.body);
      res.json(await renderStore.apply(document, req.params.revisionId, expectedVersion, operation === "restore"));
    }));
  }
  app.post(`${base}/:id/revisions/:revisionId/discard`, requireAuth, handler(async (req, res) => {
    const document = await documentForRequest(req, req.params.id); uuid.parse(req.params.revisionId);
    await renderStore.discard(document.id, req.params.revisionId); res.json({ ok: true });
  }));
  app.post(`${base}/:id/exports`, requireAuth, handler(async (req, res) => {
    const document = await documentForRequest(req, req.params.id);
    const { revisionId, fileId, customName, roomType } = z.object({
      revisionId: uuid, fileId: uuid,
      customName: z.string().trim().max(150).optional(),
      roomType: z.string().trim().max(100).optional(),
    }).parse(req.body);
    const revision = (await renderStore.revisions(document.id)).find(revision => revision.id === revisionId && revision.status === "accepted");
    const file = await renderStore.file(fileId);
    if (!revision || !file || file.document_id !== document.id || file.descriptor.format !== "image") throw new HttpError(400, "Export requires an accepted revision and this workspace's image.");
    if (revision.manifest.mode === "concept") {
      if (document.headId !== revision.id || revision.manifest.imageFileId !== file.id) {
        throw new HttpError(409, "Publish only the current accepted concept's saved image. Accept the candidate first.");
      }
    } else if (file.descriptor.kind !== "output") {
      throw new HttpError(400, "Scene export requires an output image.");
    }
    await validateManifestFiles(document, revision.manifest);
    if (revision.manifest.mode === "scene") {
      const errors = sceneVerificationErrors(revision.manifest);
      if (errors.length) throw new HttpError(400, errors.join(" "));
      const ratio = file.descriptor.imageAspect!;
      const longEdge = Math.sqrt(file.descriptor.texturePixels * Math.max(ratio, 1 / ratio));
      if (Math.round(longEdge) !== RENDER_LIMITS.exportLongEdge) throw new HttpError(400, "Accurate scene exports must have a 2048-pixel long edge.");
    }
    let contentIdentity;
    try {
      contentIdentity = await renderContentProvenance(revision, await renderStore.files(document.id), file, async resource => {
        const { bucketName, objectName } = parseObjectPath(resource.path);
        const stream = objectStorageClient.bucket(bucketName).file(objectName).createReadStream();
        const hash = createHash("sha256");
        let bytes = 0;
        const timeout = setTimeout(() => stream.destroy(new Error("Render hashing timed out.")), 30000);
        try {
          for await (const chunk of stream) {
            bytes += chunk.length;
            if (bytes > RENDER_LIMITS.uploadBytes) throw new Error("Stored resource exceeds the render upload limit.");
            hash.update(chunk);
          }
          return hash.digest("hex");
        } finally { clearTimeout(timeout); stream.destroy(); }
      });
    } catch (error) {
      console.error("[render-provenance]", error);
      throw new HttpError(503, "Could not fingerprint every render input and output. Nothing was published; your accepted scene is unchanged. Retry when stored files are available.");
    }
    const provenance = { documentId: document.id, revisionId, fileId, projectId: document.projectId, mode: revision.manifest.mode,
      accuracy: revision.manifest.mode === "scene"
        ? "Designer-supplied image with an accepted scene manifest for reference. Image-to-scene fidelity and dimensional accuracy are not server-verified."
        : "AI concept; geometry and appearance are not verified.",
      verification: {
        sceneMeasurements: revision.manifest.mode === "scene" ? "designer-confirmed" : "not-applicable",
        imageToSceneFidelity: "not-server-verified",
        dimensionalCertification: false,
      },
      manifest: revision.manifest, contentIdentity, exportedAt: new Date().toISOString() };
    const root = Object.keys(file.resources).find(key => file.descriptor.resources[key] === file.descriptor.url)!;
    const objectPath = `/objects/render-workspaces/${(req as any).orgId}/${document.id}/${file.id}/${encodeURIComponent(root)}`;
    const mime = file.resources[root].mime;
    const extension = mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "png";
    const saved = await storage.createMoodboard({ orgId: (req as any).orgId, projectId: document.projectId, assetType: "render",
      name: customName || `${document.name} · ${revision.label}`, filePath: objectPath, fileName: `${document.name}.${extension}`, fileType: mime,
      roomType: roomType || null,
      fileSize: String(file.descriptor.byteSize), savedBy: (req.user as any).id, referenceMetadata: provenance });
    res.status(201).json({ moodboardId: saved.id, provenance });
  }));
}
