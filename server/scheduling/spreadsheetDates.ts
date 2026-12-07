// xlsx is CommonJS: native Node ESM does not expose SSF as a named export.
import XLSX from "xlsx";
import { ScheduleError } from "./validation";

export function spreadsheetDate(value: unknown, date1904 = false): string | null {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return null;
  let iso: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new ScheduleError("An Excel date is invalid. Enter a valid Excel date or YYYY-MM-DD.");
    const date = XLSX.SSF.parse_date_code(value, { date1904 });
    if (!date) throw new ScheduleError("An Excel date is invalid. Enter a valid Excel date or YYYY-MM-DD.");
    iso = `${String(date.y).padStart(4, "0")}-${String(date.m).padStart(2, "0")}-${String(date.d).padStart(2, "0")}`;
  } else if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new ScheduleError("An Excel date is invalid. Enter a valid Excel date or YYYY-MM-DD.");
    iso = value.toISOString().slice(0, 10);
  } else {
    iso = String(value).trim().slice(0, 10);
  }
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) {
    throw new ScheduleError("An Excel date is invalid. Enter a valid Excel date or YYYY-MM-DD.");
  }
  return iso;
}
