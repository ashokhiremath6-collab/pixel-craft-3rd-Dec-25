import ExcelJS from "exceljs";
import { readScheduleMaster } from "./master";

export const BLANK_TEMPLATE_GUIDE = "Blank template guide";

/** A fresh copy of the approved master, never an export of project commitments. */
export async function createBlankScheduleTemplate() {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Schedule", {
    views: [{ state: "frozen", xSplit: 1, ySplit: 1 }],
  });
  sheet.properties.outlineProperties = { summaryBelow: false, summaryRight: false };
  sheet.columns = [
    { header: "Task description", key: "name", width: 64 },
    { header: "Planned start", key: "start", width: 21 },
    { header: "Planned completion", key: "end", width: 24 },
    { header: "Status", key: "status", width: 22 },
    { header: "% complete", key: "progress", width: 15 },
    { header: "Remarks", key: "remarks", width: 48 },
    { header: "Row kind", key: "kind", width: 18, hidden: true },
    { header: "Source ID", key: "sourceId", width: 18, hidden: true },
    { header: "Outline Level", key: "outline", width: 18, hidden: true },
    { header: "Category", key: "category", width: 24, hidden: true },
    { header: "Phase", key: "phase", width: 24, hidden: true },
  ];
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF153D66" } };
  for (const source of readScheduleMaster()) {
    const work = source.rowKind === "task";
    const row = sheet.addRow({
      name: source.name, start: null, end: null, status: work ? "Not Started" : null,
      progress: work ? 0 : null, remarks: null, kind: source.rowKind, sourceId: source.taskId,
      outline: source.outlineLevel, category: source.category, phase: source.phase,
    });
    row.outlineLevel = Math.min(7, source.outlineLevel || 0);
    row.alignment = { vertical: "top", wrapText: true };
    row.height = work ? 30 : 38;
    if (work) {
      for (const key of ["start", "end"]) {
        const cell = row.getCell(key);
        cell.numFmt = "yyyy-mm-dd";
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF2CC" } };
        cell.dataValidation = {
          type: "date", operator: "between", allowBlank: true,
          formulae: [new Date(Date.UTC(2000, 0, 1)), new Date(Date.UTC(2100, 11, 31))],
          showErrorMessage: true, errorTitle: "Enter a date", error: "Enter a valid date, or leave this cell blank.",
        };
      }
      row.getCell("status").dataValidation = {
        type: "list", allowBlank: true,
        formulae: ['"Not Started,In Progress,On Hold,Completed,Not Applicable"'],
        showErrorMessage: true, error: "Choose a status from the list.",
      };
      row.getCell("progress").dataValidation = {
        type: "decimal", operator: "between", formulae: [0, 100], allowBlank: true,
        showErrorMessage: true, error: "Enter a percentage from 0 to 100.",
      };
    } else {
      row.font = { bold: source.rowKind === "heading", italic: source.rowKind === "reference" };
      row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: source.rowKind === "heading" ? "FFE6EFEA" : "FFF2F4F6" } };
    }
  }
  const guide = book.addWorksheet(BLANK_TEMPLATE_GUIDE);
  guide.getColumn(1).width = 112;
  [
    "Pixelcraft Designs — blank project schedule",
    "203 schedulable tasks, 36 headings and 10 LINK reference instructions. All 249 source rows are preserved.",
    "Planned start and planned completion cells are intentionally empty. Enter your project's dates in the yellow cells.",
    "Use Excel dates or YYYY-MM-DD. Leave dates blank until known. Percent complete is a number from 0 to 100.",
    "Headings and LINK instructions are not tasks: do not enter dates, status or percentage on those rows.",
    "Keep the hidden source metadata columns and original row order when importing.",
    "Import this filled template into a new project, or one whose checklist still has empty dates. Preview and confirm before saving.",
    "Once a project has schedule dates, use Export > Complete > XLSX to edit it; its task IDs and revisions prevent duplicate rows.",
    "Downloading this blank copy does not change or clear dates in any existing project.",
  ].forEach(text => { const row = guide.addRow([text]); row.alignment = { wrapText: true, vertical: "top" }; row.height = 36; });
  guide.getRow(1).font = { bold: true, size: 16 };
  return Buffer.from(await book.xlsx.writeBuffer());
}
