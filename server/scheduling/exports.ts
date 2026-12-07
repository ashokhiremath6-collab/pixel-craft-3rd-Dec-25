import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import type { Task } from "@shared/schema";
import {
  addDays, applicable, dayDifference, durationDays, normalizedStatus, originalEnd, originalStart,
  rowKind, scheduleSummary, STATUS_LABELS, taskAlertsFor, type ScheduleWorkspace,
} from "@shared/scheduling";
import { ScheduleError } from "./validation";

export const REPORTS = ["complete", "overdue", "upcoming", "weekly", "category", "baseline", "gantt"] as const;
export type ScheduleReport = typeof REPORTS[number];
const columns = [
  "SR.", "Category", "Subcategory", "Task description", "Room / area", "Responsible person",
  "Planned start", "Planned completion", "Duration (calendar days)", "Status", "% complete",
  "Actual start", "Actual completion", "Revised expected completion", "Last status update", "Remarks",
  "Original start", "Original completion", "Row kind", "Included", "Source ID", "Outline Level",
  "Internal ID", "Revision", "Phase",
];
function exportValues(t: Task, i: number) {
  const work = rowKind(t) === "task";
  return [
    i + 1, t.category || "", t.subcategory || "", t.name, t.room || "", t.owner || "",
    work ? t.startDate || "" : "", work ? t.endDate || "" : "", work ? durationDays(t.startDate, t.endDate) ?? "" : "",
    work ? STATUS_LABELS[normalizedStatus(t)] : rowKind(t) === "heading" ? "Group heading" : "Dependency instruction",
    work ? Number(t.progressPercentage || 0) : "", work ? t.actualStartDate || "" : "",
    work ? t.actualCompletionDate || "" : "", work ? t.revisedExpectedDate || "" : "",
    work && t.lastStatusAt ? new Date(t.lastStatusAt).toISOString() : "", t.remarks || "",
    work ? originalStart(t) || "" : "", work ? originalEnd(t) || "" : "", rowKind(t),
    t.included !== false ? "Yes" : "No", t.taskId || "", t.outlineLevel ?? "", t.id, t.revision, t.phase || "",
  ];
}
export function reportRows(workspace: ScheduleWorkspace, report: ScheduleReport) {
  const interval = workspace.schedules[0]?.reviewIntervalDays || 7;
  if (report === "overdue" || report === "upcoming") return workspace.tasks.filter(t => taskAlertsFor(t, workspace.today, interval).includes(report));
  if (report === "weekly") return workspace.tasks.filter(t => applicable(t) && (
    normalizedStatus(t) === "in_progress" || taskAlertsFor(t, workspace.today, interval).some(a => a !== "unscheduled") ||
    !!t.lastStatusAt && new Date(t.lastStatusAt).toISOString().slice(0, 10) >= addDays(workspace.today, -7)
  ));
  return workspace.tasks;
}
export async function exportSchedule(workspace: ScheduleWorkspace, report: string, format: string, view = "detailed") {
  if (!REPORTS.includes(report as ScheduleReport) || !["xlsx", "pdf"].includes(format)) throw new ScheduleError("Choose a supported schedule report and format.");
  if (!["simple", "detailed"].includes(view)) throw new ScheduleError("Choose Simple or Detailed export view.");
  const simple = view === "simple";
  const indexes = simple ? [3, 6, 7, 9, 10, 15, 22, 23, 18, 20, 21, 19] : columns.map((_, i) => i);
  const exportColumns = indexes.map(i => columns[i]);
  const rows = reportRows(workspace, report as ScheduleReport);
  const title = `Project schedule — ${report} — ${simple ? "Simple" : "Detailed"} view`;
  const summary = scheduleSummary(workspace.tasks, workspace.today);
  if (format === "xlsx") {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Schedule", { views: [{ state: "frozen", ySplit: 1, xSplit: simple ? 1 : 4 }] });
    sheet.addRow(exportColumns);
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF153D66" } };
    rows.forEach((task, i) => {
      const allValues = exportValues(task, i);
      const values = indexes.map(index => allValues[index]);
      if (simple && rowKind(task) !== "task") values[3] = "";
      const row = sheet.addRow(values);
      row.outlineLevel = Math.min(7, task.outlineLevel || 0);
      if (rowKind(task) !== "task") {
        row.font = { bold: rowKind(task) === "heading", italic: rowKind(task) === "reference" };
        row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE9EEF5" } };
      }
    });
    sheet.columns.forEach((column, i) => {
      column.width = exportColumns[i] === "Task description" ? 55 : exportColumns[i] === "Remarks" ? 40 : 22;
      if (simple && i >= 6) column.hidden = true; // Identity only, for safe re-import.
    });
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: simple ? 6 : columns.length } };
    if (simple) sheet.pageSetup.printArea = `A1:F${rows.length + 1}`;
    const totals = book.addWorksheet("Progress");
    totals.addRow(["Applicable tasks", summary.applicable]);
    totals.addRow(["Completed", summary.completed]);
    totals.addRow(["Average completion (%)", summary.progress]);
    totals.addRow(["Original finish", summary.plannedFinish]);
    totals.addRow(["Forecast finish", summary.forecastFinish]);
    totals.addRow(["As of (Asia/Kolkata)", workspace.today]);
    totals.addRow(["Headings and LINK instructions are excluded from task counts, dates, progress, reviews and alerts."]);
    if (report === "category") {
      const categories = book.addWorksheet("Category progress");
      categories.addRow(["Category", "Applicable tasks", "Completed", "Average completion (%)"]);
      for (const category of Array.from(new Set(workspace.tasks.filter(applicable).map(t => t.category || "Uncategorised")))) {
        const s = scheduleSummary(workspace.tasks.filter(t => (t.category || "Uncategorised") === category), workspace.today);
        categories.addRow([category, s.applicable, s.completed, s.progress]);
      }
      categories.columns.forEach(c => { c.width = 32; });
    }
    if (report === "gantt") {
      const timeline = book.addWorksheet("Timeline", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
      const scheduled = rows.filter(t => applicable(t) && t.startDate && t.endDate);
      const start = scheduled.map(t => originalStart(t)!).sort()[0] || workspace.today;
      const end = scheduled.flatMap(t => [originalEnd(t), t.revisedExpectedDate, t.actualCompletionDate].filter(Boolean) as string[]).sort().at(-1) || start;
      const step = Math.max(7, Math.ceil(dayDifference(end, start) / 104));
      const days = Array.from({ length: Math.min(105, Math.floor(dayDifference(end, start) / step) + 1) }, (_, i) => addDays(start, i * step));
      timeline.addRow(["Task / plan, actual, forecast", ...days]);
      for (const task of scheduled) {
        for (const [label, a, b, color] of [
          ["Planned", originalStart(task), originalEnd(task), "FF2563A8"],
          ["Actual", task.actualStartDate, task.actualCompletionDate || (task.actualStartDate ? workspace.today : null), "FF21966F"],
          ["Forecast", task.startDate, task.revisedExpectedDate, "FFCB8A1B"],
        ]) {
          const row = timeline.addRow([`${task.name} — ${label} (${task.progressPercentage || 0}%)`]);
          if (a && b) days.forEach((day, i) => {
            if (day <= b && addDays(day, step - 1) >= a) row.getCell(i + 2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: color! } };
          });
        }
      }
      timeline.getColumn(1).width = 65;
      for (let i = 2; i <= days.length + 1; i++) timeline.getColumn(i).width = 14;
    }
    return { bytes: Buffer.from(await book.xlsx.writeBuffer()), mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  }
  const document = new PDFDocument({ size: "A4", layout: "landscape", margin: 30, bufferPages: true });
  const chunks: Buffer[] = [];
  const completed = new Promise<Buffer>((resolve, reject) => { document.on("data", (c: Buffer) => chunks.push(c)); document.on("end", () => resolve(Buffer.concat(chunks))); document.on("error", reject); });
  document.fontSize(16).text(title.replace("—", "-"));
  document.fontSize(9).text(`${workspace.today} | ${summary.applicable} applicable tasks | ${summary.completed} completed | ${summary.progress}% average`);
  document.text("Headings and LINK instructions are reference information, excluded from work metrics. Dates use Asia/Kolkata.");
  document.moveDown();
  if (report === "category") {
    for (const category of Array.from(new Set(rows.filter(applicable).map(t => t.category || "Uncategorised")))) {
      const s = scheduleSummary(rows.filter(t => (t.category || "Uncategorised") === category), workspace.today);
      document.text(`${category}: ${s.completed}/${s.applicable} completed, ${s.progress}% average`);
    }
  } else if (report === "gantt") {
    const scheduled = rows.filter(t => applicable(t) && t.startDate && t.endDate);
    const first = scheduled.map(t => originalStart(t)!).sort()[0] || workspace.today;
    const last = scheduled.flatMap(t => [originalEnd(t), t.revisedExpectedDate, t.actualCompletionDate].filter(Boolean) as string[]).sort().at(-1) || first;
    document.text(`Timeline ${first} to ${last}. Blue: planned | Green: actual | Amber: revised forecast`);
    const range = Math.max(1, dayDifference(last, first) + 1);
    for (const task of scheduled) {
      if (document.y > 510) document.addPage();
      const y = document.y;
      document.fontSize(8).text(`${task.name} (${task.progressPercentage || 0}%)`, 30, y, { width: 250, height: 32 });
      for (const [a, b, color, offset] of [
        [originalStart(task), originalEnd(task), "#2563A8", 0],
        [task.actualStartDate, task.actualCompletionDate || (task.actualStartDate ? workspace.today : null), "#21966F", 8],
        [task.startDate, task.revisedExpectedDate, "#CB8A1B", 16],
      ] as const) {
        if (a && b) document.rect(290 + Math.max(0, dayDifference(a, first)) / range * 500, y + offset, Math.max(2, (dayDifference(b, a) + 1) / range * 500), 6).fill(color);
      }
      document.fillColor("#222222");
      document.x = 30; document.y = y + 35;
    }
    if (!scheduled.length) document.text("No dated tasks yet.");
  } else {
    for (const task of rows) {
      if (document.y > 490) document.addPage();
      document.fontSize(9).font(rowKind(task) === "heading" ? "Helvetica-Bold" : "Helvetica").text(task.name);
      if (rowKind(task) === "task") {
        if (simple) {
          document.fontSize(8).text(`Planned start: ${task.startDate || "-"} | Planned completion: ${task.endDate || "-"} | Status: ${STATUS_LABELS[normalizedStatus(task)]} | % complete: ${task.progressPercentage || 0}`);
          document.text(`Remarks: ${task.remarks || "-"}`);
        } else {
        document.fontSize(8).text(`${task.category || ""} | ${task.room || ""} | ${task.owner || "Unassigned"} | ${STATUS_LABELS[normalizedStatus(task)]} ${task.progressPercentage || 0}%${task.included === false ? " (excluded)" : ""}`);
        document.text(`Planned: ${task.startDate || "Unscheduled"} to ${task.endDate || "Unscheduled"} | Original: ${originalStart(task) || "-"} to ${originalEnd(task) || "-"} | Revised: ${task.revisedExpectedDate || "-"}`);
        document.text(`Actual: ${task.actualStartDate || "-"} to ${task.actualCompletionDate || "-"} | Remarks: ${task.remarks || "-"}`);
        document.text(`Subcategory: ${task.subcategory || "-"} | Duration: ${durationDays(task.startDate, task.endDate) ?? "-"} calendar days | Last status update: ${task.lastStatusAt ? new Date(task.lastStatusAt).toISOString() : "-"}`);
        }
      } else document.fontSize(8).text(rowKind(task) === "reference" ? "Dependency instruction (optional)" : "Group heading");
      document.moveDown(0.5);
    }
  }
  document.end();
  return { bytes: await completed, mime: "application/pdf" };
}
