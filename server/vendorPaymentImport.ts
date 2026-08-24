import * as XLSX from "xlsx";
import { extractPdfLayoutRows, type PdfLayoutCell } from "./pdfText";

export interface ParsedVendorPaymentRow {
  rowNumber: number;
  paymentDate?: string;
  paymentReference?: string;
  amount?: string;
  paymentMethod?: string;
  projectValue?: string;
  notes?: string;
  errors: string[];
}

export interface VendorPaymentSpreadsheetParse {
  rows: ParsedVendorPaymentRow[];
  columns: Record<string, string>;
  fileErrors: string[];
}

const HEADER_ALIASES: Record<string, string[]> = {
  paymentDate: ["date", "paymentdate", "transactiondate", "valuedate"],
  amount: ["amount", "payment", "paymentamount", "paidamount", "debit", "debitamount", "withdrawalamount"],
  paymentReference: [
    "reference", "paymentreference", "transactionreference", "transactionid",
    "referenceid", "utr", "utrnumber", "chequenumber", "chequeno",
  ],
  paymentMethod: ["paymentmethod", "method", "mode", "paymentmode"],
  projectValue: ["project", "projectname"],
  notes: ["notes", "description", "narration", "remarks", "particulars"],
};
const PDF_PAGE_BREAK = "[[PDF_PAGE_BREAK]]";

function normalizeHeader(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function formatDate(year: number, month: number, day: number): string | undefined {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parsePaymentDate(value: unknown): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatDate(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    return parsed ? formatDate(parsed.y, parsed.m, parsed.d) : undefined;
  }

  const text = String(value ?? "").trim();
  if (!text) return undefined;
  const ymd = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (ymd) return formatDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));

  const dmy = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (dmy) {
    const year = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    return formatDate(year, Number(dmy[2]), Number(dmy[1]));
  }
  return undefined;
}

function parsePaymentAmount(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value.toFixed(2);
  const raw = String(value ?? "").trim();
  if (!raw) return undefined;
  const negative = raw.includes("(") && raw.includes(")");
  const normalised = raw.replace(/[₹,\s()]/g, "");
  const amount = Number(normalised);
  if (!Number.isFinite(amount) || amount <= 0 || negative) return undefined;
  return amount.toFixed(2);
}

function normalizePaymentMethod(value: unknown): string | undefined {
  const method = normalizeHeader(value);
  if (!method) return "bank_transfer";
  if (["cash"].includes(method)) return "cash";
  if (["cheque", "check"].includes(method)) return "cheque";
  if (["upi", "gpay", "googlepay", "phonepe", "paytm"].includes(method)) return "upi";
  if (["banktransfer", "transfer", "neft", "rtgs", "imps", "wiretransfer"].includes(method)) return "bank_transfer";
  return undefined;
}

function findHeaderRow(
  rows: unknown[][],
  maximumRowsToScan = 10,
): { rowIndex: number; columns: Record<string, number> } | undefined {
  let best: { rowIndex: number; columns: Record<string, number>; score: number } | undefined;

  rows.slice(0, maximumRowsToScan).forEach((row, rowIndex) => {
    const columns: Record<string, number> = {};
    row.forEach((value, columnIndex) => {
      const header = normalizeHeader(value);
      Object.entries(HEADER_ALIASES).forEach(([field, aliases]) => {
        if (aliases.includes(header) && columns[field] === undefined) columns[field] = columnIndex;
      });
    });
    const score = Object.keys(columns).length;
    if (score >= 2 && (!best || score > best.score)) best = { rowIndex, columns, score };
  });

  return best;
}

function validateRequiredColumns(
  sourceRows: unknown[][],
  header: { rowIndex: number; columns: Record<string, number> },
  requirePaymentReference = false,
): VendorPaymentSpreadsheetParse | undefined {
  const requiredFields = [
    "paymentDate",
    "amount",
    ...(requirePaymentReference ? ["paymentReference"] : []),
  ];
  const missingRequired = requiredFields
    .filter((field) => header.columns[field] === undefined)
    .map((field) => field === "paymentDate" ? "Date" : field === "paymentReference" ? "Reference / UTR" : "Amount");
  if (missingRequired.length > 0) {
    return {
      rows: [],
      columns: Object.fromEntries(
        Object.entries(header.columns).map(([field, index]) => [field, String(sourceRows[header.rowIndex][index] ?? "")]),
      ),
      fileErrors: [`Missing required column${missingRequired.length > 1 ? "s" : ""}: ${missingRequired.join(", ")}.`],
    };
  }
  return undefined;
}

function rowLooksLikeRepeatedHeader(row: unknown[], requirePaymentReference = false): boolean {
  const matchedFields = new Set<string>();
  for (const value of row) {
    const header = normalizeHeader(value);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(header)) matchedFields.add(field);
    }
  }
  return matchedFields.has("paymentDate")
    && matchedFields.has("amount")
    && (!requirePaymentReference || matchedFields.has("paymentReference"));
}

function rowHeaderFieldCount(row: unknown[]): number {
  const matchedFields = new Set<string>();
  for (const value of row) {
    const header = normalizeHeader(value);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(header)) matchedFields.add(field);
    }
  }
  return matchedFields.size;
}

function headerColumnsForRow(row: unknown[]): Record<string, number> | undefined {
  return findHeaderRow([row], 1)?.columns;
}

function repeatedHeaderMatches(
  row: unknown[],
  originalColumns: Record<string, number>,
): boolean {
  const repeatedColumns = headerColumnsForRow(row);
  if (!repeatedColumns) return false;
  const requiredFields = ["paymentDate", "amount", "paymentReference"];
  if (requiredFields.some((field) => repeatedColumns[field] !== originalColumns[field])) return false;
  return Object.keys(repeatedColumns).every((field) =>
    originalColumns[field] === undefined || originalColumns[field] === repeatedColumns[field]
  );
}

function rowLooksLikeStatementSummary(row: unknown[]): boolean {
  const compact = normalizeHeader(row.map((value) => String(value ?? "")).join(" "));
  return [
    "openingbalance",
    "closingbalance",
    "balancebroughtforward",
    "balancecarriedforward",
    "totaldebit",
    "totalcredit",
    "totalpaid",
    "totalpayment",
    "totaltransaction",
  ].some((prefix) => compact.startsWith(prefix));
}

function rowLooksLikeSpreadsheetSectionMarker(
  row: unknown[],
  columns: Record<string, number>,
): boolean {
  const dateCell = normalizeHeader(row[columns.paymentDate]);
  const amountCell = normalizeHeader(row[columns.amount]);
  return /^fy\d{8}$/.test(dateCell)
    || (amountCell === "i" && /^[a-z]+$/.test(dateCell));
}

function rowLooksLikePageFooter(row: unknown[]): boolean {
  const text = row.map((value) => String(value ?? "").trim()).filter(Boolean).join(" ");
  return /^page\s+\d+(?:\s+of\s+\d+)?$/i.test(text)
    || /^(?:continued|confidential)$/i.test(text);
}

function pdfRowSignature(row: unknown[]): string {
  return row
    .map((value) => normalizeHeader(value))
    .filter(Boolean)
    .join("|");
}

function hasPageBreakBeforeNextPaymentRow(
  rows: Array<{ row: unknown[] }>,
  startIndex: number,
  columns: Record<string, number>,
): boolean {
  for (let index = startIndex; index < rows.length; index += 1) {
    const row = rows[index].row;
    if (row.length === 1 && row[0] === PDF_PAGE_BREAK) return true;
    if (rowLooksLikeRepeatedHeader(row)) return false;
    const date = row[columns.paymentDate];
    const amount = row[columns.amount];
    const reference = row[columns.paymentReference];
    if (parsePaymentDate(date)
      && String(amount ?? "").trim()
      && String(reference ?? "").trim()) return false;
  }
  return false;
}

function parseRowsBelowHeader(
  sourceRows: unknown[][],
  header: { rowIndex: number; columns: Record<string, number> },
  sourceLabel: "spreadsheet" | "PDF",
  allowedRepeatedPdfHeadings: Set<string> = new Set(),
): VendorPaymentSpreadsheetParse {
  const allIndexedRows = sourceRows
    .slice(header.rowIndex + 1)
    .map((row, rowOffset) => ({
      row,
      rowNumber: header.rowIndex + rowOffset + 2,
    }))
    .filter(({ row }) => row.some((value) => String(value ?? "").trim() !== ""));

  let indexedRows = allIndexedRows
    .filter(({ row }) => !rowLooksLikeRepeatedHeader(row, sourceLabel === "PDF"))
    .filter(({ row }) => !rowLooksLikeStatementSummary(row))
    .filter(({ row }) =>
      sourceLabel !== "spreadsheet" || !rowLooksLikeSpreadsheetSectionMarker(row, header.columns)
    );

  if (sourceLabel === "PDF") {
    const paymentRows: typeof indexedRows = [];
    const maximumColumnIndex = Math.max(...Object.values(header.columns));
    let pageBreakSinceLastPayment = false;
    let boundaryIndex = -1;
    let ambiguous = false;

    for (let index = 0; index < allIndexedRows.length; index += 1) {
      const entry = allIndexedRows[index];
      if (entry.row.length === 1 && entry.row[0] === PDF_PAGE_BREAK) {
        pageBreakSinceLastPayment = true;
        continue;
      }
      if (pageBreakSinceLastPayment) {
        const signature = pdfRowSignature(entry.row);
        if (rowLooksLikePageFooter(entry.row)
          || (signature && allowedRepeatedPdfHeadings.has(signature))) {
          continue;
        }
      }
      if (rowLooksLikeRepeatedHeader(entry.row, true)) {
        if (!repeatedHeaderMatches(entry.row, header.columns)) {
          ambiguous = true;
          break;
        }
        if (paymentRows.length > 0 && !pageBreakSinceLastPayment) {
          ambiguous = true;
          break;
        }
        pageBreakSinceLastPayment = false;
        continue;
      }
      if (rowLooksLikeStatementSummary(entry.row)) {
        if (paymentRows.length > 0) {
          boundaryIndex = index;
          break;
        }
        continue;
      }
      if (rowHeaderFieldCount(entry.row) >= 2) {
        if (paymentRows.length > 0) {
          ambiguous = true;
          break;
        }
        continue;
      }

      const nonEmptyCellCount = entry.row.filter((value) => String(value ?? "").trim()).length;
      if (entry.row.length <= maximumColumnIndex || nonEmptyCellCount < 2) {
        if (paymentRows.length > 0) {
          const nonEmptyColumnIndexes = entry.row
            .map((value, columnIndex) => String(value ?? "").trim() ? columnIndex : -1)
            .filter((columnIndex) => columnIndex >= 0);
          const isNotesContinuation = nonEmptyColumnIndexes.length === 1
            && nonEmptyColumnIndexes[0] === header.columns.notes
            && !rowLooksLikePageFooter(entry.row)
            && !pageBreakSinceLastPayment;
          if (isNotesContinuation) {
            const previousRow = paymentRows[paymentRows.length - 1].row;
            const continuation = String(entry.row[header.columns.notes] ?? "").trim();
            previousRow[header.columns.notes] = [
              String(previousRow[header.columns.notes] ?? "").trim(),
              continuation,
            ].filter(Boolean).join(" ");
            continue;
          }
          if (pageBreakSinceLastPayment) {
            ambiguous = true;
            break;
          }
          const pageBreakBeforeNextTableRow = hasPageBreakBeforeNextPaymentRow(
            allIndexedRows,
            index + 1,
            header.columns,
          );
          if (pageBreakBeforeNextTableRow) continue;
          boundaryIndex = index;
          break;
        }
        continue;
      }

      if (pageBreakSinceLastPayment) {
        ambiguous = true;
        break;
      }
      paymentRows.push(entry);
      pageBreakSinceLastPayment = false;
    }

    if (!ambiguous && boundaryIndex >= 0) {
      const trailingRows = allIndexedRows.slice(boundaryIndex + 1);
      ambiguous = trailingRows.some(({ row }) => {
        if (row.length === 1 && row[0] === PDF_PAGE_BREAK) return false;
        const date = row[header.columns.paymentDate];
        const amount = row[header.columns.amount];
        const reference = row[header.columns.paymentReference];
        return Boolean(parsePaymentDate(date)
          && String(amount ?? "").trim()
          && String(reference ?? "").trim());
      });
    }

    if (ambiguous) {
      return {
        rows: [],
        columns: Object.fromEntries(
          Object.entries(header.columns).map(([field, index]) => [field, String(sourceRows[header.rowIndex][index] ?? "")]),
        ),
        fileErrors: [
          "This PDF contains multiple or interrupted payment tables. Export a single payment table to PDF, Excel, or CSV before importing.",
        ],
      };
    }
    indexedRows = paymentRows;
  }

  const rows = indexedRows
    .slice(0, 1000)
    .map(({ row, rowNumber }): ParsedVendorPaymentRow => {
      const valueFor = (field: string) => row[header.columns[field]];
      const paymentDate = parsePaymentDate(valueFor("paymentDate"));
      const amount = parsePaymentAmount(valueFor("amount"));
      const paymentReference = String(valueFor("paymentReference") ?? "").trim();
      const paymentMethod = normalizePaymentMethod(valueFor("paymentMethod"));
      const projectValue = String(valueFor("projectValue") ?? "").trim() || undefined;
      const notes = String(valueFor("notes") ?? "").trim() || undefined;
      const errors: string[] = [];
      if (!paymentDate) errors.push("Enter a valid payment date.");
      if (!amount) errors.push("Enter a positive payment amount.");
      if (sourceLabel === "PDF" && !paymentReference) {
        errors.push("Enter a payment reference or UTR.");
      }
      if (!paymentMethod) errors.push("Use Cash, Cheque, UPI, or Bank Transfer as the payment method.");

      return {
        rowNumber,
        paymentDate,
        paymentReference: paymentReference || undefined,
        amount,
        paymentMethod,
        projectValue,
        notes,
        errors,
      };
    });

  const fileErrors = indexedRows.length > 0
    ? []
    : [`The ${sourceLabel} has no payment rows below the header.`];
  if (indexedRows.length > 1000) {
    fileErrors.push("Only the first 1,000 payment rows can be imported at once.");
  }

  return {
    rows,
    columns: Object.fromEntries(
      Object.entries(header.columns).map(([field, index]) => [field, String(sourceRows[header.rowIndex][index] ?? "")]),
    ),
    fileErrors,
  };
}

export function parseVendorPaymentSpreadsheet(buffer: Buffer): VendorPaymentSpreadsheetParse {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return { rows: [], columns: {}, fileErrors: ["The spreadsheet does not contain a worksheet."] };

  const worksheet = workbook.Sheets[firstSheetName];
  const spreadsheetRows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: "",
    blankrows: false,
    raw: true,
  });
  const header = findHeaderRow(spreadsheetRows);
  if (!header) {
    return {
      rows: [],
      columns: {},
      fileErrors: ["Could not identify the header row. Include at least Date and Amount column headings."],
    };
  }
  const columnError = validateRequiredColumns(spreadsheetRows, header);
  return columnError || parseRowsBelowHeader(spreadsheetRows, header, "spreadsheet");
}

function splitPdfTableLine(line: string): string[] {
  const trimmed = line.replace(/\u00a0/g, " ").trim();
  if (trimmed.includes("|")) return trimmed.split("|").map((value) => value.trim());
  if (trimmed.includes("\t")) return trimmed.split(/\t+/).map((value) => value.trim());
  return trimmed.split(/\s{2,}/).map((value) => value.trim());
}

function expandDelimitedPdfCells(cells: PdfLayoutCell[]): PdfLayoutCell[] {
  if (cells.length !== 1 || (!cells[0].text.includes("|") && !cells[0].text.includes("\t"))) {
    return cells;
  }
  return splitPdfTableLine(cells[0].text).map((text, index) => ({
    text,
    x: cells[0].x + (index * 100),
    width: 90,
    height: cells[0].height,
  }));
}

function mapPdfCellsToHeader(cells: PdfLayoutCell[], headerCells: PdfLayoutCell[]): string[] {
  const values = Array.from({ length: headerCells.length }, () => "");
  const boundaries = headerCells.slice(0, -1).map((cell, index) =>
    (cell.x + headerCells[index + 1].x) / 2
  );
  for (const cell of cells) {
    let columnIndex = 0;
    while (columnIndex < boundaries.length && cell.x >= boundaries[columnIndex]) {
      columnIndex += 1;
    }
    values[columnIndex] = values[columnIndex]
      ? `${values[columnIndex]} ${cell.text}`.trim()
      : cell.text.trim();
  }
  return values;
}

export async function parseVendorPaymentPdf(buffer: Buffer): Promise<VendorPaymentSpreadsheetParse> {
  if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    return {
      rows: [],
      columns: {},
      fileErrors: ["This file is not a valid PDF document."],
    };
  }

  let layoutRows;
  try {
    layoutRows = await extractPdfLayoutRows(buffer);
  } catch {
    return {
      rows: [],
      columns: {},
      fileErrors: ["This PDF is damaged, encrypted, or could not be read."],
    };
  }

  const extractedTextLength = layoutRows
    .flatMap((row) => row.cells)
    .reduce((total, cell) => total + cell.text.replace(/\s/g, "").length, 0);
  if (extractedTextLength < 20) {
    return {
      rows: [],
      columns: {},
      fileErrors: [
        "No readable text was found in this PDF. Scanned or image-only statements are not supported yet; upload a text-based PDF, Excel, or CSV file.",
      ],
    };
  }

  const expandedRows = layoutRows.map((row) => ({
    pageNumber: row.pageNumber,
    cells: expandDelimitedPdfCells(row.cells),
  }));
  const headerCandidates = expandedRows
    .slice(0, 40)
    .map((row) => row.cells.map((cell) => cell.text));
  const initialHeader = findHeaderRow(headerCandidates, 40);
  if (!initialHeader) {
    return {
      rows: [],
      columns: {},
      fileErrors: [
        "Could not identify a payment table in this PDF. Use a text-based statement with Date, Amount, and Reference/UTR columns separated into a clear table.",
      ],
    };
  }

  const headerCells = expandedRows[initialHeader.rowIndex].cells;
  const pdfRows: unknown[][] = [];
  let previousPageNumber = expandedRows[0]?.pageNumber;
  for (let index = 0; index < expandedRows.length; index += 1) {
    const layoutRow = expandedRows[index];
    if (previousPageNumber !== undefined && layoutRow.pageNumber !== previousPageNumber) {
      pdfRows.push([PDF_PAGE_BREAK]);
    }
    previousPageNumber = layoutRow.pageNumber;
    const directValues = layoutRow.cells.map((cell) => cell.text);
    pdfRows.push(
      rowHeaderFieldCount(directValues) >= 2
        ? directValues
        : mapPdfCellsToHeader(layoutRow.cells, headerCells),
    );
  }

  const header = findHeaderRow(pdfRows, 45);
  if (!header) {
    return {
      rows: [],
      columns: {},
      fileErrors: [
        "Could not identify a payment table in this PDF. Use a text-based statement with Date, Amount, and Reference/UTR columns separated into a clear table.",
      ],
    };
  }
  const columnError = validateRequiredColumns(pdfRows, header, true);
  const allowedRepeatedHeadings = new Set(
    pdfRows
      .slice(0, header.rowIndex)
      .map((row) => pdfRowSignature(row))
      .filter(Boolean),
  );
  return columnError || parseRowsBelowHeader(pdfRows, header, "PDF", allowedRepeatedHeadings);
}