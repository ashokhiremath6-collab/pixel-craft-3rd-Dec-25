import { describe, expect, it } from "vitest";
import { boqLineSchema, boqQuoteSchema, boqSettingsSchema, boqPayloadSignature, calculateBoqLine,
  calculateBoqEstimate, comparableBoqQuote, selectedBoqRate } from "../shared/boqEstimation";
import { buildBoqReport, renderBoqExport } from "../server/boqEstimation/exports";
import ExcelJS from "exceljs";

const line = (overrides: Record<string, unknown> = {}) => boqLineSchema.parse({
  id: "one", description: "Oak cabinet", quantity: 10, unit: "each", designerRate: 100, gstPercent: 18,
  rateSource: "designer", ...overrides,
});
const quote = (overrides: Record<string, unknown> = {}) => boqQuoteSchema.parse({
  quoteId: "quote", quoteItemId: "item", vendorId: "vendor", vendorName: "Vendor", reference: "Main quote",
  description: "Oak cabinet", unit: "each", quantity: 5, rate: 80, gstPercent: 18,
  technicallyCompliant: true, differencesAccepted: true, ...overrides,
});
const settings = boqSettingsSchema.parse({});
describe("BOQ financial calculation rules", () => {
  it("does not mistake JSONB property ordering for unsaved edits", () => {
    const payload = { number: "BOQ-1", title: "Cabinet", items: [{ description: "Cabinet", quantity: 10 }] } as any;
    const returned = { expectedRevision: 2, items: [{ quantity: 10, description: "Cabinet" }],
      title: "Cabinet", id: "doc", number: "BOQ-1" } as any;
    expect(boqPayloadSignature(payload)).toBe(boqPayloadSignature(returned));
    returned.items[0].quantity = 12;
    expect(boqPayloadSignature(payload)).not.toBe(boqPayloadSignature(returned));
  });
  it("requires an exact preferred quotation when a vendor has several offers", () => {
    const quotes = [quote({ quoteId: "first", rate: 90 }), quote({ quoteId: "revised", rate: 70 })];
    const ambiguous = line({ rateSource: "preferred", preferredVendorId: "vendor", quotes });
    expect(selectedBoqRate(ambiguous)).toBeNull();
    expect(selectedBoqRate({ ...ambiguous, preferredQuoteKey: "revised:item" })).toBe(70);
  });
  it("does not count unselected lump-sum alternatives as committed estimation costs", () => {
    const shared = quote({ quoteId: "shared", quoteItemId: null, unit: "lot", rate: 500, lumpSum: true });
    const first = line({ kind: "lump_sum", unit: "lot", quantity: 1, rateSource: "preferred",
      preferredVendorId: "vendor", preferredQuoteKey: "shared:", quotes: [shared] });
    const second = line({ id: "two", kind: "lump_sum", unit: "lot", quantity: 1, rateSource: "preferred",
      preferredVendorId: "other", quotes: [shared, quote({ quoteId: "other", vendorId: "other",
        quoteItemId: null, unit: "lot", rate: 300, lumpSum: true })] });
    expect(calculateBoqEstimate([{ id: "doc", status: "approved", items: [first, second] }], settings).total).toBe(944);
  });
  it("rejects repeated project-charge identifiers instead of counting them twice", () => {
    const charge = { id: "same", label: "Freight", type: "transport", amount: 10, gstPercent: 0 };
    expect(boqSettingsSchema.safeParse({ charges: [charge, charge] }).success).toBe(false);
  });
  it("uses approved BOQ quantities, not quoted quantities", () => {
    const item = line({ rateSource: "lowest", quotes: [quote()] });
    expect(calculateBoqLine(item)).toMatchObject({ basic: 800, gst: 144, total: 944, quotationBased: true });
    expect(item.quantity).toBe(10);
    expect(item.quotes[0].quantity).toBe(5);
  });
  it("excludes unreviewed, non-compliant and unit-incompatible quotations", () => {
    const item = line({ rateSource: "lowest", quotes: [
      quote({ rate: 1, technicallyCompliant: false }),
      quote({ rate: 2, differencesAccepted: false }),
      quote({ rate: 3, unit: "sqft" }), quote({ rate: 80 }),
    ] });
    expect(selectedBoqRate(item)).toBe(80);
  });
  it("averages only reviewed comparable rates and supports a preferred vendor", () => {
    const item = line({ rateSource: "average", quotes: [quote({ rate: 80 }),
      quote({ vendorId: "second", rate: 100 }), quote({ rate: 1, technicallyCompliant: false })] });
    expect(selectedBoqRate(item)).toBe(90);
    expect(selectedBoqRate({ ...item, rateSource: "preferred", preferredVendorId: "second" })).toBe(100);
    expect(selectedBoqRate({ ...item, rateSource: "preferred", preferredVendorId: "absent" })).toBeNull();
  });
  it("does not treat missing values as known zero prices or quantities", () => {
    const result = calculateBoqEstimate([{ id: "doc", status: "draft", items: [
      line({ designerRate: null }), line({ id: "two", quantity: null }),
    ] }], settings);
    expect(result.unpricedCount).toBe(2);
    expect(result.unvaluedCount).toBe(2);
    expect(result.coverageByValue).toBeNull();
  });
  it("keeps designer and manual rates provisional", () => {
    const result = calculateBoqEstimate([{ id: "doc", status: "draft", items: [
      line(), line({ id: "two", rateSource: "manual", manualRate: 50 }),
    ] }], settings);
    expect(result.quotationEstimate).toBe(0);
    expect(result.provisional).toBe(1770);
  });
  it("reports coverage by item count and known monetary valuation", () => {
    const result = calculateBoqEstimate([{ id: "doc", status: "review", items: [
      line({ quotes: [quote()], rateSource: "lowest" }),
      line({ id: "two", quantity: 20 }),
    ] }], settings);
    expect(result.coverageByCount).toBe(50);
    expect(result.coverageByValue).toBeCloseTo(100 / 3);
    expect(result.awaitingQuotations).toBe(2360);
  });
  it("keeps the original designer baseline after quantity/rate revisions", () => {
    const result = calculateBoqEstimate([{ id: "doc", status: "review", originalItems: [line()],
      items: [line({ quantity: 20, designerRate: 500 })] }], settings);
    expect(result.designerEstimate).toBe(1180);
    expect(result.total).toBe(11800);
  });
  it("excludes archived BOQs and never counts historical revisions", () => {
    const result = calculateBoqEstimate([
      { id: "doc", status: "approved", items: [line()] },
      { id: "archived", status: "archived", items: [line({ quantity: 100 })] },
    ], settings);
    expect(result.itemCount).toBe(1);
    expect(result.total).toBe(1180);
  });
  it("separates discounts, GST, transport, labour and contingency", () => {
    const priced = line({ discountPercent: 10, discountAmount: 50 });
    expect(calculateBoqLine(priced)).toMatchObject({ basic: 850, gst: 153, total: 1003 });
    const result = calculateBoqEstimate([{ id: "doc", status: "approved", items: [priced] }], boqSettingsSchema.parse({
      budget: 2000, contingencyPercent: 10, charges: [
        { id: "delivery", type: "transport", label: "Delivery", amount: 100, gstPercent: 18 },
        { id: "labour", type: "labour", label: "Installation", amount: 200, gstPercent: 0 },
        { id: "discount", type: "discount", label: "Discount", amount: 10, gstPercent: 0 },
      ],
    }));
    expect(result.total).toBe(1442.1);
    expect(result.gst).toBe(171);
    expect(result.variance).toBe(-557.9);
    expect(result.costTypes).toMatchObject({ material: 850, transport: 100, labour: 200, discount: -10 });
  });
  it("requires explicit lump-sum scope and price basis and converts inclusive GST correctly", () => {
    const offer = quote({ quoteItemId: null, lumpSum: true, priceBasis: "unconfirmed", rate: 1180, unit: "lot", quantity: 1 });
    const item = line({ quantity: 1, unit: "lot", kind: "lump_sum", rateSource: "lowest", quotes: [offer] });
    expect(selectedBoqRate(item)).toBeNull();
    expect(selectedBoqRate({ ...item, quotes: [{ ...offer, priceBasis: "inclusive" }] })).toBe(1000);
    expect(calculateBoqLine({ ...item, quotes: [{ ...offer, priceBasis: "inclusive" }] }).total).toBe(1180);
    expect(comparableBoqQuote({ ...item, kind: "item" }, { ...offer, priceBasis: "exclusive" })).toBe(false);
  });
  it("rejects duplicated lump-sum amounts instead of distributing or counting them twice", () => {
    const item = line({ quantity: 1, unit: "lot", kind: "lump_sum", rateSource: "lowest",
      quotes: [quote({ lumpSum: true, quoteItemId: null, priceBasis: "exclusive" })] });
    expect(() => calculateBoqEstimate([{ id: "doc", status: "approved", items: [item, { ...item, id: "two" }] }], settings))
      .toThrow("lump-sum");
  });
});
describe("BOQ report exports", () => {
  const workspace = {
    project: { projectName: "Test project" }, settings, categories: [],
    documents: [{ id: "doc", number: "BOQ-01", status: "review", current: { payload: { items: [line()] } } }],
  };
  it("keeps unpriced enquiries free of rates, totals, budgets and summary sheets", async () => {
    const report = buildBoqReport(workspace, "unpriced");
    expect(report.summary).toBeNull();
    expect(report.headers.join(" ")).not.toMatch(/rate|amount|budget|gst/i);
    const bytes = await renderBoqExport(workspace, "unpriced", "xlsx");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as any);
    expect(workbook.worksheets).toHaveLength(1);
    expect(workbook.worksheets[0].rowCount).toBe(2);
  });
  it("creates real PDF and Excel reports", async () => {
    const pdf = await renderBoqExport(workspace, "priced", "pdf");
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const xlsx = await renderBoqExport(workspace, "consolidated", "xlsx");
    expect(xlsx.subarray(0, 2).toString()).toBe("PK");
  });
});
