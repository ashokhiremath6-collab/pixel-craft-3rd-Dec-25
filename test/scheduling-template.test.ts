import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { createBlankScheduleTemplate, BLANK_TEMPLATE_GUIDE } from "../server/scheduling/template";
import { readScheduleMaster } from "../server/scheduling/master";

describe("blank designer scheduling workbook", () => {
  it("preserves all 249 source rows with genuinely empty date cells", async () => {
    const master = readScheduleMaster();
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await createBlankScheduleTemplate());
    const sheet = book.getWorksheet("Schedule")!;
    expect(sheet.rowCount).toBe(250);
    expect(book.getWorksheet(BLANK_TEMPLATE_GUIDE)).toBeDefined();
    expect(sheet.columns.slice(0, 6).every(c => !c.hidden)).toBe(true);
    expect(sheet.columns.slice(6).every(c => c.hidden)).toBe(true);
    const counts: Record<string, number> = {};
    master.forEach((source, index) => {
      const row = sheet.getRow(index + 2);
      expect(row.getCell(1).value).toBe(source.name);
      expect(row.getCell(2).value).toBeNull();
      expect(row.getCell(3).value).toBeNull();
      expect(row.getCell(8).value).toBe(source.taskId);
      expect(row.getCell(9).value).toBe(source.outlineLevel);
      counts[String(row.getCell(7).value)] = (counts[String(row.getCell(7).value)] || 0) + 1;
      if (source.rowKind !== "task") {
        expect(row.getCell(4).value).toBeNull();
        expect(row.getCell(5).value).toBeNull();
      } else {
        expect(row.getCell(2).dataValidation.allowBlank).toBe(true);
        expect(row.getCell(4).dataValidation.type).toBe("list");
      }
    });
    expect(counts).toEqual({ task: 203, heading: 36, reference: 10 });
    expect(readScheduleMaster()).toEqual(master);
  });
});
