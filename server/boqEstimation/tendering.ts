import path from "node:path";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
  activityLog,
  projectBoqDocuments as documents,
  projectVendors,
  quoteFiles,
  vendorCategories,
  vendors,
} from "@shared/schema";
import { objectStorageClient, ObjectStorageService, parseObjectPath } from "../objectStorage";
import { BoqError, type BoqScope } from "./service";

export const BOQ_TENDER_TAG_PREFIX = "boq:";
export const boqTenderTag = (documentId: string) => `${BOQ_TENDER_TAG_PREFIX}${documentId}`;

export type BoqTenderFile = {
  id: string;
  fileName: string;
  fileType: string;
  fileSize: number | null;
  quotedAmount: number | null;
  uploadedAt: string;
};

export type BoqTenderRevision = {
  projectVendorId: string;
  revisionNumber: number;
  label: string;
  quotationName: string;
  quotedAmount: number | null;
  gstPercent: number | null;
  dateOfQuotation: string | null;
  status: string;
  isNegotiated: boolean;
  notes: string;
  portalSubmittedAt: string | null;
  submittedAt: string | null;
  files: BoqTenderFile[];
};

export type BoqTenderVendorSummary = {
  vendorId: string;
  vendorName: string;
  vendorCategoryId: string | null;
  vendorEmail: string | null;
  vendorPhone: string | null;
  invitedOnly: boolean;
  latestRevision: BoqTenderRevision | null;
  selectedRevision: BoqTenderRevision | null;
  revisions: BoqTenderRevision[];
};

export type BoqUnlinkedQuote = {
  projectVendorId: string;
  vendorId: string;
  vendorName: string;
  categoryId: string | null;
  quotationName: string;
  quotedAmount: number | null;
  status: string;
  portalSubmittedAt: string | null;
  submittedAt: string | null;
  fileCount: number;
};

export type BoqDocumentTenderSummary = {
  documentId: string;
  vendors: BoqTenderVendorSummary[];
  unlinkedQuotes: BoqUnlinkedQuote[];
  invitedCount: number;
  quotedVendorCount: number;
  lowestLatestAmount: number | null;
  selectedVendorId: string | null;
  selectedProjectVendorId: string | null;
  selectedAmount: number | null;
};

type Database = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

function parseRevisionNumber(quotationName: string | null | undefined, fallbackIndex: number): number {
  const match = (quotationName || "").match(/\bRev\s*(\d+)\b/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isInteger(parsed) && parsed >= 0) return parsed;
  }
  return fallbackIndex;
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export async function readBoqTenders(
  scope: BoqScope,
  docList: Array<{ id: string; number: string; current: { payload: { categoryId?: string } } }>,
  vendorList: Array<typeof vendors.$inferSelect>,
  database: Database = db,
): Promise<Record<string, BoqDocumentTenderSummary>> {
  const pvRows = await database
    .select()
    .from(projectVendors)
    .where(and(eq(projectVendors.projectId, scope.projectId), eq(projectVendors.orgId, scope.orgId)))
    .orderBy(asc(projectVendors.submittedAt), asc(projectVendors.id));

  const pvIds = pvRows.map(row => row.id);
  const fileRows = pvIds.length
    ? await database
        .select()
        .from(quoteFiles)
        .where(and(inArray(quoteFiles.projectVendorId, pvIds), eq(quoteFiles.orgId, scope.orgId)))
        .orderBy(asc(quoteFiles.uploadedAt))
    : [];

  const filesByPv = new Map<string, BoqTenderFile[]>();
  for (const file of fileRows) {
    const list = filesByPv.get(file.projectVendorId) ?? [];
    list.push({
      id: file.id,
      fileName: file.fileName,
      fileType: file.fileType,
      fileSize: toNumberOrNull(file.fileSize),
      quotedAmount: toNumberOrNull(file.quotedAmount),
      uploadedAt: file.uploadedAt instanceof Date ? file.uploadedAt.toISOString() : String(file.uploadedAt),
    });
    filesByPv.set(file.projectVendorId, list);
  }

  const vendorMap = new Map(vendorList.map(v => [v.id, v]));
  const result: Record<string, BoqDocumentTenderSummary> = {};

  for (const doc of docList) {
    const tag = boqTenderTag(doc.id);
    const docCategoryId = doc.current.payload.categoryId || "";
    const taggedRows = pvRows.filter(row => row.itemCategory === tag && row.vendorId);

    const byVendor = new Map<string, typeof pvRows>();
    for (const row of taggedRows) {
      if (!row.vendorId) continue;
      const list = byVendor.get(row.vendorId) ?? [];
      list.push(row);
      byVendor.set(row.vendorId, list);
    }

    const vendorSummaries: BoqTenderVendorSummary[] = [];
    for (const [vendorId, rows] of Array.from(byVendor.entries())) {
      const vendor = vendorMap.get(vendorId);
      if (!vendor) continue;

      const quotedRows = rows.filter(row => {
        const files = filesByPv.get(row.id) ?? [];
        return toNumberOrNull(row.quotationValue) !== null || files.length > 0 || Boolean(row.quotationFile);
      });

      const revisions: BoqTenderRevision[] = quotedRows
        .map((row, idx) => {
          const files = filesByPv.get(row.id) ?? [];
          const fileSum = files.reduce((sum, f) => sum + (f.quotedAmount ?? 0), 0);
          const quotedAmount = toNumberOrNull(row.quotationValue) ?? (fileSum > 0 ? fileSum : null);
          const revNum = parseRevisionNumber(row.quotationName, idx);
          return {
            projectVendorId: row.id,
            revisionNumber: revNum,
            label: `Rev ${revNum}`,
            quotationName: row.quotationName,
            quotedAmount,
            gstPercent: toNumberOrNull(row.gstPercent),
            dateOfQuotation: row.dateOfQuotation ?? null,
            status: row.status,
            isNegotiated: Boolean(row.isNegotiated),
            notes: row.notes ?? "",
            portalSubmittedAt: row.portalSubmittedAt instanceof Date ? row.portalSubmittedAt.toISOString() : row.portalSubmittedAt ? String(row.portalSubmittedAt) : null,
            submittedAt: row.submittedAt instanceof Date ? row.submittedAt.toISOString() : row.submittedAt ? String(row.submittedAt) : null,
            files,
          };
        })
        .sort((a, b) => a.revisionNumber - b.revisionNumber);

      const latestRevision = revisions.length ? revisions[revisions.length - 1] : null;
      const selectedRevision = revisions.find(rev => rev.status === "Selected") ?? null;

      vendorSummaries.push({
        vendorId,
        vendorName: vendor.name,
        vendorCategoryId: vendor.categoryId ?? null,
        vendorEmail: vendor.email ?? null,
        vendorPhone: vendor.phone ?? null,
        invitedOnly: revisions.length === 0,
        latestRevision,
        selectedRevision,
        revisions,
      });
    }

    vendorSummaries.sort((a, b) => {
      if (a.selectedRevision && !b.selectedRevision) return -1;
      if (!a.selectedRevision && b.selectedRevision) return 1;
      const aAmt = a.latestRevision?.quotedAmount;
      const bAmt = b.latestRevision?.quotedAmount;
      if (aAmt != null && bAmt != null) return aAmt - bAmt;
      if (aAmt != null) return -1;
      if (bAmt != null) return 1;
      return a.vendorName.localeCompare(b.vendorName);
    });

    const unlinkedQuotes: BoqUnlinkedQuote[] = pvRows
      .filter(row => {
        if (!row.vendorId) return false;
        if (row.itemCategory?.startsWith(BOQ_TENDER_TAG_PREFIX)) return false;
        const files = filesByPv.get(row.id) ?? [];
        const hasQuote = toNumberOrNull(row.quotationValue) !== null || files.length > 0 || Boolean(row.quotationFile);
        if (!hasQuote) return false;
        const vendor = vendorMap.get(row.vendorId);
        if (!vendor) return false;
        if (!docCategoryId) return true;
        return row.categoryId === docCategoryId || vendor.categoryId === docCategoryId;
      })
      .map(row => {
        const vendor = vendorMap.get(row.vendorId!)!;
        const files = filesByPv.get(row.id) ?? [];
        const fileSum = files.reduce((sum, f) => sum + (f.quotedAmount ?? 0), 0);
        return {
          projectVendorId: row.id,
          vendorId: vendor.id,
          vendorName: vendor.name,
          categoryId: row.categoryId ?? vendor.categoryId ?? null,
          quotationName: row.quotationName,
          quotedAmount: toNumberOrNull(row.quotationValue) ?? (fileSum > 0 ? fileSum : null),
          status: row.status,
          portalSubmittedAt: row.portalSubmittedAt instanceof Date ? row.portalSubmittedAt.toISOString() : row.portalSubmittedAt ? String(row.portalSubmittedAt) : null,
          submittedAt: row.submittedAt instanceof Date ? row.submittedAt.toISOString() : row.submittedAt ? String(row.submittedAt) : null,
          fileCount: files.length,
        };
      });

    const latestAmounts = vendorSummaries
      .map(v => v.latestRevision?.quotedAmount)
      .filter((n): n is number => n !== null && n !== undefined && n > 0);
    const selectedVendor = vendorSummaries.find(v => v.selectedRevision);

    result[doc.id] = {
      documentId: doc.id,
      vendors: vendorSummaries,
      unlinkedQuotes,
      invitedCount: vendorSummaries.length,
      quotedVendorCount: vendorSummaries.filter(v => !v.invitedOnly).length,
      lowestLatestAmount: latestAmounts.length ? Math.min(...latestAmounts) : null,
      selectedVendorId: selectedVendor?.vendorId ?? null,
      selectedProjectVendorId: selectedVendor?.selectedRevision?.projectVendorId ?? null,
      selectedAmount: selectedVendor?.selectedRevision?.quotedAmount ?? null,
    };
  }

  return result;
}

export async function createInlineBoqCategory(
  scope: BoqScope,
  input: { name: string; parentId?: string | null },
) {
  const name = input.name.trim();
  if (!name || name.length > 120) {
    throw new BoqError("Enter a category name between 1 and 120 characters.");
  }
  const parentId = input.parentId?.trim() || null;

  const existingRows = await db
    .select()
    .from(vendorCategories)
    .where(eq(vendorCategories.orgId, scope.orgId));

  if (parentId && !existingRows.some(cat => cat.id === parentId)) {
    throw new BoqError("Parent category not found in this workspace.", 404);
  }

  const duplicate = existingRows.find(
    cat => cat.name.trim().toLowerCase() === name.toLowerCase() && (cat.parentId ?? null) === parentId,
  );
  if (duplicate) {
    return duplicate;
  }

  const [created] = await db
    .insert(vendorCategories)
    .values({
      name,
      parentId,
      isActive: true,
      orgId: scope.orgId,
    })
    .returning();

  return created;
}

async function getScopedDocument(scope: BoqScope, documentId: string, database: Database = db) {
  const [doc] = await database
    .select()
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.orgId, scope.orgId), eq(documents.projectId, scope.projectId)));
  if (!doc) throw new BoqError("BOQ document not found in this project.", 404);
  return doc;
}

export async function linkVendorToBoq(scope: BoqScope, documentId: string, vendorId: string) {
  const doc = await getScopedDocument(scope, documentId);
  const [vendor] = await db
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, vendorId), eq(vendors.orgId, scope.orgId)));
  if (!vendor) throw new BoqError("Vendor not found in this workspace.", 404);

  const tag = boqTenderTag(doc.id);
  const existing = await db
    .select()
    .from(projectVendors)
    .where(and(
      eq(projectVendors.projectId, scope.projectId),
      eq(projectVendors.orgId, scope.orgId),
      eq(projectVendors.vendorId, vendorId),
      eq(projectVendors.itemCategory, tag),
    ))
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  let categoryName: string | null = null;
  if (vendor.categoryId) {
    const [cat] = await db
      .select({ name: vendorCategories.name })
      .from(vendorCategories)
      .where(and(eq(vendorCategories.id, vendor.categoryId), eq(vendorCategories.orgId, scope.orgId)));
    categoryName = cat?.name ?? null;
  }

  const [created] = await db
    .insert(projectVendors)
    .values({
      projectId: scope.projectId,
      vendorId: vendor.id,
      categoryId: vendor.categoryId ?? null,
      category: categoryName,
      quotationName: `${doc.number} · Invited`,
      quotationType: "item",
      itemCategory: tag,
      status: "Quoted",
      isNegotiated: false,
      orgId: scope.orgId,
    })
    .returning();

  return created;
}

export async function recordBoqQuoteRevision(
  scope: BoqScope,
  documentId: string,
  input: {
    vendorId: string;
    quotedAmount: number;
    gstPercent?: number | null;
    dateOfQuotation?: string | null;
    notes?: string;
    categoryId?: string | null;
  },
  file?: Express.Multer.File,
) {
  const doc = await getScopedDocument(scope, documentId);
  const [vendor] = await db
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, input.vendorId), eq(vendors.orgId, scope.orgId)));
  if (!vendor) throw new BoqError("Vendor not found in this workspace.", 404);

  if (!Number.isFinite(input.quotedAmount) || input.quotedAmount < 0) {
    throw new BoqError("Enter a valid quote amount.");
  }

  let storedPath: string | null = null;
  let safeFileName: string | null = null;
  let fileExt = "";
  if (file) {
    const directory = parseObjectPath(new ObjectStorageService().getPrivateObjectDir());
    safeFileName = path.basename(file.originalname).replace(/[\r\n"]/g, "_");
    fileExt = path.extname(safeFileName).replace(/^\./, "").toLowerCase() || "file";
    const key = `${directory.objectName}/boq-quotes/${scope.orgId}/${scope.projectId}/${randomUUID()}-${safeFileName}`;
    await objectStorageClient.bucket(directory.bucketName).file(key).save(file.buffer, {
      resumable: false,
      metadata: { contentType: file.mimetype || "application/octet-stream" },
    });
    storedPath = `/${directory.bucketName}/${key}`;
  }

  const tag = boqTenderTag(doc.id);
  const resolvedCategoryId = input.categoryId || vendor.categoryId || null;
  let categoryName: string | null = null;
  if (resolvedCategoryId) {
    const [cat] = await db
      .select({ name: vendorCategories.name })
      .from(vendorCategories)
      .where(and(eq(vendorCategories.id, resolvedCategoryId), eq(vendorCategories.orgId, scope.orgId)));
    categoryName = cat?.name ?? null;
  }

  const result = await db.transaction(async tx => {
    const existingRows = await tx
      .select()
      .from(projectVendors)
      .where(and(
        eq(projectVendors.projectId, scope.projectId),
        eq(projectVendors.orgId, scope.orgId),
        eq(projectVendors.vendorId, vendor.id),
        eq(projectVendors.itemCategory, tag),
      ))
      .orderBy(asc(projectVendors.submittedAt), asc(projectVendors.id));

    const existingIds = existingRows.map(r => r.id);
    const existingFiles = existingIds.length
      ? await tx.select({ pvId: quoteFiles.projectVendorId }).from(quoteFiles).where(inArray(quoteFiles.projectVendorId, existingIds))
      : [];
    const pvIdsWithFiles = new Set(existingFiles.map(f => f.pvId));

    const invitedPlaceholder =
      existingRows.length === 1 &&
      toNumberOrNull(existingRows[0].quotationValue) === null &&
      !existingRows[0].quotationFile &&
      !pvIdsWithFiles.has(existingRows[0].id)
        ? existingRows[0]
        : null;

    const quotedCount = existingRows.filter(
      r => toNumberOrNull(r.quotationValue) !== null || Boolean(r.quotationFile) || pvIdsWithFiles.has(r.id),
    ).length;

    const revNumber = invitedPlaceholder ? 0 : quotedCount;
    const quotationName = `${doc.number} · Rev ${revNumber}`;
    const todayDate = new Date().toISOString().slice(0, 10);
    const dateOfQuotation = input.dateOfQuotation || todayDate;
    const amountStr = input.quotedAmount.toFixed(2);
    const gstStr = input.gstPercent != null && Number.isFinite(input.gstPercent) ? input.gstPercent.toFixed(2) : null;

    let savedPv: typeof projectVendors.$inferSelect;
    if (invitedPlaceholder) {
      const [updated] = await tx
        .update(projectVendors)
        .set({
          categoryId: resolvedCategoryId,
          category: categoryName,
          quotationName,
          quotationValue: amountStr,
          gstPercent: gstStr,
          dateOfQuotation,
          notes: input.notes?.trim() || null,
          quotationFile: storedPath,
          isNegotiated: false,
          submittedAt: new Date(),
        })
        .where(eq(projectVendors.id, invitedPlaceholder.id))
        .returning();
      savedPv = updated;
    } else {
      const rootRow = existingRows[0] ?? null;
      const [inserted] = await tx
        .insert(projectVendors)
        .values({
          projectId: scope.projectId,
          vendorId: vendor.id,
          categoryId: resolvedCategoryId,
          category: categoryName,
          quotationName,
          quotationType: revNumber > 0 ? "option" : "item",
          parentQuotationId: revNumber > 0 && rootRow ? rootRow.id : null,
          itemCategory: tag,
          quotationFile: storedPath,
          quotationValue: amountStr,
          gstPercent: gstStr,
          dateOfQuotation,
          status: "Quoted",
          isNegotiated: revNumber > 0,
          notes: input.notes?.trim() || null,
          orgId: scope.orgId,
          submittedAt: new Date(),
        })
        .returning();
      savedPv = inserted;
    }

    let savedFile: typeof quoteFiles.$inferSelect | null = null;
    if (storedPath && safeFileName && file) {
      const [fileRec] = await tx
        .insert(quoteFiles)
        .values({
          projectVendorId: savedPv.id,
          fileName: safeFileName,
          filePath: storedPath,
          fileType: fileExt,
          fileSize: String(file.size),
          orgId: scope.orgId,
          quotedAmount: amountStr,
          displayName: quotationName,
        })
        .returning();
      savedFile = fileRec;
    }

    return { projectVendor: savedPv, revisionNumber: revNumber, file: savedFile, quotationName };
  });

  try {
    await db.insert(activityLog).values({
      orgId: scope.orgId,
      userId: scope.userId,
      userName: scope.userName,
      userEmail: scope.userEmail || "",
      projectId: scope.projectId,
      activityType: "quote_file",
      fileName: safeFileName || result.quotationName,
      filePath: storedPath,
      description: `Recorded ${result.quotationName} for ${vendor.name} (₹${Math.round(input.quotedAmount).toLocaleString("en-IN")})`,
      metadata: {
        documentId: doc.id,
        boqNumber: doc.number,
        vendorId: vendor.id,
        projectVendorId: result.projectVendor.id,
        revisionNumber: result.revisionNumber,
      },
    });
  } catch {
    // Non-fatal: activity log should not block quote recording
  }

  return { projectVendor: result.projectVendor, revisionNumber: result.revisionNumber, file: result.file };
}

export async function linkExistingQuoteToBoq(scope: BoqScope, documentId: string, projectVendorId: string) {
  const doc = await getScopedDocument(scope, documentId);
  const [pv] = await db
    .select()
    .from(projectVendors)
    .where(and(
      eq(projectVendors.id, projectVendorId),
      eq(projectVendors.projectId, scope.projectId),
      eq(projectVendors.orgId, scope.orgId),
    ));
  if (!pv) throw new BoqError("Quotation not found in this project.", 404);
  if (pv.itemCategory?.startsWith(BOQ_TENDER_TAG_PREFIX) && pv.itemCategory !== boqTenderTag(doc.id)) {
    throw new BoqError("This quotation is already linked to another BOQ.", 409);
  }

  const [updated] = await db
    .update(projectVendors)
    .set({ itemCategory: boqTenderTag(doc.id) })
    .where(eq(projectVendors.id, pv.id))
    .returning();
  return updated;
}

export async function selectBoqQuoteForProjectCost(
  scope: BoqScope,
  documentId: string,
  projectVendorId: string,
  selected: boolean,
) {
  const doc = await getScopedDocument(scope, documentId);
  const tag = boqTenderTag(doc.id);

  const { updated, vendorName } = await db.transaction(async tx => {
    const [target] = await tx
      .select()
      .from(projectVendors)
      .where(and(
        eq(projectVendors.id, projectVendorId),
        eq(projectVendors.projectId, scope.projectId),
        eq(projectVendors.orgId, scope.orgId),
        eq(projectVendors.itemCategory, tag),
      ));
    if (!target) throw new BoqError("Quote revision not found for this BOQ.", 404);

    if (selected) {
      const files = await tx.select().from(quoteFiles).where(eq(quoteFiles.projectVendorId, target.id));
      const fileTotal = files.reduce((sum, f) => sum + (toNumberOrNull(f.quotedAmount) ?? 0), 0);
      const effectiveAmount = toNumberOrNull(target.quotationValue) ?? fileTotal;
      if (!effectiveAmount || effectiveAmount <= 0) {
        throw new BoqError("Record a positive quote amount before selecting this revision for Project Cost.");
      }

      // Deselect any previously selected revision for this same BOQ so Project Cost never double-counts
      await tx
        .update(projectVendors)
        .set({ status: "Quoted" })
        .where(and(
          eq(projectVendors.projectId, scope.projectId),
          eq(projectVendors.orgId, scope.orgId),
          eq(projectVendors.itemCategory, tag),
          eq(projectVendors.status, "Selected"),
        ));
    }

    const [saved] = await tx
      .update(projectVendors)
      .set({ status: selected ? "Selected" : "Quoted" })
      .where(eq(projectVendors.id, target.id))
      .returning();

    const [vendor] = target.vendorId
      ? await tx.select({ name: vendors.name }).from(vendors).where(eq(vendors.id, target.vendorId))
      : [];

    return { updated: saved, vendorName: vendor?.name ?? null };
  });

  try {
    await db.insert(activityLog).values({
      orgId: scope.orgId,
      userId: scope.userId,
      userName: scope.userName,
      userEmail: scope.userEmail || "",
      projectId: scope.projectId,
      activityType: "quote_file",
      fileName: updated.quotationName,
      filePath: updated.quotationFile ?? null,
      description: selected
        ? `Selected ${updated.quotationName}${vendorName ? ` (${vendorName})` : ""} for Project Cost`
        : `Deselected ${updated.quotationName}${vendorName ? ` (${vendorName})` : ""} from Project Cost`,
      metadata: {
        documentId: doc.id,
        boqNumber: doc.number,
        vendorId: updated.vendorId ?? null,
        projectVendorId: updated.id,
        selected,
      },
    });
  } catch {
    // Non-fatal: activity log should not block quote selection
  }

  return updated;
}

export async function getScopedQuoteFile(scope: BoqScope, fileId: string) {
  const [row] = await db
    .select({
      file: quoteFiles,
      pvProjectId: projectVendors.projectId,
      pvOrgId: projectVendors.orgId,
    })
    .from(quoteFiles)
    .innerJoin(projectVendors, eq(projectVendors.id, quoteFiles.projectVendorId))
    .where(and(
      eq(quoteFiles.id, fileId),
      eq(projectVendors.projectId, scope.projectId),
      eq(projectVendors.orgId, scope.orgId),
    ));
  if (!row) throw new BoqError("Quote file not found.", 404);
  return row.file;
}
