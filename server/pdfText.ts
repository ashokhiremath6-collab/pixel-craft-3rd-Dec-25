import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const parsePdf = require("pdf-parse/lib/pdf-parse.js") as (
  buffer: Uint8Array,
  options?: {
    version?: string;
    pagerender?: (pageData: any) => Promise<string>;
  },
) => Promise<{ text?: string }>;

interface PositionedTextItem {
  str: string;
  transform: number[];
  width?: number;
  height?: number;
}

export interface PdfLayoutCell {
  text: string;
  x: number;
  width: number;
  height: number;
}

export interface PdfLayoutRow {
  pageNumber: number;
  cells: PdfLayoutCell[];
}

async function readPageLayout(pageData: any): Promise<PdfLayoutCell[][]> {
  const content = await pageData.getTextContent({
    normalizeWhitespace: true,
    disableCombineTextItems: false,
  });
  const items = (content.items as PositionedTextItem[])
    .filter((item) => item.str?.trim())
    .map((item) => ({
      text: item.str,
      x: Number(item.transform?.[4] ?? 0),
      y: Number(item.transform?.[5] ?? 0),
      width: Number(item.width ?? 0),
      height: Math.abs(Number(item.height ?? item.transform?.[3] ?? 0)),
    }));
  const rows: Array<{ y: number; items: typeof items }> = [];

  for (const item of items.sort((a, b) => b.y - a.y || a.x - b.x)) {
    const existing = rows.find((row) => Math.abs(row.y - item.y) <= 2);
    if (existing) {
      existing.items.push(item);
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }

  return rows
    .sort((a, b) => b.y - a.y)
    .map((row) => {
      const ordered = row.items.sort((a, b) => a.x - b.x);
      const cells: PdfLayoutCell[] = [];
      for (const item of ordered) {
        const previous = cells[cells.length - 1];
        if (!previous) {
          cells.push({ ...item });
          continue;
        }
        const gap = item.x - (previous.x + previous.width);
        const columnGap = Math.max(10, Math.max(previous.height, item.height) * 1.25);
        if (gap >= columnGap) {
          cells.push({ ...item });
        } else {
          const separator = /\s$/.test(previous.text) || /^\s/.test(item.text) || gap <= 1 ? "" : " ";
          previous.text = `${previous.text}${separator}${item.text}`;
          previous.width = Math.max(previous.width, item.x + item.width - previous.x);
          previous.height = Math.max(previous.height, item.height);
        }
      }
      return cells.map((cell) => ({ ...cell, text: cell.text.trim() })).filter((cell) => cell.text);
    })
    .filter((row) => row.length > 0);
}

function layoutRowsToText(rows: PdfLayoutCell[][], includePageMarker: boolean): string {
  const lines = rows.map((row) => row.map((cell) => cell.text).join("\t"));
  return `${includePageMarker ? "[[PDF_PAGE_BREAK]]\n" : ""}${lines.join("\n")}`;
}

export async function extractPdfText(
  buffer: Buffer,
  options: { includePageMarkers?: boolean } = {},
): Promise<string> {
  // Older PDF.js builds inspect the full backing ArrayBuffer and ignore a
  // Node Buffer's byte offset. Copy into an exact-sized array so pooled memory
  // outside the uploaded file cannot be parsed as part of the PDF.
  const exactBytes = Uint8Array.from(buffer);
  const parsed = await parsePdf(exactBytes, {
    version: "v2.0.550",
    pagerender: async (pageData) => layoutRowsToText(
      await readPageLayout(pageData),
      Boolean(options.includePageMarkers),
    ),
  });
  return parsed.text || "";
}

export async function extractPdfLayoutRows(buffer: Buffer): Promise<PdfLayoutRow[]> {
  const exactBytes = Uint8Array.from(buffer);
  const rows: PdfLayoutRow[] = [];
  let pageNumber = 0;
  await parsePdf(exactBytes, {
    version: "v2.0.550",
    pagerender: async (pageData) => {
      pageNumber += 1;
      rows.push(
        ...(await readPageLayout(pageData)).map((cells) => ({ pageNumber, cells })),
      );
      return "";
    },
  });
  return rows;
}