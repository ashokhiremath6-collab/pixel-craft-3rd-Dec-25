import * as XLSX from "xlsx";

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
  amount: ["amount", "paymentamount", "paidamount", "debit", "debitamount", "withdrawalamount"],
  paymentReference: [
    "reference", "paymentreference", "transactionreference", "transactionid",
    "referenceid", "utr", "utrnumber", "chequenumber", "chequeno",
  ],
  paymentMethod: ["paymentmethod", "method", "mode", "paymentmode"],
  projectValue: ["project", "projectname"],
  notes: ["notes", "description", "narration", "remarks", "particulars"],
};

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

function findHeaderRow(rows: unknown[][]): { rowIndex: number; columns: Record<string, number> } | undefined {
  let best: { rowIndex: number; columns: Record<string, number>; score: number } | undefined;

  rows.slice(0, 10).forEach((row, rowIndex) => {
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

  const requiredFields = ["paymentDate", "amount", "paymentReference"];
  const missingRequired = requiredFields
    .filter((field) => header.columns[field] === undefined)
    .map((field) => field === "paymentDate" ? "Date" : field === "paymentReference" ? "Reference / UTR" : "Amount");
  if (missingRequired.length > 0) {
    return {
      rows: [],
      columns: Object.fromEntries(
        Object.entries(header.columns).map(([field, index]) => [field, String(spreadsheetRows[header.rowIndex][index] ?? "")]),
      ),
      fileErrors: [`Missing required column${missingRequired.length > 1 ? "s" : ""}: ${missingRequired.join(", ")}.`],
    };
  }

  const rows = spreadsheetRows
    .slice(header.rowIndex + 1, header.rowIndex + 1001)
    .filter((row) => row.some((value) => String(value ?? "").trim() !== ""))
    .map((row, rowOffset): ParsedVendorPaymentRow => {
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
      if (!paymentReference) errors.push("Enter a payment reference or UTR.");
      if (!paymentMethod) errors.push("Use Cash, Cheque, UPI, or Bank Transfer as the payment method.");

      return {
        rowNumber: header.rowIndex + rowOffset + 2,
        paymentDate,
        paymentReference: paymentReference || undefined,
        amount,
        paymentMethod,
        projectValue,
        notes,
        errors,
      };
    });

  const fileErrors = spreadsheetRows.length > header.rowIndex + 1
    ? []
    : ["The spreadsheet has no payment rows below the header."];
  if (spreadsheetRows.length > header.rowIndex + 1001) {
    fileErrors.push("Only the first 1,000 payment rows can be imported at once.");
  }

  return {
    rows,
    columns: Object.fromEntries(
      Object.entries(header.columns).map(([field, index]) => [field, String(spreadsheetRows[header.rowIndex][index] ?? "")]),
    ),
    fileErrors,
  };
}