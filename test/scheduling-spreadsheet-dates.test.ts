import { describe, expect, it } from "vitest";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { spreadsheetDate } from "../server/scheduling/spreadsheetDates";

describe("Excel scheduling dates", () => {
  it("reads numeric Excel dates without altering dates or filling blank cells", () => {
    expect(spreadsheetDate(45292)).toBe("2024-01-01");
    expect(spreadsheetDate(45292.75)).toBe("2024-01-01");
    expect(spreadsheetDate(43830, true)).toBe("2024-01-01");
    expect(spreadsheetDate("2026-12-07")).toBe("2026-12-07");
    expect(spreadsheetDate(new Date("2026-12-07T00:00:00Z"))).toBe("2026-12-07");
    for (const blank of [null, undefined, "", "   "]) expect(spreadsheetDate(blank)).toBeNull();
  });
  it("reports invalid dates as validation errors rather than server crashes", () => {
    for (const invalid of [Number.NaN, Number.POSITIVE_INFINITY, -10, "2026-02-30", "not a date", new Date("invalid"), 60]) {
      expect(() => spreadsheetDate(invalid)).toThrow(/Excel date is invalid/);
      try { spreadsheetDate(invalid); } catch (error: any) { expect(error.status).toBe(400); }
    }
  });
  it("converts actual Excel date cells in a bundled native Node ESM process", async () => {
    await mkdir("generated-artifacts/scheduling-tests", { recursive: true });
    const directory = await mkdtemp("generated-artifacts/scheduling-tests/native-");
    try {
      const output = path.resolve(directory, "spreadsheet-dates.mjs");
      await build({
        entryPoints: ["server/scheduling/spreadsheetDates.ts"], outfile: output,
        bundle: true, packages: "external", platform: "node", format: "esm", logLevel: "silent",
      });
      const result = execFileSync(process.execPath, ["--input-type=module", "-e", `
        import assert from 'node:assert/strict';
        import XLSX from 'xlsx';
        import { pathToFileURL } from 'node:url';
        const {spreadsheetDate} = await import(pathToFileURL(process.argv[1]).href);
        for (const date1904 of [false, true]) {
          const original = XLSX.utils.book_new();
          original.Workbook = {WBProps:{date1904}};
          XLSX.utils.book_append_sheet(original, XLSX.utils.aoa_to_sheet([
            ["Planned start", "Planned completion"],
            [date1904 ? 43830 : 45292, date1904 ? 43835 : 45297],
            ["", ""]
          ]), "Schedule");
          const read = XLSX.read(XLSX.write(original,{type:"buffer",bookType:"xlsx"}),{type:"buffer"});
          const row = XLSX.utils.sheet_to_json(read.Sheets.Schedule,{defval:""})[0];
          const mac = read.Workbook?.WBProps?.date1904 === true;
          assert.equal(spreadsheetDate(row["Planned start"],mac),"2024-01-01");
          assert.equal(spreadsheetDate(row["Planned completion"],mac),"2024-01-06");
          assert.equal(spreadsheetDate(""),null);
        }
        console.log("native Excel dates passed");
      `, output], { encoding: "utf8", timeout: 15000 });
      expect(result).toContain("native Excel dates passed");
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});
