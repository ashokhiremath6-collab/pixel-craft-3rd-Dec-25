import * as XLSX from "xlsx";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { rowKind } from "@shared/scheduling";

export const MASTER_HASH = "73585aa2eec308f1f315e63cd957ad135eaeab2c6c106686994ddfb45d3b16dd";
export function readScheduleMaster() {
  const buffer = fs.readFileSync("attached_assets/gantt_template.xlsx");
  if (createHash("sha256").update(buffer).digest("hex") !== MASTER_HASH) {
    throw new Error("The approved scheduling master changed. Confirm the replacement before importing.");
  }
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const source = XLSX.utils.sheet_to_json<Record<string, any>>(workbook.Sheets.Tasks, { defval: "", raw: true });
  let phase = "", category = "";
  const rows = source.map((data, index) => {
    const name = String(data.Name);
    const kind = rowKind({ name });
    if (/^PHASE\s*•/.test(name)) { phase = name.replace(/^PHASE\s*•\s*/, ""); category = ""; }
    if (/^(PACKAGE|EXECUTE)\s*•/.test(name)) category = name.replace(/^(PACKAGE|EXECUTE)\s*•\s*/, "");
    return {
      name, rowKind: kind, sourceKey: `${MASTER_HASH}:${index + 1}`,
      taskId: data.ID === "" ? null : String(data.ID), rowIndex: index,
      outlineLevel: Number(data["Outline Level"]) || null, sourceData: data,
      category: category || null, phase: phase || null,
      owner: String(data.Owner || data["Resource Names"] || "") || null,
      remarks: String(data.Remarks || "") || null,
      predecessorIds: String(data.Predecessors || "").split(/[,;]/).map(s => s.trim()).filter(Boolean),
      // Template dates are reference source data, not commitments for a new project.
      startDate: null, endDate: null, status: "not_started", progressPercentage: "0",
      included: true, approvalRequired: false,
    };
  });
  if (rows.length !== 249 || rows.filter(r => r.rowKind === "task").length !== 203 ||
      rows.filter(r => r.rowKind === "heading").length !== 36 || rows.filter(r => r.rowKind === "reference").length !== 10) {
    throw new Error("The approved checklist structure could not be verified.");
  }
  return rows;
}
