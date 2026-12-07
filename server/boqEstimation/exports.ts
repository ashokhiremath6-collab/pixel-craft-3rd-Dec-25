import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { calculateBoqEstimate, comparableBoqQuote, type BoqLine } from "@shared/boqEstimation";

export type BoqExportMode = "priced" | "unpriced" | "comparison" | "category" | "room" | "consolidated" | "variance" | "awaiting";
export function buildBoqReport(workspace: any, mode: BoqExportMode) {
  const categoryNames = new Map((workspace.categories ?? []).map((category: any) => [category.id, category.name]));
  const summary = calculateBoqEstimate(workspace.documents.map((doc: any) => ({
    id: doc.id, status: doc.status, items: doc.current.payload.items, originalItems: doc.initial?.payload.items,
  })), workspace.settings);
  const rows = mode === "awaiting"
    ? summary.rows.filter(line => !line.quotes.some(quote => comparableBoqQuote(line, quote))) : summary.rows;
  const baseHeaders = ["BOQ", "Item", "Description", "Specifications", "Brand / model", "Room", "Category", "Subcategory", "Unit", "Quantity"];
  const base = (line: BoqLine & { documentId: string }) => [
    workspace.documents.find((doc: any) => doc.id === line.documentId)?.number ?? "",
    line.itemNumber, line.description, line.specifications, line.brand, line.room,
    categoryNames.get(line.categoryId) ?? "", categoryNames.get(line.subcategoryId) ?? "", line.unit, line.quantity,
  ];
  if (mode === "unpriced") return { headers: [...baseHeaders, "Remarks"], rows: rows.map(line => [...base(line), line.remarks]), summary: null };
  if (mode === "category" || mode === "room") {
    const values = (summary.groups as Record<string, Record<string, number>>)[mode] ?? {};
    return { headers: [mode === "room" ? "Room" : "Category / subcategory", "Estimate incl. GST (INR)"],
      rows: Object.entries(values).map(([key, value]) => [mode === "category" ? categoryNames.get(key) ?? key : key, value]), summary };
  }
  if (mode === "variance") return {
    headers: ["Measure", "INR / value"], rows: [
      ["Original budget", summary.budget], ["Designer initial estimate", summary.designerEstimate],
      ["Quotation-backed estimate", summary.quotationEstimate], ["Provisional selected estimates", summary.provisional],
      ["Awaiting quotations (designer valuation)", summary.awaitingQuotations], ["Additional charges net", summary.charges],
      ["GST", summary.gst], ["Contingency", summary.contingency], ["Total projected cost", summary.total],
      ["Variance against budget", summary.variance], ["Unpriced item count", summary.unpricedCount],
    ], summary,
  };
  if (mode === "comparison") {
    const offers = Array.from(new Map(rows.flatMap(line => line.quotes.map(quote => [quote.quoteId, quote] as const))).values());
    return {
      headers: [...baseHeaders, ...offers.map(quote => `${quote.vendorName} — ${quote.reference} unit rate (INR)`), "Selected source", "Selected rate", "Remarks"],
      rows: rows.map(line => [...base(line), ...offers.map(offer => line.quotes.find(quote => quote.quoteId === offer.quoteId)?.rate ?? null),
        line.rateSource, line.calculated.rate, line.remarks]), summary,
    };
  }
  return {
    headers: [...baseHeaders, "Designer rate", "Vendor quoted rates", "Selected rate", "Rate source", "Basic after discounts",
      "GST %", "GST amount", "Total incl. GST", "Selected vendor(s)", "Quotation reference(s)", "Remarks"],
    rows: rows.map(line => {
      const quotes = line.quotes.filter(quote => comparableBoqQuote(line, quote));
      const chosen = line.rateSource === "preferred" ? quotes.filter(quote => quote.vendorId === line.preferredVendorId)
        : line.rateSource === "lowest" ? quotes.filter(quote => quote.rate === line.calculated.rate)
        : line.rateSource === "average" ? quotes : [];
      return [...base(line), line.designerRate,
        line.quotes.map(quote => `${quote.vendorName}: ${quote.rate}`).join("; "),
        line.calculated.rate, line.rateSource, line.calculated.priced ? line.calculated.basic : null,
        line.gstPercent, line.calculated.priced ? line.calculated.gst : null,
        line.calculated.priced ? line.calculated.total : null,
        chosen.map(quote => quote.vendorName).join("; "), chosen.map(quote => quote.reference).join("; "), line.remarks];
    }), summary,
  };
}
export async function renderBoqExport(workspace: any, mode: BoqExportMode, format: "xlsx" | "pdf"): Promise<Buffer> {
  const report = buildBoqReport(workspace, mode);
  if (format === "xlsx") {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("BOQ Estimate");
    sheet.addRow(report.headers);
    report.rows.forEach(row => sheet.addRow(row));
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF163B6C" } };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = { from: "A1", to: { row: Math.max(1, sheet.rowCount), column: report.headers.length } };
    sheet.columns.forEach(column => { column.width = 23; });
    sheet.eachRow(row => { row.alignment = { vertical: "top", wrapText: true }; });
    if (report.summary) {
      const totals = workbook.addWorksheet("Summary and review notes");
      for (const [key, value] of Object.entries(report.summary)) {
        if (typeof value === "number" || value === null) totals.addRow([key, value]);
      }
      totals.addRow(["Amounts are INR. Blank is unknown, not zero. Rate selection is not a purchase approval."]);
      report.summary.warnings.forEach(warning => totals.addRow([warning]));
      totals.columns = [{ width: 65 }, { width: 28 }];
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
  return new Promise<Buffer>((resolve, reject) => {
    const pdf = new PDFDocument({ size: "A4", margin: 36 });
    const chunks: Buffer[] = [];
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
    const heading = () => {
      pdf.fontSize(16).text("Pixelcraft Designs - BOQ & Cost Estimation");
      pdf.fontSize(10).text(`${workspace.project?.projectName ?? "Project"} | ${mode} | All amounts INR`);
      pdf.moveDown();
    };
    heading();
    // Vertical records keep specifications legible on mobile and avoid clipping
    // wide BOQ or vendor-comparison tables.
    for (const row of report.rows) {
      if (pdf.y > 680) { pdf.addPage(); heading(); }
      report.headers.forEach((label, index) => {
        const value = row[index];
        if (value !== "" && value !== null && value !== undefined) {
          pdf.fontSize(9).text(`${label}: ${String(value)}`, { lineGap: 2 });
        }
      });
      pdf.moveDown();
    }
    if (report.summary) {
      pdf.addPage(); heading();
      const reportTotals = buildBoqReport(workspace, "variance");
      for (const row of reportTotals.rows) pdf.fontSize(10).text(`${row[0]}: ${row[1] ?? "Not specified"}`);
      pdf.moveDown().fontSize(9).text("Blank values are unknown, not zero. Estimate-rate selection is not purchase approval or vendor appointment.");
      for (const warning of report.summary.warnings) pdf.fontSize(8).text(warning);
    }
    pdf.end();
  });
}
