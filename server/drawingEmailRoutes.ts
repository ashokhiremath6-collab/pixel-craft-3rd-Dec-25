import type { Express } from "express";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { drawings, drawingRevisions } from "@shared/schema";
import { drawingFeatureForType } from "@shared/drawingTypes";
import { drawingPdfName } from "@shared/drawingShare";
import { db } from "./db";
import { storage } from "./storage";
import { requireAuth } from "./localAuth";
import { getEffectiveFeatureContext, hasFeatureOnProject } from "./projectFeatureAccess";
import { ObjectStorageService } from "./objectStorage";
import { sendDrawingPdfEmail } from "./email";

const input = z.object({ to: z.string().trim().email().max(254), message: z.string().trim().max(2000).default("") });
const MAX_EMAIL_BYTES = 15 * 1024 * 1024;

export function registerDrawingEmailRoutes(app: Express) {
  // Bound sending per user/workspace on this instance, including failed attempts.
  const attempts = new Map<string, { count: number; until: number }>();
  app.post("/api/working-drawings/:drawingId/revisions/:revisionId/email", requireAuth, async (req, res) => {
    const parsed = input.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Enter one valid recipient email and a message of up to 2,000 characters." });
    const orgId = (req as any).orgId as string | null;
    if (!orgId) return res.status(403).json({ error: "Select your workspace first." });
    try {
      const context = await getEffectiveFeatureContext(req);
      if (!["admin", "designer", "project_manager"].includes(context.role)) {
        return res.status(403).json({ error: "Only workspace staff can email drawings." });
      }
      const [row] = await db.select({ drawing: drawings, revision: drawingRevisions })
        .from(drawings).innerJoin(drawingRevisions, and(
          eq(drawingRevisions.drawingId, drawings.id),
          eq(drawingRevisions.id, req.params.revisionId),
          eq(drawingRevisions.orgId, orgId),
        )).where(and(eq(drawings.id, req.params.drawingId), eq(drawings.orgId, orgId))).limit(1);
      if (!row) return res.status(404).json({ error: "Drawing revision not found in this workspace." });
      if (!hasFeatureOnProject(context, row.drawing.projectId, drawingFeatureForType(row.drawing.drawingType as any))) {
        return res.status(403).json({ error: "You do not have access to this drawing section for this project." });
      }
      const { drawing, revision } = row;
      if (revision.fileMimeType !== "application/pdf" && !/\.pdf$/i.test(revision.fileName)) {
        return res.status(400).json({ error: "Only PDF drawings can be sent by email." });
      }
      const now = Date.now();
      attempts.forEach((value, key) => { if (value.until <= now) attempts.delete(key); });
      const key = `${context.userId}:${orgId}`;
      const attempt = attempts.get(key) ?? { count: 0, until: now + 10 * 60_000 };
      if (attempt.count >= 10) return res.status(429).json({ error: "Email limit reached. Please wait ten minutes before sending more drawings." });
      attempt.count++;
      attempts.set(key, attempt);
      const object = await new ObjectStorageService().getObjectEntityFile(revision.filePath);
      const [metadata] = await object.getMetadata();
      if (!Number.isFinite(Number(metadata.size)) || Number(metadata.size) > MAX_EMAIL_BYTES) {
        return res.status(400).json({ error: "Email attachments must be 15 MB or smaller. Use Share PDF for larger drawings." });
      }
      const [content] = await object.download();
      if (content.length > MAX_EMAIL_BYTES || content.subarray(0, 5).toString() !== "%PDF-") {
        return res.status(400).json({ error: "The attachment is not a valid PDF of 15 MB or smaller." });
      }
      const [project, org] = await Promise.all([
        storage.getProject(drawing.projectId), storage.getOrganisation(orgId),
      ]);
      if (!project || project.orgId !== orgId) return res.status(404).json({ error: "Project not found in this workspace." });
      const user = req.user as any;
      await sendDrawingPdfEmail({
        ...parsed.data, projectName: project.projectName, drawingTitle: drawing.title,
        revision: revision.revisionLetter, orgName: org?.name || "Your design studio",
        senderName: [user.firstName, user.lastName].filter(Boolean).join(" ") || "Your design team",
        senderEmail: z.string().email().safeParse(user.email).success ? user.email : undefined,
        filename: drawingPdfName(project.projectName, drawing.title, revision.revisionLetter),
        content,
      });
      res.json({ success: true });
    } catch (error) {
      console.error("Drawing email failed:", error instanceof Error ? error.message : "Unknown error");
      res.status(502).json({ error: "The email service could not send this drawing. Please retry shortly; no successful send was confirmed." });
    }
  });
}
