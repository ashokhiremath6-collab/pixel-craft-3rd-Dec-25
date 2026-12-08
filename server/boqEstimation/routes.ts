import { Router, type Express } from "express";
import multer from "multer";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z, ZodError } from "zod";
import { requireAuth } from "../localAuth";
import { getEffectiveFeatureContext, hasFeatureOnProject } from "../projectFeatureAccess";
import { objectStorageClient, ObjectStorageService, parseObjectPath } from "../objectStorage";
import { updateVendorWithProjects, VendorProjectAssignmentError } from "../vendorProjectAssignments";
import { boqDocumentInputSchema } from "@shared/boqEstimation";
import { db } from "../db";
import { projectBoqDocuments, projectBoqSnapshots } from "@shared/schema";
import { and, eq } from "drizzle-orm";
import { extractBoqDocument } from "./extraction";
import { renderBoqExport, type BoqExportMode } from "./exports";
import { BoqError, readBoqWorkspace, saveBoqDocument, saveBoqSettings, createBoqSnapshot,
  getBoqRevisions, proposeBoqMatches, type BoqScope } from "./service";
import {
  createInlineBoqCategory,
  getScopedQuoteFile,
  linkExistingQuoteToBoq,
  linkVendorToBoq,
  recordBoqQuoteRevision,
  selectBoqQuoteForProjectCost,
} from "./tendering";

type SaveFile = (buffer: Buffer, name: string, userId: string, mime: string, orgId?: string) => Promise<string>;
type StagedSource = { token: string; path: string; name: string; size: number; projectId: string; orgId: string; expires: number };

export function registerBoqEstimationRoutes(app: Express, saveRfqFile: SaveFile, checkStorage: (orgId: string, bytes: number) => Promise<void>,
  handleLimitError?: (res: any, error: unknown) => boolean) {
  const router = Router({ mergeParams: true });
  const run = (handler: (req: any, res: any, scope: BoqScope) => Promise<any>) =>
    async (req: any, res: any) => {
      try { await handler(req, res, req.boqScope); }
      catch (error: any) {
        if (handleLimitError?.(res, error)) return;
        const status = error instanceof BoqError || error instanceof VendorProjectAssignmentError
          ? error.status : error instanceof ZodError ? 400 : error.code === "23505" ? 409 : 500;
        res.status(status).json({ error: status === 500 ? "BOQ processing failed. Please retry or contact your workspace administrator." :
          error instanceof ZodError ? error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`).join("; ") : error.message });
        if (status === 500) console.error("[BOQ estimation]", error.message);
      }
    };
  app.use("/api/boq-estimation/projects/:projectId", requireAuth, async (req: any, res, next) => {
    try {
      const context = await getEffectiveFeatureContext(req);
      const projectId = req.params.projectId;
      const orgId = req.orgId;
      if (!orgId || !["admin", "designer", "project_manager"].includes(context.role) ||
          !context.accessibleProjectIds.has(projectId) || !hasFeatureOnProject(context, projectId, "boq_estimation")) {
        return res.status(403).json({ error: "BOQ & Cost Estimation is not enabled for this project." });
      }
      req.boqScope = { orgId, projectId, userId: req.user.id, role: context.role,
        userEmail: req.user.email || "",
        userName: [req.user.firstName, req.user.lastName].filter(Boolean).join(" ") || req.user.email || "Workspace member" };
      next();
    } catch { res.status(500).json({ error: "Unable to verify BOQ project access." }); }
  }, router);
  router.get("/", run(async (_req, res, scope) => res.json(await readBoqWorkspace(scope))));
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
  router.post("/upload", (req, res, next) => upload.single("file")(req, res, error => {
    if (error) return res.status(400).json({ error: "Upload one supported BOQ file, no larger than 20 MB." });
    next();
  }), run(async (req, res, scope) => {
    if (!req.file) throw new BoqError("Choose a BOQ file to upload.");
    const previous: StagedSource[] = req.session.boqSources ?? [];
    const active = previous.filter(source => source.expires > Date.now() && source.orgId === scope.orgId);
    if (active.length >= 10) throw new BoqError("Save your pending BOQ uploads before uploading more files.", 429);
    await checkStorage(scope.orgId, req.file.size + active.reduce((sum, source) => sum + (source.size ?? 0), 0));
    const workspace = await readBoqWorkspace(scope);
    const result = await extractBoqDocument(req.file, workspace.categories);
    const directory = parseObjectPath(new ObjectStorageService().getPrivateObjectDir());
    const name = path.basename(req.file.originalname).replace(/[\r\n"]/g, "_");
    const key = `${directory.objectName}/boq-estimation/${scope.orgId}/${scope.projectId}/${randomUUID()}`;
    await objectStorageClient.bucket(directory.bucketName).file(key).save(req.file.buffer, {
      resumable: false, metadata: { contentType: req.file.mimetype || "application/octet-stream" },
    });
    const staged: StagedSource = {
      token: randomUUID(), path: `/${directory.bucketName}/${key}`, name, size: req.file.size,
      projectId: scope.projectId, orgId: scope.orgId, expires: Date.now() + 60 * 60 * 1000,
    };
    // Grace period prevents an expiring ticket from deleting a source while a
    // concurrent save is committing. Never delete an already retained original.
    const cleanupBefore = Date.now() - 24 * 60 * 60 * 1000;
    const expired = previous.filter(source => source.expires <= cleanupBefore);
    for (const source of expired) {
      const [retained] = await db.select({ id: projectBoqDocuments.id }).from(projectBoqDocuments)
        .where(eq(projectBoqDocuments.sourcePath, source.path)).limit(1);
      if (retained) continue;
      const location = parseObjectPath(source.path);
      await objectStorageClient.bucket(location.bucketName).file(location.objectName).delete({ ignoreNotFound: true });
    }
    req.session.boqSources = [...previous.filter(source => source.expires > cleanupBefore), staged];
    res.json({ ...result, sourceToken: staged.token, sourceName: name });
  }));
  router.post("/documents", run(async (req, res, scope) => {
    const input = boqDocumentInputSchema.parse(req.body);
    const staged = (req.session.boqSources ?? []).find((source: StagedSource) => source.token === input.sourceToken &&
      source.orgId === scope.orgId && source.projectId === scope.projectId && source.expires > Date.now());
    if (input.sourceToken && !staged) throw new BoqError("This original upload expired or belongs to another project. Upload it again.");
    const saved = await saveBoqDocument(scope, input, staged);
    if (staged) req.session.boqSources = req.session.boqSources.filter((source: StagedSource) => source.token !== staged.token);
    res.status(201).json(saved);
  }));
  router.put("/settings", run(async (req, res, scope) => res.json(await saveBoqSettings(scope, req.body))));
  router.post("/snapshots", run(async (req, res, scope) => {
    const { title, expectedSettingsVersion, expectedRevisions } = z.object({
      title: z.string().trim().min(1).max(300),
      expectedSettingsVersion: z.number().int().min(0),
      expectedRevisions: z.record(z.number().int().min(1)),
    }).parse(req.body);
    res.status(201).json(await createBoqSnapshot(scope, title, {
      settingsVersion: expectedSettingsVersion, revisions: expectedRevisions,
    }));
  }));
  router.get("/documents/:id/revisions", run(async (req, res, scope) => {
    const values = await getBoqRevisions(scope, req.params.id);
    if (!values.length) throw new BoqError("BOQ not found.", 404);
    res.json(values);
  }));
  router.get("/documents/:id/source", run(async (req, res, scope) => {
    const [document] = await db.select().from(projectBoqDocuments).where(and(
      eq(projectBoqDocuments.id, req.params.id), eq(projectBoqDocuments.orgId, scope.orgId), eq(projectBoqDocuments.projectId, scope.projectId),
    ));
    if (!document?.sourcePath) throw new BoqError("Original BOQ document not found.", 404);
    const location = parseObjectPath(document.sourcePath);
    const file = objectStorageClient.bucket(location.bucketName).file(location.objectName);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(document.sourceName || "BOQ")}`);
    const types: Record<string, string> = {
      ".csv": "text/csv; charset=utf-8", ".pdf": "application/pdf",
      ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ".xls": "application/vnd.ms-excel", ".doc": "application/msword",
      ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };
    res.setHeader("Content-Type", types[path.extname(document.sourceName ?? "").toLowerCase()] ?? "application/octet-stream");
    res.setHeader("Cache-Control", "private, no-store");
    file.createReadStream().on("error", () => { if (!res.headersSent) res.status(404).end(); else res.destroy(); }).pipe(res);
  }));
  router.post("/documents/:id/matches", run(async (req, res, scope) => {
    const { quoteIds } = z.object({ quoteIds: z.array(z.string()).max(100) }).parse(req.body);
    const workspace = await readBoqWorkspace(scope);
    const document = workspace.documents.find(doc => doc.id === req.params.id);
    if (!document) throw new BoqError("BOQ not found.", 404);
    const candidates = workspace.quotations.filter(quote => !quoteIds.length || quoteIds.includes(quote.quoteId));
    res.json(proposeBoqMatches(document.current.payload.items, candidates));
  }));
  router.post("/vendor-link", run(async (req, res, scope) => {
    const { vendorId } = z.object({ vendorId: z.string().min(1) }).parse(req.body);
    await updateVendorWithProjects(vendorId, scope.orgId, {}, [scope.projectId]);
    res.json({ linked: true });
  }));
  router.post("/categories", run(async (req, res, scope) => {
    const body = z.object({
      name: z.string().trim().min(1).max(120),
      parentId: z.string().nullable().optional(),
    }).parse(req.body);
    const created = await createInlineBoqCategory(scope, body);
    res.status(201).json(created);
  }));
  router.post("/documents/:id/vendors", run(async (req, res, scope) => {
    const { vendorId } = z.object({ vendorId: z.string().min(1) }).parse(req.body);
    const linked = await linkVendorToBoq(scope, req.params.id, vendorId);
    res.status(201).json(linked);
  }));
  router.post("/documents/:id/quotes", (req, res, next) => upload.single("file")(req, res, error => {
    if (error) return res.status(400).json({ error: "Upload one supported quote file, no larger than 20 MB." });
    next();
  }), run(async (req, res, scope) => {
    if (req.file) {
      await checkStorage(scope.orgId, req.file.size);
    }
    const parsed = z.object({
      vendorId: z.string().min(1),
      quotedAmount: z.coerce.number().min(0),
      gstPercent: z.union([z.literal(""), z.coerce.number().min(0).max(100)]).optional(),
      dateOfQuotation: z.string().optional(),
      notes: z.string().max(2000).optional(),
      categoryId: z.string().optional(),
    }).parse(req.body);
    const saved = await recordBoqQuoteRevision(
      scope,
      req.params.id,
      {
        vendorId: parsed.vendorId,
        quotedAmount: parsed.quotedAmount,
        gstPercent: parsed.gstPercent === "" || parsed.gstPercent === undefined ? null : Number(parsed.gstPercent),
        dateOfQuotation: parsed.dateOfQuotation?.trim() || null,
        notes: parsed.notes,
        categoryId: parsed.categoryId?.trim() || null,
      },
      req.file,
    );
    res.status(201).json(saved);
  }));
  router.post("/documents/:id/link-quote", run(async (req, res, scope) => {
    const { projectVendorId } = z.object({ projectVendorId: z.string().min(1) }).parse(req.body);
    const linked = await linkExistingQuoteToBoq(scope, req.params.id, projectVendorId);
    res.json(linked);
  }));
  router.post("/documents/:id/select-quote", run(async (req, res, scope) => {
    const { projectVendorId, selected } = z.object({
      projectVendorId: z.string().min(1),
      selected: z.boolean(),
    }).parse(req.body);
    const updated = await selectBoqQuoteForProjectCost(scope, req.params.id, projectVendorId, selected);
    res.json(updated);
  }));
  router.get("/quote-files/:fileId/download", run(async (req, res, scope) => {
    const fileRecord = await getScopedQuoteFile(scope, req.params.fileId);
    const location = parseObjectPath(fileRecord.filePath);
    const file = objectStorageClient.bucket(location.bucketName).file(location.objectName);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fileRecord.fileName || "quote")}`);
    const types: Record<string, string> = {
      ".csv": "text/csv; charset=utf-8", ".pdf": "application/pdf",
      ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ".xls": "application/vnd.ms-excel", ".doc": "application/msword",
      ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
    };
    res.setHeader("Content-Type", types[path.extname(fileRecord.fileName ?? "").toLowerCase()] ?? "application/octet-stream");
    res.setHeader("Cache-Control", "private, no-store");
    file.createReadStream().on("error", () => { if (!res.headersSent) res.status(404).end(); else res.destroy(); }).pipe(res);
  }));
  router.post("/documents/:id/rfq", run(async (req, res, scope) => {
    const { itemIds, expectedRevision } = z.object({
      itemIds: z.array(z.string()).min(1).max(1000), expectedRevision: z.number().int().positive().optional(),
    }).parse(req.body);
    const workspace = await readBoqWorkspace(scope);
    const document = workspace.documents.find(doc => doc.id === req.params.id);
    if (!document) throw new BoqError("BOQ not found.", 404);
    if (expectedRevision !== undefined && document.currentRevision !== expectedRevision) {
      throw new BoqError("This BOQ changed since review. Refresh before generating its RFQ.", 409);
    }
    const items = document.current.payload.items.filter(item => itemIds.includes(item.id));
    if (new Set(itemIds).size !== items.length) throw new BoqError("Choose items from this BOQ only.");
    const workbook = await renderBoqExport({ ...workspace, documents: [{
      ...document, current: { ...document.current, payload: { ...document.current.payload, items } },
    }] }, "unpriced", "xlsx");
    const name = `${document.number.replace(/[^\w-]/g, "_")}-RFQ.xlsx`;
    if (req.query.download === "1") {
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
      res.setHeader("Cache-Control", "private, no-store");
      res.send(workbook);
      return;
    }
    const objectPath = await saveRfqFile(workbook, name, scope.userId, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", scope.orgId);
    res.json({ path: objectPath, name, projectId: scope.projectId });
  }));
  router.get("/export", run(async (req, res, scope) => {
    const options = z.object({
      format: z.enum(["xlsx", "pdf"]), mode: z.enum(["priced", "unpriced", "comparison", "category", "room", "consolidated", "variance", "awaiting"]),
      documentId: z.string().optional(), revision: z.coerce.number().int().min(1).optional(), snapshotId: z.string().optional(),
    }).parse(req.query);
    let workspace: any = await readBoqWorkspace(scope);
    if (options.snapshotId) {
      const [snapshot] = await db.select().from(projectBoqSnapshots).where(and(
        eq(projectBoqSnapshots.id, options.snapshotId), eq(projectBoqSnapshots.orgId, scope.orgId), eq(projectBoqSnapshots.projectId, scope.projectId),
      ));
      if (!snapshot) throw new BoqError("Estimate snapshot not found.", 404);
      workspace = { ...workspace, ...(snapshot.payload as any) };
    } else if (options.documentId) {
      const document = workspace.documents.find((doc: any) => doc.id === options.documentId);
      if (!document) throw new BoqError("BOQ not found.", 404);
      if (options.revision) {
        const revision = (await getBoqRevisions(scope, document.id)).find(row => row.revision === options.revision);
        if (!revision) throw new BoqError("Revision not found.", 404);
        document.current = revision; document.status = (revision.payload as any).status;
        document.number = (revision.payload as any).number;
      }
      workspace.documents = [document];
      // Project-level charges must not be repeated in individual BOQ exports.
      workspace.settings = { ...workspace.settings, charges: [], contingencyPercent: 0, budget: null };
    }
    const bytes = await renderBoqExport(workspace, options.mode as BoqExportMode, options.format);
    res.setHeader("Content-Type", options.format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="BOQ-${options.mode}.${options.format}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(bytes);
  }));
}
