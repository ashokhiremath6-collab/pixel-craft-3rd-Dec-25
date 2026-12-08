import * as XLSX from "xlsx";
import { createHash } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { projectSchedules, tasks, schedulingEvents, type Task } from "@shared/schema";
import { normalizedStatus, rowKind, STATUS_LABELS, SCHEDULE_STATUSES, type ScheduleChange } from "@shared/scheduling";
import { patchSchema, ScheduleError, validatedTaskPatch } from "./validation";
import { assertScheduleProject, recordScheduleActivity, saveScheduleChanges, type ScheduleScope } from "./service";
import { BLANK_TEMPLATE_GUIDE } from "./template";
import { spreadsheetDate } from "./spreadsheetDates";

function text(value: unknown) { return value === undefined || value === null || value === "" ? null : String(value).trim(); }
function hasAnyScheduleDate(rows: Task[]) {
  return rows.some(t => rowKind(t) === "task" && Boolean(
    t.startDate || t.endDate || t.actualStartDate || t.actualCompletionDate || t.revisedExpectedDate,
  ));
}
function fieldChanged(previous: Task, key: string, value: unknown) {
  const old = previous[key as keyof Task];
  if (key === "progressPercentage" || key === "duration") return Number(old ?? 0) !== Number(value ?? 0);
  return (old ?? null) !== (value ?? null);
}
export async function previewScheduleImport(scope: ScheduleScope, file: Buffer) {
  await assertScheduleProject(scope);
  const book = XLSX.read(file, { type: "buffer" });
  const isoDate = (value: unknown) => spreadsheetDate(value, book.Workbook?.WBProps?.date1904 === true);
  const sheet = book.Sheets.Schedule || book.Sheets.Tasks || book.Sheets[book.SheetNames[0]];
  const source = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  if (!source.length || source.length > 5000) throw new ScheduleError("Import 1–5000 rows at a time.");
  const current = await db.select().from(tasks).where(eq(tasks.projectId, scope.projectId))
    .orderBy(asc(tasks.rowIndex), asc(tasks.createdAt), asc(tasks.id));
  const isBlankTemplate = book.SheetNames.includes(BLANK_TEMPLATE_GUIDE);
  const fillEmptyChecklist = isBlankTemplate && current.length > 0 && !hasAnyScheduleDate(current);
  if (isBlankTemplate && current.length > 0 && !fillEmptyChecklist) {
    throw new ScheduleError("This project already has schedule dates. To edit an existing schedule, use Export > Complete > XLSX instead.");
  }
  const currentById = new Map(current.map(t => [t.id, t]));
  const blankBySourceAndName = new Map<string, Task[]>();
  const blankByName = new Map<string, Task[]>();
  const usedBlankIds = new Set<string>();
  if (fillEmptyChecklist) {
    for (const row of current) {
      const k1 = `${row.taskId || ""}|${row.name}`;
      blankBySourceAndName.set(k1, [...(blankBySourceAndName.get(k1) || []), row]);
      blankByName.set(row.name, [...(blankByName.get(row.name) || []), row]);
    }
  }
  const takeBlankMatch = (sourceId: string | null, name: string): Task | undefined => {
    const pools = [blankBySourceAndName.get(`${sourceId || ""}|${name}`), blankByName.get(name)];
    for (const pool of pools) {
      if (!pool) continue;
      const match = pool.find(item => !usedBlankIds.has(item.id));
      if (match) { usedBlankIds.add(match.id); return match; }
    }
    return undefined;
  };
  const updates: ScheduleChange[] = [];
  const additions: any[] = [];
  const seenIds = new Set<string>();
  source.forEach((row, index) => {
    const name = text(row["Task description"] ?? row.Name ?? row.name ?? row.Task);
    if (!name) throw new ScheduleError(`Row ${index + 2}: task description is required.`);
    const kind = rowKind({ name });
    const internalId = text(row["Internal ID"]);
    const sourceId = text(row.ID ?? row["Source ID"]);
    let previous = internalId ? currentById.get(internalId) : undefined;
    if (internalId && !previous) throw new ScheduleError(`Row ${index + 2}: task ID does not belong to this project.`);
    if (internalId && seenIds.has(internalId)) throw new ScheduleError(`Row ${index + 2}: duplicate task ID.`);
    if (internalId) seenIds.add(internalId);
    if (!previous && fillEmptyChecklist) {
      previous = takeBlankMatch(sourceId, name);
      if (!previous) {
        throw new ScheduleError(`Row ${index + 2}: "${name}" does not match the project's existing checklist. Use Export > Complete > XLSX to edit this schedule.`);
      }
    }
    if (previous && rowKind(previous) !== "task") {
      if (name !== previous.name) throw new ScheduleError(`Row ${index + 2}: preserve the original heading or LINK instruction.`);
      return;
    }
    if (kind !== "task" && !previous) {
      additions.push({ name, rowKind: kind, sourceData: row, taskId: sourceId, outlineLevel: Number(row["Outline Level"]) || null, startDate: null, endDate: null });
      return;
    }
    const statusText = text(row.Status) || "not_started";
    const canonicalStatus = statusText.toLowerCase().replace(/[ -]+/g, "_");
    if (![...SCHEDULE_STATUSES, "blocked", "overdue"].includes(canonicalStatus as any)) {
      throw new ScheduleError(`Row ${index + 2}: unknown status "${statusText}".`);
    }
    const matchingStatus = Object.keys(STATUS_LABELS).find(key => STATUS_LABELS[key].toLowerCase() === statusText.toLowerCase()) ||
      normalizedStatus({ status: statusText.toLowerCase(), progressPercentage: String(row["% complete"] ?? row["% Complete"] ?? 0) });
    const patch = patchSchema.parse({
      name, category: text(row.Category), subcategory: text(row.Subcategory), room: text(row["Room / area"]), phase: text(row.Phase),
      owner: text(row["Responsible person"] ?? row.Owner), startDate: isoDate(row["Planned start"] ?? row.Start),
      endDate: isoDate(row["Planned completion"] ?? row.Finish), status: matchingStatus,
      progressPercentage: String(row["% complete"] ?? row["% Complete"] ?? 0), actualStartDate: isoDate(row["Actual start"]),
      actualCompletionDate: isoDate(row["Actual completion"]), revisedExpectedDate: isoDate(row["Revised expected completion"]),
      remarks: text(row.Remarks), included: String(row.Included).toLowerCase() !== "no",
    });
    if (previous) {
      // Simple exports and blank templates intentionally omit detailed fields; do not clear them.
      const optionalColumns: Record<string, string[]> = {
        category: ["Category"], subcategory: ["Subcategory"], room: ["Room / area"], phase: ["Phase"],
        owner: ["Responsible person", "Owner"], startDate: ["Planned start", "Start"], endDate: ["Planned completion", "Finish"],
        actualStartDate: ["Actual start"], actualCompletionDate: ["Actual completion"],
        revisedExpectedDate: ["Revised expected completion"], included: ["Included"],
      };
      for (const [field, headers] of Object.entries(optionalColumns)) {
        if (!headers.some(header => Object.prototype.hasOwnProperty.call(row, header))) delete (patch as Record<string, unknown>)[field];
      }
      const revision = fillEmptyChecklist ? previous.revision : Number(row.Revision);
      if (!Number.isInteger(revision) || revision !== previous.revision) throw new ScheduleError(`Row ${index + 2}: this export is out of date. Export the current schedule again.`, 409);
      const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => fieldChanged(previous!, k, v)));
      if (Object.keys(changed).length) updates.push({ id: previous.id, revision, changes: changed });
    } else additions.push({
      ...patch, rowKind: "task", sourceData: row,
      taskId: sourceId, outlineLevel: Number(row["Outline Level"]) || null,
    });
  });
  if (updates.length && additions.length) throw new ScheduleError("Import updates to existing rows separately from new rows, so each save remains atomic.");
  const token = createHash("sha256").update(file).update(current.map(t => `${t.id}:${t.revision}`).sort().join("|")).digest("hex");
  return { token, updates, additions, total: source.length };
}
export async function commitScheduleImport(scope: ScheduleScope, file: Buffer, token: string, name: string) {
  const preview = await previewScheduleImport(scope, file);
  if (token !== preview.token) throw new ScheduleError("The schedule changed after this preview. Preview the import again.", 409);
  if (preview.updates.length) {
    await saveScheduleChanges(scope, { changes: preview.updates }, { skipActivity: true });
    await recordScheduleActivity(scope, {
      fileName: name,
      description: `Imported schedule updates (${preview.updates.length} ${preview.updates.length === 1 ? "task" : "tasks"} updated)`,
      taskId: preview.updates[0].id,
      extraMeta: { sourceFileName: name, updatedCount: preview.updates.length },
    });
    return;
  }
  if (!preview.additions.length) return;
  let insertedRows: Task[] = [];
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${scope.orgId}), hashtext(${scope.projectId}))`);
    await assertScheduleProject(scope, tx);
    const existing = await tx.select().from(tasks).where(eq(tasks.projectId, scope.projectId));
    const checkToken = createHash("sha256").update(file).update(existing.map(t => `${t.id}:${t.revision}`).sort().join("|")).digest("hex");
    if (checkToken !== token) throw new ScheduleError("The schedule changed after this preview. Preview the import again.", 409);
    // Original uploaded file metadata is recorded; the actual source cells remain on each row.
    // The existing optional legacy upload retains object-storage originals; this safe grid import does not invent a path.
    const [schedule] = await tx.insert(projectSchedules).values({
      projectId: scope.projectId, orgId: scope.orgId, fileName: name, sourceKind: "checklist", filePath: null,
    }).returning();
    const offset = Math.max(-1, ...existing.map(t => t.rowIndex ?? 0)) + 1;
    const inserted = await tx.insert(tasks).values(preview.additions.map((row, index) => ({
      ...row, projectId: scope.projectId, orgId: scope.orgId, scheduleId: schedule.id, rowIndex: offset + index,
    }))).returning();
    insertedRows = inserted;
    for (const row of inserted.filter(r => rowKind(r) === "task")) {
      const patch = validatedTaskPatch(row, {
        status: row.status as any, progressPercentage: row.progressPercentage || "0",
        startDate: row.startDate, endDate: row.endDate, actualStartDate: row.actualStartDate,
        actualCompletionDate: row.actualCompletionDate, revisedExpectedDate: row.revisedExpectedDate,
      });
      await tx.update(tasks).set(patch).where(and(eq(tasks.id, row.id), eq(tasks.projectId, scope.projectId)));
    }
    await tx.insert(schedulingEvents).values({
      projectId: scope.projectId, orgId: scope.orgId, scheduleId: schedule.id, actorId: scope.userId,
      eventType: "schedule_imported", after: { file: name, added: inserted.length },
    });
  });
  const firstTask = insertedRows.find(r => rowKind(r) === "task") || insertedRows[0];
  if (firstTask) {
    const taskCount = insertedRows.filter(r => rowKind(r) === "task").length;
    await recordScheduleActivity(scope, {
      fileName: name,
      description: `Imported schedule (${taskCount} ${taskCount === 1 ? "task" : "tasks"})`,
      taskId: firstTask.id,
      extraMeta: { sourceFileName: name, addedCount: insertedRows.length },
    });
  }
}
