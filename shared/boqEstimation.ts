import { z } from "zod";

// Shared rollout gate keeps navigation, page routing and API availability in sync.
export const BOQ_ESTIMATION_READY = true;

const amount = z.number().finite().min(0).max(1_000_000_000);
const text = z.string().max(8000);
export const boqQuoteSchema = z.object({
  quoteId: z.string(), quoteItemId: z.string().nullable(),
  vendorId: z.string(), vendorName: text, reference: text,
  description: text, specifications: text.default(""),
  itemNumber: z.string().max(100).default(""),
  unit: z.string().max(80), quantity: amount.nullable(),
  rate: amount, gstPercent: z.number().min(0).max(100).nullable(),
  lumpSum: z.boolean().default(false),
  priceBasis: z.enum(["exclusive", "inclusive", "unconfirmed"]).default("exclusive"),
  technicallyCompliant: z.boolean().default(false),
  differencesAccepted: z.boolean().default(false),
});
export const boqLineSchema = z.object({
  id: z.string().min(1).max(100),
  itemNumber: z.string().max(100).default(""),
  description: text.min(1), specifications: text.default(""), brand: text.default(""),
  room: z.string().max(200).default(""),
  categoryId: z.string().max(100).default(""), subcategoryId: z.string().max(100).default(""),
  unit: z.string().max(80).default(""), quantity: amount.nullable().default(null),
  kind: z.enum(["item", "lump_sum"]).default("item"),
  costType: z.enum(["material", "labour", "transport", "other"]).default("material"),
  designerRate: amount.nullable().default(null),
  manualRate: amount.nullable().default(null),
  rateSource: z.enum(["none", "designer", "lowest", "average", "preferred", "manual"]).default("none"),
  preferredVendorId: z.string().default(""),
  preferredQuoteKey: z.string().max(300).default(""),
  gstPercent: z.number().min(0).max(100).nullable().default(null),
  discountPercent: z.number().min(0).max(100).default(0),
  discountAmount: amount.default(0),
  quotes: z.array(boqQuoteSchema).max(100).default([]),
  remarks: text.default(""),
});
export const boqDocumentInputSchema = z.object({
  id: z.string().optional(), expectedRevision: z.number().int().min(1).optional(),
  number: z.string().trim().min(1).max(100), title: z.string().trim().min(1).max(300),
  status: z.enum(["draft", "review", "approved", "archived"]).default("draft"),
  categoryId: z.string().default(""), subcategoryId: z.string().default(""),
  room: z.string().max(200).default(""), sourceToken: z.string().optional(),
  items: z.array(boqLineSchema).min(1).max(1000),
});
export const boqSettingsSchema = z.object({
  budget: amount.nullable().default(null),
  contingencyPercent: z.number().min(0).max(100).default(0),
  charges: z.array(z.object({
    id: z.string(), label: z.string().min(1).max(200),
    type: z.enum(["material", "labour", "transport", "other", "discount"]),
    amount, gstPercent: z.number().min(0).max(100).default(0),
  })).max(100).default([]),
  expectedVersion: z.number().int().min(0).optional(),
}).refine(value => new Set(value.charges.map(charge => charge.id)).size === value.charges.length,
  { message: "Each additional charge must have a distinct ID.", path: ["charges"] });
export type BoqLine = z.infer<typeof boqLineSchema>;
export type BoqQuote = z.infer<typeof boqQuoteSchema>;
export type BoqDocumentInput = z.infer<typeof boqDocumentInputSchema>;
export function boqPayloadSignature(payload: BoqDocumentInput): string {
  const { id: _id, expectedRevision: _revision, ...content } = payload;
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]));
    }
    return value;
  };
  // JSONB does not retain insertion order. Serialization order is not an edit.
  return JSON.stringify(canonical(content));
}
export type BoqSettings = z.infer<typeof boqSettingsSchema>;
export type BoqRevision = {
  id: string; documentId: string; revision: number; authorId: string;
  authorName: string; createdAt: string; payload: BoqDocumentInput;
};
export type BoqDocumentView = {
  id: string; projectId: string; number: string; title: string; status: string;
  currentRevision: number; sourceName: string | null; current: BoqRevision;
  initial?: BoqRevision;
};
export function newBoqLine(): BoqLine {
  return boqLineSchema.parse({ id: crypto.randomUUID(), description: "New item" });
}
export function normalizedBoqUnit(unit: string) {
  const value = unit.toLowerCase().replace(/[\s.²]/g, match => match === "²" ? "2" : "");
  return ({ sqft: "ft2", sft: "ft2", sqm: "m2", nos: "each", no: "each", pcs: "each", pc: "each", ls: "lot", lumpsum: "lot" } as Record<string, string>)[value] ?? value;
}
export function comparableBoqQuote(line: BoqLine, quote: BoqQuote) {
  if (!quote.technicallyCompliant || !quote.differencesAccepted) return false;
  if (quote.lumpSum) return line.kind === "lump_sum" && line.quantity === 1 &&
    quote.priceBasis !== "unconfirmed" && (quote.priceBasis !== "inclusive" || line.gstPercent !== null);
  return line.kind === "item" && !!line.unit && normalizedBoqUnit(line.unit) === normalizedBoqUnit(quote.unit);
}
function preferredOffer(line: BoqLine, quotes: BoqQuote[]) {
  const matches = quotes.filter(quote => quote.vendorId === line.preferredVendorId &&
    (!line.preferredQuoteKey || `${quote.quoteId}:${quote.quoteItemId ?? ""}` === line.preferredQuoteKey));
  // A vendor alone is not sufficient when they supplied several quotations.
  return matches.length === 1 ? matches[0] : null;
}
export function selectedBoqRate(line: BoqLine): number | null {
  if (line.rateSource === "manual") return line.manualRate;
  if (line.rateSource === "designer") return line.designerRate;
  const valid = line.quotes.filter(quote => comparableBoqQuote(line, quote));
  const rate = (quote: BoqQuote) => quote.lumpSum && quote.priceBasis === "inclusive"
    ? quote.rate / (1 + (line.gstPercent ?? 0) / 100) : quote.rate;
  if (line.rateSource === "lowest" && valid.length) return Math.min(...valid.map(rate));
  if (line.rateSource === "average" && valid.length) return valid.reduce((sum, quote) => sum + rate(quote), 0) / valid.length;
  if (line.rateSource === "preferred") {
    const quote = preferredOffer(line, valid);
    return quote ? rate(quote) : null;
  }
  return null;
}
export function selectedBoqQuotes(line: BoqLine): BoqQuote[] {
  const valid = line.quotes.filter(quote => comparableBoqQuote(line, quote));
  if (line.rateSource === "preferred") {
    const selected = preferredOffer(line, valid);
    return selected ? [selected] : [];
  }
  if (line.rateSource === "average") return valid;
  if (line.rateSource === "lowest") {
    const rate = selectedBoqRate(line);
    return valid.filter(quote => {
      const effective = quote.lumpSum && quote.priceBasis === "inclusive"
        ? quote.rate / (1 + (line.gstPercent ?? 0) / 100) : quote.rate;
      return effective === rate;
    });
  }
  return [];
}
function cents(value: number) {
  const result = Math.round((value + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(result)) throw new Error("Amount exceeds the supported calculation range.");
  return result;
}
export function calculateBoqLine(line: BoqLine) {
  const rate = selectedBoqRate(line);
  const priced = rate !== null && line.quantity !== null;
  const gross = priced ? cents(line.quantity! * rate!) : 0;
  const discount = Math.min(gross, cents(gross / 100 * line.discountPercent / 100) + cents(line.discountAmount));
  const basic = gross - discount;
  const gst = cents(basic / 100 * (line.gstPercent ?? 0) / 100);
  const quotationBased = priced && ["lowest", "average", "preferred"].includes(line.rateSource);
  return { rate, priced, quotationBased, basic: basic / 100, gst: gst / 100, total: (basic + gst) / 100 };
}
export function calculateBoqEstimate(documents: Array<{ id: string; status: string; items: BoqLine[]; originalItems?: BoqLine[] }>, settings: BoqSettings) {
  const rows = documents.filter(doc => doc.status !== "archived").flatMap(doc =>
    doc.items.map(line => ({ documentId: doc.id, ...line, calculated: calculateBoqLine(line) })));
  let basic = 0, gst = 0, confirmed = 0, provisional = 0, awaiting = 0, baseline = 0, coveredBaseline = 0;
  const designer = documents.filter(doc => doc.status !== "archived").flatMap(doc => doc.originalItems ?? doc.items)
    .reduce((sum, line) => sum + cents(calculateBoqLine({ ...line, rateSource: "designer" }).total), 0);
  let quoteCount = 0, unpricedCount = 0, unvaluedCount = 0;
  const warnings: string[] = [];
  const costTypes: Record<string, number> = { material: 0, labour: 0, transport: 0, other: 0, discount: 0 };
  const seenLumpSums = new Set<string>();
  const groups = { category: {} as Record<string, number>, room: {} as Record<string, number> };
  for (const line of rows) {
    const result = line.calculated;
    const original = calculateBoqLine({ ...line, rateSource: "designer" });
    basic += cents(result.basic); gst += cents(result.gst);
    costTypes[line.costType] += cents(result.basic);
    const hasQuotation = line.quotes.some(quote => comparableBoqQuote(line, quote));
    if (hasQuotation) quoteCount++;
    if (!result.priced) unpricedCount++;
    if (result.quotationBased) confirmed += cents(result.total);
    else provisional += cents(result.total);
    if (!hasQuotation) awaiting += cents(original.total);
    const valuation = original.priced ? original.total : result.priced ? result.total : null;
    if (valuation === null) unvaluedCount++;
    else { baseline += cents(valuation); if (hasQuotation) coveredBaseline += cents(valuation); }
    if (line.gstPercent === null) warnings.push(`${line.itemNumber || line.description}: GST not specified.`);
    if (line.quantity === null) warnings.push(`${line.itemNumber || line.description}: quantity not specified.`);
    if (result.rate === null && line.rateSource !== "none") warnings.push(`${line.description}: selected rate is unavailable or not technically reviewed.`);
    if (result.quotationBased && line.kind === "lump_sum") {
      const quotes = selectedBoqQuotes(line);
      for (const quote of quotes) {
        const key = quote.quoteId;
        if (seenLumpSums.has(key)) throw new Error("A lump-sum quotation cannot be counted against multiple BOQ lines.");
        seenLumpSums.add(key);
      }
    }
    const category = line.subcategoryId || line.categoryId || "Uncategorised";
    groups.category[category] = (groups.category[category] ?? 0) + cents(result.total);
    groups.room[line.room || "Unspecified"] = (groups.room[line.room || "Unspecified"] ?? 0) + cents(result.total);
  }
  let extra = 0, extraGst = 0;
  for (const charge of settings.charges) {
    const value = cents(charge.amount);
    const sign = charge.type === "discount" ? -1 : 1;
    costTypes[charge.type] += value * sign;
    extra += value * sign;
    extraGst += cents(charge.amount * charge.gstPercent / 100) * sign;
  }
  const subtotal = basic + gst + extra + extraGst;
  if (subtotal < 0) throw new Error("Project discounts cannot exceed the project estimate.");
  const contingency = cents(subtotal / 100 * settings.contingencyPercent / 100);
  const total = subtotal + contingency;
  if (!Number.isSafeInteger(total)) throw new Error("Project total exceeds the supported calculation range.");
  return {
    rows, budget: settings.budget, designerEstimate: designer / 100,
    quotationEstimate: confirmed / 100, provisional: provisional / 100, awaitingQuotations: awaiting / 100,
    basic: basic / 100, gst: (gst + extraGst) / 100, charges: extra / 100,
    contingency: contingency / 100, total: total / 100,
    variance: settings.budget === null ? null : (total - cents(settings.budget)) / 100,
    itemCount: rows.length, quotationItemCount: quoteCount, unpricedCount, unvaluedCount,
    coverageByCount: rows.length ? quoteCount / rows.length * 100 : 0,
    coverageByValue: baseline ? coveredBaseline / baseline * 100 : null,
    groups: Object.fromEntries(Object.entries(groups).map(([kind, values]) => [kind,
      Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value / 100]))])),
    costTypes: Object.fromEntries(Object.entries(costTypes).map(([key, value]) => [key, value / 100])),
    warnings,
  };
}
export type BoqSummary = ReturnType<typeof calculateBoqEstimate>;
