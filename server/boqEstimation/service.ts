import { and, eq, inArray, asc, or } from "drizzle-orm";
import { db } from "../db";
import { projects, vendors, vendorCategories, projectVendors, boq,
  projectBoqDocuments as documents, projectBoqRevisions as revisions,
  projectBoqSettings as settingsTable, projectBoqSnapshots as snapshots } from "@shared/schema";
import { boqDocumentInputSchema, boqSettingsSchema, calculateBoqEstimate,
  comparableBoqQuote, normalizedBoqUnit, selectedBoqRate,
  type BoqDocumentInput, type BoqDocumentView, type BoqQuote, type BoqLine } from "@shared/boqEstimation";
import { readBoqTenders } from "./tendering";

type Database = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
export class BoqError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export type BoqScope = { orgId: string; projectId: string; userId: string; userName: string; userEmail?: string; role?: string };
const scopeWhere = (table: { orgId: any; projectId: any }, scope: BoqScope) =>
  and(eq(table.orgId, scope.orgId), eq(table.projectId, scope.projectId));

async function lockProject(tx: Database, scope: BoqScope) {
  const [project] = await tx.select().from(projects)
    .where(and(eq(projects.id, scope.projectId), eq(projects.orgId, scope.orgId))).for("update");
  if (!project) throw new BoqError("Project not found.", 404);
}
export async function readBoqWorkspace(scope: BoqScope, database: Database = db) {
  const [project] = await database.select().from(projects)
    .where(and(eq(projects.id, scope.projectId), eq(projects.orgId, scope.orgId)));
  if (!project) throw new BoqError("Project not found.", 404);
  const [docs, revisionRows, settingRows, categoryRows, vendorRows, snapshotRows, quoteRows] = await Promise.all([
    database.select().from(documents).where(scopeWhere(documents, scope)).orderBy(asc(documents.number)),
    database.select({ revision: revisions }).from(revisions).innerJoin(documents, eq(documents.id, revisions.documentId))
      .where(and(scopeWhere(documents, scope), or(eq(revisions.revision, 1), eq(revisions.revision, documents.currentRevision)))),
    database.select().from(settingsTable).where(scopeWhere(settingsTable, scope)),
    database.select().from(vendorCategories).where(eq(vendorCategories.orgId, scope.orgId)),
    database.select().from(vendors).where(eq(vendors.orgId, scope.orgId)),
    database.select().from(snapshots).where(scopeWhere(snapshots, scope)).orderBy(asc(snapshots.createdAt)),
    database.select({ quote: projectVendors, vendor: vendors, item: boq }).from(projectVendors)
      .innerJoin(vendors, eq(vendors.id, projectVendors.vendorId))
      .leftJoin(boq, eq(boq.projectVendorId, projectVendors.id))
      .where(and(eq(projectVendors.projectId, scope.projectId), eq(vendors.orgId, scope.orgId))),
  ]);
  const currentDocuments = docs.map(doc => {
    const current = revisionRows.find(row => row.revision.documentId === doc.id && row.revision.revision === doc.currentRevision)?.revision;
    if (!current) throw new BoqError("A BOQ revision is missing. Please contact the workspace administrator.", 500);
    const first = revisionRows.find(row => row.revision.documentId === doc.id && row.revision.revision === 1)?.revision;
    return { ...doc, current: { ...current, payload: boqDocumentInputSchema.parse(current.payload) },
      initial: first ? { ...first, payload: boqDocumentInputSchema.parse(first.payload) } : undefined };
  });
  const settings = boqSettingsSchema.parse(settingRows[0]?.settings ?? {});
  const quotations: BoqQuote[] = quoteRows.flatMap(({ quote, vendor, item }) => {
    const rate = item ? Number(item.unitRate) : quote.quotationValue === null ? null : Number(quote.quotationValue);
    if (rate === null || !Number.isFinite(rate) || rate < 0) return [];
    return [{
      quoteId: quote.id, quoteItemId: item?.id ?? null,
      vendorId: vendor.id, vendorName: vendor.name, reference: quote.quotationName,
      description: item?.itemDescription ?? quote.quotationName,
      itemNumber: item?.itemCode ?? "",
      specifications: item?.specifications ?? "",
      unit: item?.unit ?? "lot", quantity: item ? Number(item.quantity) : 1,
      rate, gstPercent: quote.gstPercent === null ? null : Number(quote.gstPercent),
      lumpSum: !item, technicallyCompliant: false, differencesAccepted: false,
      priceBasis: item ? "exclusive" : "unconfirmed",
    }];
  });
  const suggestedMatches = currentDocuments.filter(doc => doc.status !== "archived").flatMap(doc => {
    const linked = new Set(doc.current.payload.items.flatMap(item => item.quotes.map(quote => quote.quoteId)));
    const proposed = proposeBoqMatches(doc.current.payload.items, quotations.filter(quote => !linked.has(quote.quoteId)));
    const byQuote = new Map<string, number>();
    for (const match of proposed.proposals) byQuote.set(match.quote.quoteId, Math.max(byQuote.get(match.quote.quoteId) ?? 0, match.score));
    return Array.from(byQuote, ([quoteId, score]) => ({ documentId: doc.id, quoteId, score }));
  });
  const tenders = await readBoqTenders(scope, currentDocuments, vendorRows, database);
  return {
    project, documents: currentDocuments, categories: categoryRows, vendors: vendorRows,
    quotations, suggestedMatches, settings, settingsVersion: settingRows[0]?.version ?? 0,
    canSendRfq: scope.role === "admin" || scope.role === "designer",
    snapshots: snapshotRows,
    tenders,
    summary: calculateBoqEstimate(currentDocuments.map(doc => ({
      id: doc.id, status: doc.status, items: doc.current.payload.items, originalItems: doc.initial?.payload.items,
    })), settings),
  };
}
export function quoteKey(quote: Pick<BoqQuote, "quoteId" | "quoteItemId">) {
  return `${quote.quoteId}:${quote.quoteItemId ?? "lump"}`;
}
function validateItems(input: BoqDocumentInput, workspace: Awaited<ReturnType<typeof readBoqWorkspace>>) {
  const categoryMap = new Map(workspace.categories.map(category => [category.id, category]));
  for (const id of [input.categoryId, input.subcategoryId]) {
    if (id && !categoryMap.has(id)) throw new BoqError("Choose a category from this workspace's category master.");
  }
  if (input.subcategoryId && categoryMap.get(input.subcategoryId)?.parentId !== input.categoryId) {
    throw new BoqError("The BOQ subcategory must belong to its selected category.");
  }
  const ids = new Set<string>();
  const quoteMap = new Map(workspace.quotations.map(quote => [quoteKey(quote), quote]));
  for (const line of input.items) {
    if (ids.has(line.id)) throw new BoqError("Duplicate BOQ item IDs are not allowed.");
    ids.add(line.id);
    if (!line.categoryId) line.categoryId = input.categoryId;
    if (!line.room) line.room = input.room;
    for (const id of [line.categoryId, line.subcategoryId]) {
      if (id && !categoryMap.has(id)) throw new BoqError(`Invalid category for ${line.description}.`);
    }
    if (line.subcategoryId && categoryMap.get(line.subcategoryId)?.parentId !== line.categoryId) {
      throw new BoqError(`Subcategory does not belong to the category for ${line.description}.`);
    }
    const seenQuotes = new Set<string>();
    line.quotes = line.quotes.map(quote => {
      const key = quoteKey(quote);
      if (seenQuotes.has(key)) throw new BoqError("The same quotation item cannot be mapped twice to one BOQ item.");
      seenQuotes.add(key);
      const actual = quoteMap.get(key);
      if (!actual) throw new BoqError("A mapped quotation is unavailable in this project. Refresh and review the mapping.", 409);
      // Rates and vendor identities always come from the existing quotation store.
      if (quote.rate !== actual.rate || quote.unit !== actual.unit || quote.vendorId !== actual.vendorId ||
          quote.quantity !== actual.quantity || quote.specifications !== actual.specifications ||
          quote.description !== actual.description || quote.gstPercent !== actual.gstPercent || quote.lumpSum !== actual.lumpSum) {
        throw new BoqError("A quotation changed since review. Refresh and confirm its current rate and specification.", 409);
      }
      return { ...actual, technicallyCompliant: quote.technicallyCompliant, differencesAccepted: quote.differencesAccepted,
        priceBasis: actual.lumpSum ? quote.priceBasis : "exclusive" };
    });
    if (line.kind === "lump_sum" && line.quantity !== 1) {
      throw new BoqError(`Lump-sum item "${line.description}" must have an explicitly approved quantity of 1.`);
    }
    if (["lowest", "average", "preferred"].includes(line.rateSource) && selectedBoqRate(line) === null) {
      throw new BoqError(`Confirm a technically compliant, unit-compatible quotation for "${line.description}" before selecting its rate.`);
    }
    if (input.status === "approved" && (line.quantity === null || !line.unit)) {
      throw new BoqError(`Confirm quantity and unit for "${line.description}" before approving this BOQ.`);
    }
  }
}
export async function saveBoqDocument(scope: BoqScope, body: unknown, source?: { path: string; name: string; size?: number }) {
  const input = boqDocumentInputSchema.parse(body);
  input.number = input.number.toUpperCase();
  delete input.sourceToken;
  return db.transaction(async tx => {
    await lockProject(tx, scope);
    const workspace = await readBoqWorkspace(scope, tx);
    const existing = input.id ? workspace.documents.find(doc => doc.id === input.id) : undefined;
    if (input.id && !existing) throw new BoqError("BOQ not found in this project.", 404);
    if (existing && existing.currentRevision !== input.expectedRevision) throw new BoqError("This BOQ was revised by another user. Refresh before saving.", 409);
    if (workspace.documents.some(doc => doc.id !== input.id && doc.number === input.number)) throw new BoqError("This BOQ number already exists in the project.", 409);
    if (existing && source) throw new BoqError("Keep the original BOQ source unchanged. Upload a new BOQ number for a separate source document.");
    validateItems(input, workspace);
    const revision = existing ? existing.currentRevision + 1 : 1;
    const changes = { number: input.number, title: input.title, status: input.status, currentRevision: revision };
    const [document] = existing
      ? await tx.update(documents).set(changes).where(and(scopeWhere(documents, scope), eq(documents.id, existing.id))).returning()
      : await tx.insert(documents).values({
          ...changes, projectId: scope.projectId, orgId: scope.orgId, sourcePath: source?.path, sourceName: source?.name, sourceSize: source?.size ?? 0,
        }).returning();
    // Compute the full current estimate now, so invalid lump sums/overflow roll back.
    calculateBoqEstimate([
      ...workspace.documents.filter(doc => doc.id !== document.id).map(doc => ({
        id: doc.id, status: doc.status, items: doc.current.payload.items,
      })),
      { id: document.id, status: document.status, items: input.items },
    ], workspace.settings);
    const [current] = await tx.insert(revisions).values({
      documentId: document.id, revision, authorId: scope.userId, authorName: scope.userName, payload: input,
    }).returning();
    return { ...document, current };
  });
}
export async function saveBoqSettings(scope: BoqScope, body: unknown) {
  const { expectedVersion, ...settings } = boqSettingsSchema.parse(body);
  return db.transaction(async tx => {
    await lockProject(tx, scope);
    const workspace = await readBoqWorkspace(scope, tx);
    if (expectedVersion !== workspace.settingsVersion) throw new BoqError("Estimate settings changed. Refresh before saving.", 409);
    calculateBoqEstimate(workspace.documents.map(doc => ({ id: doc.id, status: doc.status, items: doc.current.payload.items })), settings);
    await tx.insert(settingsTable).values({ projectId: scope.projectId, orgId: scope.orgId, version: workspace.settingsVersion + 1, settings })
      .onConflictDoUpdate({ target: settingsTable.projectId, set: { settings, version: workspace.settingsVersion + 1 } });
    return settings;
  });
}
export async function createBoqSnapshot(scope: BoqScope, title: string, expected: {
  settingsVersion: number; revisions: Record<string, number>;
}) {
  return db.transaction(async tx => {
    await lockProject(tx, scope);
    const workspace = await readBoqWorkspace(scope, tx);
    const current = Object.fromEntries(workspace.documents.map(doc => [doc.id, doc.currentRevision]));
    if (workspace.settingsVersion !== expected.settingsVersion ||
        Object.keys(current).length !== Object.keys(expected.revisions).length ||
        Object.entries(current).some(([id, revision]) => expected.revisions[id] !== revision)) {
      throw new BoqError("The estimate changed since you reviewed it. Refresh before approving a snapshot.", 409);
    }
    const [snapshot] = await tx.insert(snapshots).values({
      orgId: scope.orgId, projectId: scope.projectId, title,
      authorId: scope.userId, authorName: scope.userName,
      payload: {
        summary: workspace.summary, settings: workspace.settings,
        documents: workspace.documents, categories: workspace.categories, approvedAt: new Date().toISOString(),
      },
    }).returning();
    return snapshot;
  });
}
export async function getBoqRevisions(scope: BoqScope, id: string) {
  return db.select({ revision: revisions }).from(revisions).innerJoin(documents, eq(documents.id, revisions.documentId))
    .where(and(scopeWhere(documents, scope), eq(documents.id, id))).orderBy(asc(revisions.revision))
    .then(rows => rows.map(row => row.revision));
}
const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? []);
export function proposeBoqMatches(items: BoqLine[], candidates: BoqQuote[]) {
  const matched = new Set<string>();
  const proposals: Array<{ lineId: string; quote: BoqQuote; score: number; warnings: string[] }> = [];
  for (const line of items) {
    const ranked = candidates.map(quote => {
      const left = words(`${line.description} ${line.specifications}`);
      const right = words(`${quote.description} ${quote.specifications}`);
      const intersection = Array.from(left).filter(word => right.has(word)).length;
      const textScore = left.size + right.size ? 2 * intersection / (left.size + right.size) : 0;
      const sameNumber = !!line.itemNumber && line.itemNumber.toLowerCase() === quote.itemNumber.toLowerCase();
      const score = sameNumber ? Math.max(0.65, textScore) : textScore;
      const warnings: string[] = [];
      if (normalizedBoqUnit(line.unit) !== normalizedBoqUnit(quote.unit)) warnings.push("Unit discrepancy: incompatible units cannot be selected.");
      if (line.quantity !== quote.quantity) warnings.push("Quantity differs: approved BOQ quantity will be retained.");
      if (line.specifications.trim().toLowerCase() !== quote.specifications.trim().toLowerCase()) warnings.push("Specification difference: technical review required.");
      if (quote.lumpSum) warnings.push("Lump-sum quote: confirm scope and GST basis; do not distribute it across items.");
      return { lineId: line.id, quote, score, warnings };
    }).filter(match => match.score >= 0.25).sort((a, b) => b.score - a.score);
    const perQuote = new Set<string>();
    for (const match of ranked) {
      if (perQuote.has(match.quote.quoteId)) continue;
      perQuote.add(match.quote.quoteId); matched.add(quoteKey(match.quote)); proposals.push(match);
    }
  }
  return { proposals, unmatched: candidates.filter(quote => !matched.has(quoteKey(quote))) };
}
