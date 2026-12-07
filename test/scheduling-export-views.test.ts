import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { exportSchedule } from "../server/scheduling/exports";
import type { ScheduleWorkspace } from "../shared/scheduling";

const workspace = {
  today: "2026-12-08", schedules: [], tasks: [
    { id: "h", name: "PHASE • Design", rowKind: "heading", rowIndex: 0, outlineLevel: 1 },
    { id: "t", name: "Client brief", rowKind: "task", rowIndex: 1, outlineLevel: 2,
      startDate: null, endDate: "2026-12-20", status: "not_started", progressPercentage: "0",
      remarks: "Reviewed", category: "Design", room: "Kitchen", owner: "Designer", revision: 3, included: true, taskId: "2" },
    { id: "r", name: "LINK • Dependency", rowKind: "reference", rowIndex: 2 },
  ],
} as unknown as ScheduleWorkspace;

describe("schedule export layouts", () => {
  it("exports just six visible Simple columns with hidden identity for safe re-import", async () => {
    const result = await exportSchedule(workspace, "complete", "xlsx", "simple");
    const book = new ExcelJS.Workbook(); await book.xlsx.load(result.bytes);
    const sheet = book.getWorksheet("Schedule")!;
    expect(sheet.columns.filter(c => !c.hidden).map(c => sheet.getRow(1).getCell(c.number).value)).toEqual([
      "Task description", "Planned start", "Planned completion", "Status", "% complete", "Remarks",
    ]);
    expect(sheet.getRow(3).getCell(1).value).toBe("Client brief");
    expect(sheet.getRow(3).getCell(2).value).toBe("");
    expect(sheet.getRow(3).getCell(3).value).toBe("2026-12-20");
    expect(sheet.getRow(3).getCell(7).value).toBe("t");
    expect(sheet.getRow(3).getCell(8).value).toBe(3);
    expect(sheet.getRow(2).getCell(4).value).toBe("");
    expect(sheet.getRow(4).getCell(4).value).toBe("");
    expect(sheet.pageSetup.printArea).toBe("A1:F4");
  });
  it("keeps the detailed export available and rejects unknown view values", async () => {
    const result = await exportSchedule(workspace, "complete", "xlsx", "detailed");
    const book = new ExcelJS.Workbook(); await book.xlsx.load(result.bytes);
    expect(book.getWorksheet("Schedule")!.getRow(1).values).toContain("Actual completion");
    expect(book.getWorksheet("Schedule")!.columns.filter(c => !c.hidden)).toHaveLength(25);
    await expect(exportSchedule(workspace, "complete", "xlsx", "unknown")).rejects.toThrow("Simple or Detailed");
  });
  it("generates a valid PDF in either layout", async () => {
    for (const view of ["simple", "detailed"]) {
      const result = await exportSchedule(workspace, "complete", "pdf", view);
      expect((await PDFDocument.load(result.bytes)).getPageCount()).toBeGreaterThan(0);
    }
  });
});
