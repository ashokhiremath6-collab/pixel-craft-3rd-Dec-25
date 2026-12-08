import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import {
  Activity, AlertTriangle, ArrowRight, CalendarDays, Check,
  ChevronDown, ChevronRight, Clock3, Download, Filter,
  History, LayoutDashboard, ListChecks, LoaderCircle, LockKeyhole, Plus, RefreshCw,
  Search, Settings2, Undo2, Upload, X,
} from "lucide-react";
import type { ProjectSchedule, Task } from "@shared/schema";
import {
  ALERT_LABELS, EDITABLE_FIELDS, STATUS_LABELS, applicable, dayDifference, durationDays,
  normalizedStatus, originalEnd, outstanding, rowKind, scheduleSummary, taskAlertsFor,
} from "@shared/scheduling";
import type { ScheduleChange, SchedulePatch, ScheduleWorkspace as Workspace } from "@shared/scheduling";
import { apiRequest, queryClient } from "@/lib/queryClient";
import Timeline, { type TimelineGroupMode } from "./Timeline";
import "./scheduling.css";

type ProjectOption = { id: string; projectName: string };
type Tab = "Overview" | "Schedule" | "Quick Update" | "Alerts" | "Timeline";
type Field = typeof EDITABLE_FIELDS[number];
type SaveState = "saved" | "saving" | "error" | "pending";
type HistoryEvent = { id: string; before?: Record<string, unknown>; after?: Record<string, unknown>; reason?: string; actorId?: string; actorName?: string | null; createdAt: string; eventType: string; taskId?: string | null };
type ImportPreview = { token: string; rows: number; updates: number; additions: number };
type UndoBatch = { projectId: string; inverse: Record<string, SchedulePatch>; expectedRevisions: Record<string, number> };

const TABS: { name: Tab; icon: typeof LayoutDashboard }[] = [
  { name: "Overview", icon: LayoutDashboard }, { name: "Schedule", icon: ListChecks },
  { name: "Quick Update", icon: Activity }, { name: "Alerts", icon: AlertTriangle }, { name: "Timeline", icon: CalendarDays },
];
const SIMPLE_FIELDS: Field[] = ["name", "startDate", "endDate", "status", "progressPercentage", "remarks"];
const COLUMNS: { field: Field | "serial" | "duration" | "lastStatusAt"; label: string; width: number; editable?: boolean }[] = [
  { field: "serial", label: "#", width: 56 }, { field: "name", label: "Task description", width: 320, editable: true },
  { field: "category", label: "Category", width: 132, editable: true }, { field: "subcategory", label: "Subcategory", width: 148, editable: true },
  { field: "room", label: "Room / area", width: 140, editable: true }, { field: "owner", label: "Responsible person", width: 164, editable: true },
  { field: "startDate", label: "Planned start", width: 132, editable: true }, { field: "endDate", label: "Planned completion", width: 150, editable: true },
  { field: "duration", label: "Duration", width: 92 }, { field: "status", label: "Status", width: 142, editable: true },
  { field: "progressPercentage", label: "% complete", width: 116, editable: true }, { field: "actualStartDate", label: "Actual start", width: 132, editable: true },
  { field: "actualCompletionDate", label: "Actual completion", width: 152, editable: true }, { field: "revisedExpectedDate", label: "Revised expected", width: 150, editable: true },
  { field: "lastStatusAt", label: "Last status update", width: 154 }, { field: "remarks", label: "Remarks", width: 240, editable: true },
];
const FILTERS = ["category", "subcategory", "phase", "room", "owner", "status", "alert"] as const;
const STATUS_OPTIONS = Object.entries(STATUS_LABELS);
const API = "/api/scheduling";
const dateText = (value?: string | Date | null) => value ? value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10) : "";
const formatDay = (value?: string | Date | null) => value ? new Date(`${dateText(value)}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
const fieldValue = (task: Task, field: string): string => {
  const v = (task as unknown as Record<string, unknown>)[field];
  if (v == null) return "";
  return field.includes("Date") || field === "startDate" || field === "endDate" ? dateText(String(v)) : String(v);
};
const unique = (values: (string | null | undefined)[]) => Array.from(new Set(values.map(v => v?.trim()).filter((v): v is string => !!v))).sort((a, b) => a.localeCompare(b));
const validISODate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export default function SchedulingWorkspace({ onLegacyTools }: { onLegacyTools?: () => void }) {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const initialProject = params.get("projectId") || "";
  const [projectId, setProjectId] = useState(initialProject);
  const [tab, setTab] = useState<Tab>("Schedule");
  const [view, setView] = useState<"simple" | "detailed">("simple");
  const [drafts, setDrafts] = useState<Record<string, SchedulePatch>>({});
  const draftsRef = useRef(drafts); draftsRef.current = drafts;
  const latestWorkspaceRef = useRef<Workspace | null>(null);
  const inFlightSaveRef = useRef(false);
  const undoBatchesRef = useRef<Record<string, UndoBatch[]>>({});
  const [saveStates, setSaveStates] = useState<Record<string, SaveState>>({});
  const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [searchText, setSearchText] = useState("");
  const [filterValues, setFilterValues] = useState<Record<string, string>>({});
  const [grouping, setGrouping] = useState("source");
  const [sortMode, setSortMode] = useState("source");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [showExcluded, setShowExcluded] = useState(false);
  const [showOverdue, setShowOverdue] = useState(params.get("showOverdue") === "true");
  const [message, setMessage] = useState("");
  const [initPreview, setInitPreview] = useState<any>(null);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState("");
  const [saveConflict, setSaveConflict] = useState(false);
  const [bulkStatus, setBulkStatus] = useState("");
  const [reviewInterval, setReviewInterval] = useState(7);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [history, setHistory] = useState<HistoryEvent[] | null>(null);
  const [reasonModal, setReasonModal] = useState<{ changes: ScheduleChange[]; reason: string; undoBatch?: UndoBatch; originalDrafts?: Record<string, SchedulePatch> } | null>(null);
  const [timelineZoom, setTimelineZoom] = useState<"week" | "month">("week");
  const [timelineCategory, setTimelineCategory] = useState("");
  const [timelineGroup, setTimelineGroup] = useState<TimelineGroupMode>("phase");
  const [timelineExpandCmd, setTimelineExpandCmd] = useState<{ mode: "expand" | "collapse"; seq: number } | null>(null);
  const [timelineGroupSummary, setTimelineGroupSummary] = useState({ totalGroups: 0, expandedCount: 0 });
  const [openMenu, setOpenMenu] = useState<"export" | "more" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      const activeRef = openMenu === "export" ? exportMenuRef.current : moreMenuRef.current;
      if (target && activeRef?.contains(target)) return;
      setOpenMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenu(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  const projectsQuery = useQuery<ProjectOption[]>({
    queryKey: [`${API}/projects`],
    queryFn: async () => (await apiRequest("GET", `${API}/projects`)).json(),
  });
  const workspaceQuery = useQuery<Workspace>({
    queryKey: [`${API}/${projectId}`],
    enabled: !!projectId,
    queryFn: async () => (await apiRequest("GET", `${API}/${projectId}`)).json(),
  });
  const projectSchedulesQuery = useQuery<ProjectSchedule[]>({
    queryKey: ["/api/schedules/project", projectId],
    enabled: !!projectId,
    staleTime: 0,
  });
  const originalUploads = (projectSchedulesQuery.data || []).filter(item => Boolean(item.filePath));
  const legacyUploads = originalUploads.filter(item => item.sourceKind !== "checklist");
  const workspace = workspaceQuery.data;
  if (workspace) latestWorkspaceRef.current = workspace;
  const tasks = workspace?.tasks || [];
  const schedule = workspace?.schedules?.[0];
  const canEdit = !!workspace?.canEdit;
  const today = workspace?.today || new Date().toISOString().slice(0, 10);
  const interval = schedule?.reviewIntervalDays || reviewInterval;
  const summary = useMemo(() => scheduleSummary(tasks, today, interval), [tasks, today, interval]);
  const taskById = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks]);
  const dirtyCount = Object.keys(drafts).length;
  const pendingCount = Object.values(saveStates).filter(s => s === "pending" || s === "saving").length;
  const failedCount = Object.values(saveStates).filter(s => s === "error").length;
  const actionsBlocked = dirtyCount > 0 || pendingCount > 0 || inFlightSaveRef.current;
  const requireSettled = () => {
    if (!actionsBlocked) return true;
    setMessage("Wait for all schedule edits to finish saving before running this action.");
    return false;
  };
  const scheduleHref = (next: string) => {
    const nextParams = new URLSearchParams(search);
    next ? nextParams.set("projectId", next) : nextParams.delete("projectId");
    const url = nextParams.toString();
    setLocation(`${window.location.pathname}${url ? `?${url}` : ""}`);
  };

  useEffect(() => {
    if (initialProject === projectId) return;
    if (actionsBlocked) {
      setMessage("Project switch paused so your unsaved edits are not lost. Wait for Saved before navigating away.");
      scheduleHref(projectId);
      return;
    }
    setProjectId(initialProject);
  }, [initialProject, actionsBlocked]);
  useEffect(() => { if (schedule?.reviewIntervalDays) setReviewInterval(schedule.reviewIntervalDays); }, [schedule?.reviewIntervalDays]);
  useEffect(() => {
    if (params.get("taskId") && tasks.length) {
      setTab("Schedule");
      const id = params.get("taskId")!;
      document.getElementById(`schedule-row-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [params, tasks.length]);
  useEffect(() => {
    if (showOverdue) setFilterValues(v => ({ ...v, alert: "overdue" }));
    else if (filterValues.alert === "overdue") setFilterValues(v => ({ ...v, alert: "" }));
    const p = new URLSearchParams(window.location.search);
    showOverdue ? p.set("showOverdue", "true") : p.delete("showOverdue");
    const q = p.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${q ? `?${q}` : ""}`);
  }, [showOverdue]);
  useEffect(() => {
    if (!projectId) return;
    if (dirtyCount && Object.keys(draftsRef.current).length) {
      setMessage("Save or discard pending edits before switching projects.");
      return;
    }
    setDrafts({}); setSaveStates({}); setSaveErrors({}); setSelected(new Set()); setCollapsed(new Set()); setHistory(null); setImportPreview(null); setImportFile(null);
  }, [projectId]);
  useEffect(() => {
    if (!dirtyCount || !projectId || !canEdit || saveConflict || inFlightSaveRef.current || (reasonModal && schedule?.baselineLockedAt)) return;
    setSaveStates(previous => {
      const next = { ...previous };
      Object.keys(draftsRef.current).forEach(id => { if (next[id] !== "error") next[id] = "pending"; });
      return next;
    });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushDrafts(), 650);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [drafts, projectId, canEdit, reasonModal, schedule?.baselineLockedAt, saveConflict]);

  useEffect(() => {
    if (!dirtyCount && !pendingCount) return;
    const protectUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protectUnload);
    return () => window.removeEventListener("beforeunload", protectUnload);
  }, [dirtyCount, pendingCount]);

  const refreshWorkspace = async (id = projectId) => {
    await queryClient.invalidateQueries({ queryKey: [`${API}/${id}`] });
  };
  const reloadAndRebase = async () => {
    if (inFlightSaveRef.current) return;
    try {
      const fresh = await (await apiRequest("GET", `${API}/${projectId}`)).json() as Workspace;
      latestWorkspaceRef.current = fresh;
      queryClient.setQueryData([`${API}/${projectId}`], fresh);
      setSaveConflict(false);
      setSaveErrors({});
      setSaveStates(Object.fromEntries(Object.keys(draftsRef.current).map(id => [id, "pending" as SaveState])));
      setMessage("Latest revisions loaded. Your edits were kept and rebased; saving now.");
      setTimeout(() => void flushDrafts(), 30);
    } catch (error) {
      setMessage(error instanceof Error ? `Could not reload the schedule: ${error.message}` : "Could not reload the schedule.");
    }
  };
  const flushDrafts = async (override?: Record<string, SchedulePatch>, reason?: string, trackUndo = true, undoRestore?: UndoBatch) => {
    if (inFlightSaveRef.current) return false;
    const current = override || draftsRef.current;
    const freshWorkspace = latestWorkspaceRef.current;
    const currentTasks = new Map((freshWorkspace?.tasks || []).map(task => [task.id, task]));
    const changes: ScheduleChange[] = Object.entries(current).flatMap(([id, changes]) => {
      const task = currentTasks.get(id);
      return task && Object.keys(changes).length ? [{ id, revision: task.revision || 0, changes }] : [];
    });
    if (!changes.length) return false;
    if (changes.length > 5000) {
      setMessage("This save exceeds the 5,000-row batch limit. Split the edits into smaller batches.");
      return false;
    }
    inFlightSaveRef.current = true;
    setSaveStates(old => Object.fromEntries(changes.map(change => [change.id, "saving" as SaveState]).concat(Object.entries(old).filter(([id]) => !changes.some(c => c.id === id)))));
    setSaveErrors({});
    let failedConflict = false;
    let saveSucceeded = false;
    try {
      const previousById = new Map(changes.map(change => [change.id, currentTasks.get(change.id)]));
      const response = await apiRequest("PATCH", `${API}/${projectId}/tasks`, { changes, ...(reason ? { baselineReason: reason, confirmBaselineChange: true } : {}) });
      const updatedWorkspace = await response.json() as Workspace;
      saveSucceeded = true;
      latestWorkspaceRef.current = updatedWorkspace;
      queryClient.setQueryData([`${API}/${projectId}`], updatedWorkspace);
      const changedIds = changes.map(change => change.id);
      const inverse: Record<string, SchedulePatch> = {};
      const expectedRevisions: Record<string, number> = {};
      changes.forEach(change => {
        const previous = previousById.get(change.id);
        const updatedTask = updatedWorkspace.tasks.find(task => task.id === change.id);
        if (!previous || !updatedTask) return;
        const patch: SchedulePatch = {};
        EDITABLE_FIELDS.forEach(field => {
          if (previous[field] !== updatedTask[field]) {
            (patch as Record<string, unknown>)[field] = previous[field];
          }
        });
        inverse[change.id] = patch;
        expectedRevisions[change.id] = updatedTask.revision || 0;
      });
      if (trackUndo && Object.keys(inverse).length) {
        const batches = undoBatchesRef.current[projectId] || [];
        undoBatchesRef.current[projectId] = [...batches, { projectId, inverse, expectedRevisions }].slice(-30);
      }
      setDrafts(old => {
        const next = { ...old };
        changes.forEach(change => {
          const remaining = { ...(next[change.id] || {}) };
          Object.entries(change.changes).forEach(([field, value]) => {
            if (remaining[field as Field] === value) delete remaining[field as Field];
          });
          if (Object.keys(remaining).length) next[change.id] = remaining;
          else delete next[change.id];
        });
        return next;
      });
      setSaveStates(old => ({ ...old, ...Object.fromEntries(changedIds.map(id => [id, "saved" as SaveState])) }));
      setSaveErrors({});
      setSaveConflict(false);
      if (reason) setReasonModal(null);
      setMessage("All changes saved.");
      queryClient.removeQueries({ queryKey: [`${API}/${projectId}/history`] });
      setHistory(null);
      setTimeout(() => setSaveStates(old => Object.fromEntries(Object.entries(old).filter(([id, state]) => state !== "saved" || !changedIds.includes(id)))), 2400);
      return true;
    } catch (error) {
      const text = error instanceof Error ? error.message : "Save failed. Your edits are still here.";
      const conflict = error instanceof Error && /(^|\D)409(\D|$)|conflict|revision/i.test(error.message);
      failedConflict = conflict;
      setSaveStates(old => ({ ...old, ...Object.fromEntries(changes.map(change => [change.id, "error" as SaveState])) }));
      setSaveErrors(old => ({ ...old, ...Object.fromEntries(changes.map(change => [change.id, text])) }));
      setSaveConflict(conflict);
      setMessage(conflict ? "This schedule changed elsewhere. Your edits are preserved; reload and rebase them before saving." : "Save failed. Your edits are preserved; retry when ready.");
      if (undoRestore) undoBatchesRef.current[projectId] = [...(undoBatchesRef.current[projectId] || []), undoRestore];
      return false;
    } finally {
      inFlightSaveRef.current = false;
      if (saveSucceeded && !failedConflict && Object.keys(draftsRef.current).length) setTimeout(() => void flushDrafts(), 30);
    }
  };
  const edit = (task: Task, field: Field, raw: unknown) => {
    if (!canEdit || rowKind(task) !== "task") return;
    let value: unknown = raw;
    if ((field === "startDate" || field === "endDate") && value) {
      const otherValue = drafts[task.id]?.[field === "startDate" ? "endDate" : "startDate"];
      const otherDate = otherValue === undefined ? field === "startDate" ? task.endDate : task.startDate : String(otherValue);
      if (otherDate && (field === "startDate" ? String(value) > otherDate : String(value) < otherDate)) {
        setMessage("Planned completion must be on or after planned start.");
        return;
      }
    }
    if (field === "progressPercentage") value = String(Math.max(0, Math.min(100, Number(raw) || 0)));
    const patch: SchedulePatch = field === "owner"
      ? { owner: String(value || ""), assignedTo: workspace?.members.find(member => member.name === String(value || ""))?.id || null }
      : { [field]: value } as SchedulePatch;
    if (field === "status" && value === "completed") {
      setDrafts(old => ({ ...old, [task.id]: { ...old[task.id], status: value as string, progressPercentage: "100", actualCompletionDate: task.actualCompletionDate || today } }));
      return;
    }
    setDrafts(old => ({ ...old, [task.id]: { ...old[task.id], ...patch } }));
    if (schedule?.baselineLockedAt && (field === "startDate" || field === "endDate") &&
      String(value || "") !== fieldValue(task, field)) {
      setReasonModal({ changes: [{ id: task.id, revision: task.revision || 0, changes: patch }], reason: "", originalDrafts: draftsRef.current });
    }
  };
  const cancelReasonEdit = () => {
    if (!reasonModal) return;
    setDrafts(reasonModal.originalDrafts || {});
    if (reasonModal.undoBatch) undoBatchesRef.current[projectId] = [...(undoBatchesRef.current[projectId] || []), reasonModal.undoBatch];
    setReasonModal(null);
  };
  const valueOf = (task: Task, field: string) => {
    const draftValue = drafts[task.id]?.[field as Field];
    if (draftValue !== undefined) return String(draftValue ?? "");
    if (field === "owner" && !task.owner && task.assignedTo) return workspace?.members.find(member => member.id === task.assignedTo)?.name || "";
    return field === "status" ? normalizedStatus(task) : fieldValue(task, field);
  };
  const undo = async () => {
    const entries = Object.entries(drafts);
    if (entries.length) {
      setDrafts({});
      setSaveStates({});
      setSaveErrors({});
      setMessage("Unsaved edits discarded.");
      return;
    }
    const stack = undoBatchesRef.current[projectId] || [];
    const batch = stack[stack.length - 1];
    if (!batch) return setMessage("No successful schedule edit from this session is available to undo.");
    const latest = new Map((latestWorkspaceRef.current?.tasks || []).map(task => [task.id, task]));
    const changedElsewhere = Object.entries(batch.expectedRevisions).some(([id, revision]) => latest.get(id)?.revision !== revision);
    if (changedElsewhere) return setMessage("This edit has newer changes. Reload the latest schedule before undoing it.");
    undoBatchesRef.current[projectId] = stack.slice(0, -1);
    const changes = Object.entries(batch.inverse).map(([id, changes]) => ({ id, revision: batch.expectedRevisions[id], changes }));
    const originalDrafts = draftsRef.current;
    setDrafts(old => {
      const next = { ...old };
      Object.entries(batch.inverse).forEach(([id, patch]) => { next[id] = { ...next[id], ...patch }; });
      return next;
    });
    const hasLockedDate = !!schedule?.baselineLockedAt && changes.some(change => (change.changes.startDate !== undefined || change.changes.endDate !== undefined));
    if (hasLockedDate) setReasonModal({ changes, reason: "", undoBatch: batch, originalDrafts });
    else void flushDrafts(batch.inverse, undefined, false, batch);
  };
  const projectSwitch = (next: string) => {
    if (next === projectId) return;
    if (actionsBlocked) {
      setMessage("Project switch paused so your unsaved edits are not lost. Wait for Saved, or use Undo to discard them.");
      return;
    }
    setSaveErrors({}); setSaveStates({}); setProjectId(next); scheduleHref(next);
  };
  const exportReport = async (format: "xlsx" | "pdf", report: string) => {
    if (!requireSettled()) return;
    try {
      const res = await apiRequest("GET", `${API}/${projectId}/export?format=${format}&report=${report}&view=${view}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = `schedule-${report}-${view}.${format}`; link.click(); URL.revokeObjectURL(url);
      setMessage(`${view === "simple" ? "Simple" : "Detailed"} ${report} ${format.toUpperCase()} downloaded.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Export failed."); }
  };
  const resetView = () => {
    setTab("Schedule"); setView("simple"); setSearchText(""); setFilterValues({});
    setGrouping("source"); setSortMode("source"); setCollapsed(new Set());
    setShowExcluded(false); setShowOverdue(false); setSelected(new Set());
    setBulkStatus("");
    setMessage("Default Simple View restored. Task data and unsaved edits are unchanged.");
    if (tableRef.current) { tableRef.current.scrollTop = 0; tableRef.current.scrollLeft = 0; }
    const resetParams = new URLSearchParams(search);
    resetParams.delete("showOverdue"); resetParams.delete("taskId");
    setLocation(`${window.location.pathname}?${resetParams.toString()}`, { replace: true });
  };
  const downloadBlankTemplate = async () => {
    try {
      const res = await apiRequest("GET", `${API}/${projectId}/template`);
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url; link.download = "blank-project-schedule.xlsx"; link.click();
      URL.revokeObjectURL(url);
      setMessage("Blank template downloaded. Start and completion dates are empty; existing project dates are unchanged.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Template download failed."); }
  };
  const initialize = async (confirm = false) => {
    if (!requireSettled()) return;
    try {
      const result = await (await apiRequest("POST", `${API}/${projectId}/initialize`, confirm ? { confirm: true } : {})).json();
      if (confirm) { setInitPreview(null); await refreshWorkspace(); setMessage("Checklist added to this project."); }
      else setInitPreview(result);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Checklist could not be loaded."); }
  };
  const sendImport = async (confirm = false, fileOverride?: File) => {
    if (!requireSettled()) return;
    const file = fileOverride || importFile;
    if (!file) return setImportError("Choose an Excel or CSV file first.");
    if (file.size > 5 * 1024 * 1024) return setImportError("This file is larger than 5 MB.");
    setImportBusy(true); setImportError("");
    try {
      const body = new FormData();
      body.append("file", file);
      if (confirm && importPreview) body.append("confirmToken", importPreview.token);
      const response = await fetch(`${API}/${projectId}/import`, { method: "POST", body, credentials: "include" });
      if (!response.ok) throw new Error(`${response.status}: ${(await response.text()) || "Import preview failed."}`);
      const result = await response.json();
      if (confirm) {
        setImportPreview(null); setImportFile(null); setMessage("Schedule import confirmed.");
        await refreshWorkspace();
      } else setImportPreview(result);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Import could not be previewed.");
    } finally { setImportBusy(false); }
  };
  const addTask = async () => {
    if (!requireSettled()) return;
    const name = window.prompt("Task name");
    if (!name?.trim()) return;
    try {
      await apiRequest("POST", `${API}/${projectId}/tasks`, { name: name.trim() });
      await refreshWorkspace(); setMessage("Task added.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Task could not be added."); }
  };
  const bulkApply = async (patch: SchedulePatch) => {
    if (!requireSettled()) return;
    const changes: ScheduleChange[] = Array.from(selected).flatMap(id => {
      const task = taskById.get(id);
      return task && rowKind(task) === "task" ? [{ id, revision: task.revision || 0, changes: patch }] : [];
    });
    if (!changes.length) return;
    const saved = await flushDrafts(Object.fromEntries(changes.map(change => [change.id, change.changes])));
    if (saved) { setSelected(new Set()); setMessage(`${changes.length} rows updated.`); }
  };
  const acknowledge = async (ids: string[]) => {
    if (!requireSettled()) return;
    if (!ids.length) return;
    try {
      await apiRequest("POST", `${API}/${projectId}/review/ack`, { ids, revisions: Object.fromEntries(ids.map(id => [id, taskById.get(id)?.revision || 0])) });
      await refreshWorkspace(); setMessage(`${ids.length} review item${ids.length === 1 ? "" : "s"} acknowledged. Status history is unchanged.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Review acknowledgement failed."); }
  };
  const completeReview = async () => {
    if (!requireSettled()) return;
    setReviewBusy(true);
    try {
      await apiRequest("POST", `${API}/${projectId}/review/complete`, { periodStart: workspace?.review.periodStart || today });
      await refreshWorkspace(); setMessage("Review period completed.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Complete or acknowledge every outstanding review item first."); }
    finally { setReviewBusy(false); }
  };
  const updateInterval = async (days: number) => {
    if (!requireSettled()) return;
    setReviewInterval(days);
    try { await apiRequest("PATCH", `${API}/${projectId}/settings`, { reviewIntervalDays: days }); await refreshWorkspace(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Review interval could not be saved."); }
  };
  const lockBaseline = async () => {
    if (!requireSettled()) return;
    if (!window.confirm("Lock the signed-off planned dates? After locking, any change to a planned date will ask for a reason.")) return;
    try { await apiRequest("POST", `${API}/${projectId}/baseline`, { action: "lock", confirmed: true }); await refreshWorkspace(); setMessage("Planned dates locked. Future date changes will ask for a reason."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Baseline could not be locked."); }
  };
  const loadHistory = async () => {
    try { setHistory(await (await apiRequest("GET", `${API}/${projectId}/history`)).json()); }
    catch (error) { setMessage(error instanceof Error ? error.message : "History could not be loaded."); }
  };
  const runAlerts = async () => {
    if (!requireSettled()) return;
    try { await apiRequest("POST", `${API}/${projectId}/alerts/run`, {}); await refreshWorkspace(); setMessage("Alert conditions recalculated."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Alerts could not be recalculated."); }
  };
  const pasteTable = async (event: React.ClipboardEvent<HTMLDivElement>) => {
    if (tab !== "Schedule" || !canEdit) return;
    const pasted = event.clipboardData.getData("text/plain");
    if (!pasted.includes("\t") && !pasted.includes("\n")) return;
    event.preventDefault();
    const lines = pasted.replace(/\r/g, "").replace(/\n$/, "").split("\n").map(line => line.split("\t"));
    const visibleColumns = view === "simple" ? COLUMNS.filter(column => SIMPLE_FIELDS.includes(column.field as Field)) : COLUMNS;
    const target = event.target as HTMLElement;
    const targetCell = target.closest("td");
    const targetRow = target.closest("tr");
    const table = tableRef.current?.querySelector("table");
    const bodyRows = Array.from(table?.tBodies[0]?.rows || []);
    const startRow = targetRow ? bodyRows.indexOf(targetRow) : -1;
    const startColumn = targetCell ? targetCell.cellIndex - 1 : -1;
    if (startRow < 0 || startColumn < 0) {
      setMessage("Paste must begin in a schedule data cell.");
      return;
    }
    const patches: Record<string, SchedulePatch> = {};
    const errors: string[] = [];
    lines.forEach((line, rowOffset) => {
      const targetGridRow = bodyRows[startRow + rowOffset];
      const taskId = targetGridRow?.dataset.taskId;
      const task = taskId ? taskById.get(taskId) : undefined;
      if (!targetGridRow) {
        errors.push(`Row ${startRow + rowOffset + 1}: paste extends beyond the displayed schedule.`);
        return;
      }
      if (!task || rowKind(task) !== "task") {
        errors.push(`Row ${startRow + rowOffset + 1}: headings, LINK references, and grouping rows are read-only.`);
        return;
      }
      line.forEach((cell, columnOffset) => {
        const column = visibleColumns[startColumn + columnOffset];
        if (!column) {
          errors.push(`${task.name}: paste extends beyond the ${view} view columns.`);
          return;
        }
        if (!column.editable || column.field === "serial" || column.field === "duration" || column.field === "lastStatusAt") {
          errors.push(`${task.name} · ${column.label}: this column is read-only.`);
          return;
        }
        const field = column.field as Field;
        let value: unknown = cell;
        if (field === "status") {
          const normalized = STATUS_OPTIONS.find(([key, label]) => key.toLowerCase() === cell.trim().toLowerCase() || label.toLowerCase() === cell.trim().toLowerCase());
          if (!normalized) {
            errors.push(`${task.name} · ${column.label}: use Not Started, In Progress, On Hold, Completed, or Not Applicable.`);
            return;
          }
          value = normalized[0];
        }
        if (field === "progressPercentage") {
          const numeric = Number(cell.trim());
          if (!cell.trim() || Number.isNaN(numeric) || numeric < 0 || numeric > 100) {
            errors.push(`${task.name} · ${column.label}: enter a percentage from 0 to 100.`);
            return;
          }
          value = String(Number(numeric.toFixed(2)));
        }
        if (["startDate", "endDate", "actualStartDate", "actualCompletionDate", "revisedExpectedDate"].includes(field)) {
          if (cell.trim() && !validISODate(cell.trim())) {
            errors.push(`${task.name} · ${column.label}: enter a valid date as YYYY-MM-DD.`);
            return;
          }
          value = cell.trim() || null;
        }
        if (field === "name" && !String(value).trim()) {
          errors.push(`${task.name} · ${column.label}: task description cannot be blank.`);
          return;
        }
        const patch = patches[task.id] || {};
        if (field === "owner") {
          const owner = String(value || "").trim();
          Object.assign(patch, { owner, assignedTo: workspace?.members.find(member => member.name === owner)?.id || null });
        } else (patch as Record<string, unknown>)[field] = value;
        patches[task.id] = patch;
      });
    });
    const combined: Record<string, SchedulePatch> = { ...draftsRef.current };
    Object.entries(patches).forEach(([id, patch]) => { combined[id] = { ...combined[id], ...patch }; });
    if (Object.keys(combined).length > 5000) errors.push("This paste exceeds the 5,000-row atomic update limit.");
    for (const [id, patch] of Object.entries(combined)) {
      const task = taskById.get(id);
      const start = patch.startDate === undefined ? task?.startDate : patch.startDate;
      const end = patch.endDate === undefined ? task?.endDate : patch.endDate;
      if (start && end && end < start) errors.push(`${task?.name || id}: planned completion is before planned start.`);
    }
    if (errors.length) { setMessage(`Paste not saved: ${errors.slice(0, 5).join(" ")}`); return; }
    setDrafts(combined);
    const lockedDates = schedule?.baselineLockedAt && Object.entries(patches).some(([id, patch]) => {
      const task = taskById.get(id);
      return (patch.startDate !== undefined && patch.startDate !== task?.startDate) || (patch.endDate !== undefined && patch.endDate !== task?.endDate);
    });
    if (lockedDates) {
      const changes = Object.entries(combined).map(([id, changes]) => ({ id, revision: taskById.get(id)?.revision || 0, changes }));
      setReasonModal({ changes, reason: "", originalDrafts: draftsRef.current });
      setMessage("Enter a reason to save this atomic paste against the locked baseline.");
    } else setMessage(`${Object.keys(patches).length} rows validated. Saving as one atomic batch…`);
  };
  const sortedTasks = useMemo(() => {
    let rows = tasks.filter(task => {
      const kind = rowKind(task);
      if (kind === "reference") return true;
      if (kind === "heading") return true;
      if (task.included === false && !showExcluded) return false;
      return true;
    });
    const q = searchText.trim().toLowerCase();
    if (q) rows = rows.filter(task => `${task.name} ${task.description || ""} ${task.remarks || ""} ${task.category || ""} ${task.room || ""}`.toLowerCase().includes(q));
    rows = rows.filter(task => {
      const kind = rowKind(task);
      if (kind !== "task") return true;
      return FILTERS.every(filter => {
        const selectedValue = filterValues[filter];
        if (!selectedValue) return true;
        if (filter === "status") return normalizedStatus(task) === selectedValue;
        if (filter === "alert") return taskAlertsFor(task, today, interval).includes(selectedValue as never);
        if (filter === "owner" && selectedValue === "_unassigned") return !task.assignedTo;
        if (filter === "owner") return String(task.owner || workspace?.members.find(member => member.id === task.assignedTo)?.name || "") === selectedValue;
        return String((task as any)[filter] || "Unassigned") === selectedValue;
      }) && (!showOverdue || taskAlertsFor(task, today, interval).includes("overdue"));
    });
    if (sortMode === "date") rows = [...rows].sort((a, b) => (a.startDate || "9999").localeCompare(b.startDate || "9999"));
    if (sortMode === "category") rows = [...rows].sort((a, b) => (a.category || "").localeCompare(b.category || "") || (a.rowIndex || 0) - (b.rowIndex || 0));
    if (sortMode === "subcategory") rows = [...rows].sort((a, b) => (a.subcategory || "").localeCompare(b.subcategory || "") || (a.rowIndex || 0) - (b.rowIndex || 0));
    if (sortMode === "phase") rows = [...rows].sort((a, b) => (a.phase || "").localeCompare(b.phase || "") || (a.rowIndex || 0) - (b.rowIndex || 0));
    if (sortMode === "room") rows = [...rows].sort((a, b) => (a.room || "").localeCompare(b.room || "") || (a.rowIndex || 0) - (b.rowIndex || 0));
    if (sortMode === "owner") rows = [...rows].sort((a, b) => (a.owner || "").localeCompare(b.owner || "") || (a.rowIndex || 0) - (b.rowIndex || 0));
    if (sortMode === "status") rows = [...rows].sort((a, b) => normalizedStatus(a).localeCompare(normalizedStatus(b)) || (a.rowIndex || 0) - (b.rowIndex || 0));
    if (sortMode === "alert") rows = [...rows].sort((a, b) => taskAlertsFor(a, today, interval).join().localeCompare(taskAlertsFor(b, today, interval).join()) || (a.rowIndex || 0) - (b.rowIndex || 0));
    return rows;
  }, [tasks, searchText, filterValues, showExcluded, sortMode, showOverdue, today, interval]);
  const filteredTasks = sortedTasks;
  const grouped = useMemo(() => {
    if (grouping === "source") {
      let hideChildren = false;
      const rows = filteredTasks.filter(task => {
        if (rowKind(task) === "heading") {
          hideChildren = collapsed.has(task.id);
          return true;
        }
        return !hideChildren;
      });
      return [{ title: "", rows }];
    }
    const groups = new Map<string, Task[]>();
    filteredTasks.forEach(task => {
      const key = rowKind(task) === "heading" ? task.name : String((task as any)[grouping] || "Unassigned");
      groups.set(key, [...(groups.get(key) || []), task]);
    });
    return Array.from(groups.entries()).map(([title, rows]) => ({ title, rows }));
  }, [filteredTasks, grouping, collapsed]);
  const activeTasks = tasks.filter(applicable);
  const unassignedTasks = tasks.filter(task => outstanding(task) && !task.assignedTo);
  const alertCounts = Object.entries(ALERT_LABELS).map(([key, label]) => ({ key, label, count: tasks.filter(task => taskAlertsFor(task, today, interval).includes(key as never)).length }));
  const outstandingTasks = tasks.filter(outstanding);
  const reviewTasks = outstandingTasks;
  const categoryProgress = (field: "category" | "room") => {
    const keys = unique(activeTasks.map(task => task[field]));
    if (activeTasks.some(task => !task[field]) && !keys.includes("Unassigned")) keys.push("Unassigned");
    return keys.map(key => {
    const rows = activeTasks.filter(task => (task[field] || "Unassigned") === key);
    return { key, rows, progress: rows.length ? Math.round(rows.reduce((sum, task) => sum + Number(task.progressPercentage || 0), 0) / rows.length) : 0 };
    });
  };
  const metricFilter = (type: string) => {
    setTab("Schedule");
    setFilterValues({ alert: type });
    setShowOverdue(type === "overdue");
  };
  const openTask = (id: string) => {
    setTab("Schedule"); setSearchText(""); setFilterValues({}); setShowOverdue(false);
    const p = new URLSearchParams(window.location.search); p.set("taskId", id);
    setLocation(`${window.location.pathname}?${p}`);
  };
  const fieldOptions = (filter: typeof FILTERS[number]) => {
    if (filter === "status") return STATUS_OPTIONS.map(([value, label]) => ({ value, label }));
    if (filter === "alert") return Object.entries(ALERT_LABELS).map(([value, label]) => ({ value, label }));
    if (filter === "owner") return [...unique(tasks.map(task => task.owner || workspace?.members.find(m => m.id === task.assignedTo)?.name)), { value: "_unassigned", label: "Unassigned" }];
    if (filter === "category") return unique(tasks.map(task => task.category || "Unassigned"));
    if (filter === "room") return unique(tasks.map(task => task.room || "Unassigned"));
    if (filter === "phase") return unique(tasks.map(task => task.phase || "Unassigned"));
    return unique(tasks.map(task => task.subcategory || "Unassigned"));
  };

  if (projectsQuery.isLoading) return <main className="sched-shell"><div className="sched-loading"><div className="sched-skeleton sched-title-skeleton" /><div className="sched-skeleton sched-toolbar-skeleton" /><div className="sched-skeleton sched-table-skeleton" /></div></main>;
  if (projectsQuery.isError) return <main className="sched-shell"><div className="sched-empty"><AlertTriangle /><h2>Projects didn’t load</h2><p>Check your connection, then try again.</p><button onClick={() => void projectsQuery.refetch()}>Retry</button></div></main>;

  return <main className="sched-shell">
    <header className="sched-header">
      <div className="sched-title-block">
        <div className="sched-kicker">PROJECT WORKSPACE <span /></div>
        <h1>Project scheduling</h1>
        <p>One shared plan for the studio and the people building it.</p>
      </div>
      <div className="sched-project-control">
        <label htmlFor="sched-project">PROJECT</label>
        <select id="sched-project" value={projectId} onChange={event => projectSwitch(event.target.value)}>
          <option value="">Select a project</option>
          {projectsQuery.data?.map(project => <option key={project.id} value={project.id}>{project.projectName}</option>)}
        </select>
      </div>
    </header>
    {!projectId ? <section className="sched-empty sched-project-empty"><CalendarDays /><h2>Choose a project to open its schedule</h2><p>Pick a project above to review the plan, update work, and see what needs attention.</p></section> :
      workspaceQuery.isLoading ? <section className="sched-loading"><div className="sched-skeleton sched-toolbar-skeleton" /><div className="sched-skeleton sched-table-skeleton" /></section> :
      workspaceQuery.isError ? <section className="sched-empty"><AlertTriangle /><h2>Schedule unavailable</h2><p>{workspaceQuery.error instanceof Error ? workspaceQuery.error.message : "The project schedule could not be loaded."}</p><button onClick={() => void workspaceQuery.refetch()}>Retry</button></section> :
      !workspace ? <div className="sched-loading"><div className="sched-skeleton sched-table-skeleton" /></div> :
      <Fragment>
        <div className="sched-workspace-head">
          <div className="sched-project-name"><span className="sched-dot" />{projectsQuery.data?.find(project => project.id === projectId)?.projectName || "Project schedule"}<small>{tasks.filter(task => rowKind(task) === "task").length} checklist rows</small></div>
          <div className="sched-save-cluster" aria-live="polite">
              {failedCount > 0 ? <><span className="sched-save-state is-error"><AlertTriangle size={14} /> Save failed · edits kept</span>{saveConflict ? <button className="sched-quiet-button" onClick={() => void reloadAndRebase()}>Reload &amp; rebase</button> : <button className="sched-quiet-button" onClick={() => void flushDrafts()}>Retry</button>}</> :
              pendingCount > 0 || dirtyCount ? <span className="sched-save-state is-saving"><LoaderCircle size={14} className="sched-spin" /> Saving {dirtyCount} edits</span> :
                <span className="sched-save-state is-saved"><Check size={14} /> Saved</span>}
            <button className="sched-quiet-button" onClick={() => void undo()} disabled={!canEdit || inFlightSaveRef.current} title={dirtyCount > 0 ? "Discard unsaved edits" : "Undo the latest saved schedule change"}><Undo2 size={15} /> Undo</button>
            <button className="sched-quiet-button" onClick={resetView} title="Return to Simple View, clear filters and restore original order"><RefreshCw size={15} /> Reset view</button>
            {tasks.length > 0 && (schedule?.baselineLockedAt
              ? <span className="sched-lock-badge" title="Signed-off dates are locked; changing a planned date requires a reason"><LockKeyhole size={13} /> Dates locked</span>
              : canEdit && <button type="button" className="sched-quiet-button" onClick={() => void lockBaseline()} disabled={actionsBlocked} title="Lock planned dates after sign-off so future date changes require a reason"><LockKeyhole size={14} /> Lock dates</button>)}
          </div>
        </div>
        {message && <div className="sched-message" role="status">{message}<button onClick={() => setMessage("")} aria-label="Dismiss message"><X size={15} /></button></div>}
        <nav className="sched-tabs" aria-label="Schedule views">
          {TABS.map(({ name, icon: Icon }) => <button key={name} className={tab === name ? "is-active" : ""} onClick={() => setTab(name)}><Icon size={16} />{name}{name === "Quick Update" && workspace.review.remainingIds.length > 0 && <b>{workspace.review.remainingIds.length}</b>}</button>)}
        </nav>
        {tasks.length === 0 ? <section className="sched-empty sched-first-run"><div className="sched-empty-mark"><ListChecks /></div><span className="sched-eyebrow">START WITH THE STUDIO CHECKLIST</span><h2>A clear plan begins with a good first list.</h2><p>Enter dates in the app, or download the blank Excel checklist, fill in its empty start and completion dates, and import it here.</p><button className="sched-primary-button" disabled={actionsBlocked} onClick={() => void initialize(false)}><Plus size={16} /> Preview checklist</button><button className="sched-tool-button" onClick={() => void downloadBlankTemplate()}><Download size={15} /> Download blank template</button><button className="sched-tool-button" disabled={!canEdit || actionsBlocked || importBusy} onClick={() => importInputRef.current?.click()}><Upload size={15} /> Import filled template</button></section> :
          <>
            {tab === "Schedule" && <section className="sched-pane">
              <div className="sched-toolbar">
                <div className="sched-search"><Search size={16} /><input value={searchText} onChange={event => setSearchText(event.target.value)} placeholder="Find a task, room, or note" aria-label="Search schedule" /></div>
                <button className={`sched-view-switch ${view === "simple" ? "selected" : ""}`} onClick={() => setView("simple")}>Simple</button>
                <button className={`sched-view-switch ${view === "detailed" ? "selected" : ""}`} onClick={() => setView("detailed")}>Detailed</button>
                <button className="sched-tool-button" onClick={addTask} disabled={!canEdit || actionsBlocked}><Plus size={15} /> Add task</button>
                <div className="sched-menu" ref={exportMenuRef}>
                  <button type="button" className="sched-tool-button" aria-expanded={openMenu === "export"} aria-haspopup="menu" onClick={() => setOpenMenu(current => current === "export" ? null : "export")}><Download size={15} /> Export</button>
                  {openMenu === "export" && <div className="sched-menu-pop" role="menu" onClick={event => { if ((event.target as HTMLElement).closest("button, a")) setOpenMenu(null); }}>
                    <p>Export layout: <strong>{view === "simple" ? "Simple · 6 fields" : "Detailed"}</strong></p>
                    <button type="button" onClick={() => void downloadBlankTemplate()}><Download size={14} /> Download blank template</button>
                    {["complete", "overdue", "upcoming", "weekly", "category", "baseline", "gantt"].map(report => <div key={report}><b>{report[0].toUpperCase() + report.slice(1)}</b><button type="button" disabled={actionsBlocked} onClick={() => void exportReport("xlsx", report)}>XLSX</button><button type="button" disabled={actionsBlocked} onClick={() => void exportReport("pdf", report)}>PDF</button></div>)}
                  </div>}
                </div>
                <div className="sched-menu" ref={moreMenuRef}>
                  <button type="button" className="sched-tool-button" aria-expanded={openMenu === "more"} aria-haspopup="menu" onClick={() => setOpenMenu(current => current === "more" ? null : "more")}><Settings2 size={15} /> More</button>
                  {openMenu === "more" && <div className="sched-menu-pop" role="menu" onClick={event => { if ((event.target as HTMLElement).closest("button, a")) setOpenMenu(null); }}>
                    <button type="button" disabled={actionsBlocked} onClick={() => void initialize(false)}><RefreshCw size={14} /> Preview checklist additions</button>
                    <button type="button" disabled={!canEdit || importBusy || actionsBlocked} onClick={() => importInputRef.current?.click()}><Upload size={14} /> Import file</button>
                    <button type="button" onClick={() => void lockBaseline()} disabled={!canEdit || !!schedule?.baselineLockedAt || actionsBlocked}><LockKeyhole size={14} />{schedule?.baselineLockedAt ? "Baseline locked" : "Lock baseline"}</button>
                    <button type="button" onClick={() => void loadHistory()}><History size={14} /> View history</button>
                    <button type="button" disabled={actionsBlocked} onClick={() => void runAlerts()}><RefreshCw size={14} /> Recalculate alerts</button>
                    {originalUploads.map(item => <a key={item.id} className="sched-original-download" href={`/api/schedules/${encodeURIComponent(item.id)}/download-original`} download><Download size={13} /> Download original · {item.fileName}</a>)}
                    {onLegacyTools && legacyUploads.length > 0 && <button type="button" disabled={actionsBlocked} onClick={() => { if (requireSettled()) onLegacyTools(); }}><ListChecks size={14} /> Original scheduling tools</button>}
                  </div>}
                </div>
              </div>
              <div className="sched-filter-line">
                <Filter size={15} />
                {FILTERS.map(filter => <select key={filter} aria-label={`Filter by ${filter}`} value={filterValues[filter] || ""} onChange={event => setFilterValues(old => ({ ...old, [filter]: event.target.value }))}>
                  <option value="">{filter === "alert" ? "All alerts" : `All ${filter === "owner" ? "people" : `${filter}s`}`}</option>
                  {fieldOptions(filter).map(option => typeof option === "string" ? <option key={option} value={option}>{option}</option> : <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>)}
                <select aria-label="Group schedule" value={grouping} onChange={event => setGrouping(event.target.value)}><option value="source">Original order</option><option value="phase">Group by phase</option><option value="category">Group by category</option><option value="room">Group by room</option></select>
                <select aria-label="Sort schedule" value={sortMode} onChange={event => setSortMode(event.target.value)}><option value="source">Source order</option><option value="date">Planned start</option><option value="category">Category</option><option value="subcategory">Subcategory</option><option value="phase">Phase</option><option value="room">Room</option><option value="owner">Responsible person</option><option value="status">Status</option><option value="alert">Alert</option></select>
                <label className="sched-check-label"><input type="checkbox" checked={showExcluded} onChange={event => setShowExcluded(event.target.checked)} /> Show excluded</label>
                <label className="sched-check-label"><input type="checkbox" checked={showOverdue} onChange={event => setShowOverdue(event.target.checked)} /> Overdue only</label>
              </div>
              <datalist id="sched-members">{workspace.members.map(member => <option key={member.id} value={member.name} />)}</datalist>
                {selected.size > 0 && <div className="sched-bulkbar"><strong>{selected.size} selected</strong><select disabled={actionsBlocked} value={bulkStatus} onChange={event => setBulkStatus(event.target.value)}><option value="">Set status…</option>{STATUS_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><button disabled={!bulkStatus || actionsBlocked} onClick={() => void bulkApply({ status: bulkStatus, ...(bulkStatus === "completed" ? { progressPercentage: "100", actualCompletionDate: today } : {}) })}>Apply status</button><button disabled={actionsBlocked} onClick={() => void bulkApply({ included: false })}>Exclude</button><button disabled={actionsBlocked} onClick={() => void bulkApply({ included: true })}>Restore</button><button disabled={actionsBlocked} onClick={() => void bulkApply({ status: "not_applicable" })}>Not applicable</button><button disabled={actionsBlocked} onClick={() => setSelected(new Set())} aria-label="Clear selection"><X size={15} /></button></div>}
              <div className="sched-grid-wrap" ref={tableRef} onPaste={pasteTable} onKeyDown={event => {
                const target = event.target as HTMLElement;
                const key = event.key;
                if (!["Enter", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(key)) return;
                if (target instanceof HTMLTextAreaElement || (target instanceof HTMLSelectElement && key !== "Enter")) return;
                if (target instanceof HTMLInputElement && ["text", "date"].includes(target.type) && key !== "Enter") return;
                const row = target.closest("tr");
                const cells = Array.from(row?.querySelectorAll<HTMLElement>('input[aria-label]:not([disabled]), select[aria-label]:not([disabled])') || []);
                const index = cells.indexOf(target);
                if (index < 0) return;
                let next: HTMLElement | undefined;
                if (key === "ArrowLeft" || key === "ArrowRight") next = cells[index + (key === "ArrowRight" ? 1 : -1)];
                else {
                  let nextRow = key === "ArrowUp" ? row?.previousElementSibling : row?.nextElementSibling;
                  while (nextRow) {
                    const rowCells = Array.from(nextRow.querySelectorAll<HTMLElement>('input[aria-label]:not([disabled]), select[aria-label]:not([disabled])'));
                    if (rowCells.length) { next = rowCells[Math.min(index, rowCells.length - 1)]; break; }
                    nextRow = key === "ArrowUp" ? nextRow.previousElementSibling : nextRow.nextElementSibling;
                  }
                }
                if (next) { event.preventDefault(); next.focus(); }
              }}>
                {filteredTasks.filter(task => rowKind(task) === "task").length === 0 ? <div className="sched-grid-empty"><Search /><strong>{filteredTasks.length ? "No schedulable tasks match" : "No rows match those filters"}</strong><span>{filteredTasks.length ? `${filteredTasks.filter(task => rowKind(task) === "heading").length} headings and ${filteredTasks.filter(task => rowKind(task) === "reference").length} LINK reference rows remain; they are not task work.` : "Try clearing a filter or changing your search."}</span><button onClick={() => { setFilterValues({}); setSearchText(""); setShowOverdue(false); }}>Clear filters</button></div> :
                <table className={`sched-grid ${view === "simple" ? "is-simple" : ""}`} style={{ minWidth: 36 + (view === "simple" ? COLUMNS.filter(column => SIMPLE_FIELDS.includes(column.field as Field)) : COLUMNS).reduce((sum, column) => sum + column.width, 0) }}>
                  <colgroup><col style={{ width: 36 }} />{(view === "simple" ? COLUMNS.filter(column => SIMPLE_FIELDS.includes(column.field as Field)) : COLUMNS).map(column => <col key={column.field} style={{ width: column.width }} />)}</colgroup>
                  <thead><tr><th className="sched-sticky-check"><input aria-label="Select visible rows" type="checkbox" checked={filteredTasks.filter(t => rowKind(t) === "task").length > 0 && filteredTasks.filter(t => rowKind(t) === "task").every(t => selected.has(t.id))} onChange={event => setSelected(event.target.checked ? new Set(filteredTasks.filter(t => rowKind(t) === "task").map(t => t.id)) : new Set())} /></th>{(view === "simple" ? COLUMNS.filter(column => SIMPLE_FIELDS.includes(column.field as Field)) : COLUMNS).map((column, col) => <th key={column.field} style={{ minWidth: column.width }} className={column.field === "name" ? "sched-sticky-description" : column.field === "serial" ? "sched-sticky-serial" : ""}>{column.label}</th>)}</tr></thead>
                  <tbody>{grouped.map(group => <Fragment key={group.title || "all"}>
                    {group.title && <tr className="sched-group-row"><td colSpan={(view === "simple" ? 7 : 17)}><button onClick={() => setCollapsed(old => { const next = new Set(old); next.has(group.title) ? next.delete(group.title) : next.add(group.title); return next; })}>{collapsed.has(group.title) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}{group.title}<span>{group.rows.filter(row => rowKind(row) === "task").length} rows</span></button></td></tr>}
                    {!collapsed.has(group.title) && group.rows.map(task => {
                      const kind = rowKind(task), alerts = taskAlertsFor(task, today, interval), excluded = task.included === false;
                      const columns = view === "simple" ? COLUMNS.filter(column => SIMPLE_FIELDS.includes(column.field as Field)) : COLUMNS;
                      return <tr id={`schedule-row-${task.id}`} data-task-id={task.id} key={task.id} className={`${kind !== "task" ? `is-${kind}` : ""} ${excluded ? "is-excluded" : ""} ${alerts.includes("overdue") ? "is-overdue" : ""} ${alerts.includes("delayed") ? "is-delayed" : ""} ${params.get("taskId") === task.id ? "is-highlighted" : ""}`}>
                        <td className="sched-sticky-check">{kind === "task" ? <input type="checkbox" aria-label={`Select ${task.name}`} checked={selected.has(task.id)} onChange={event => setSelected(old => { const next = new Set(old); event.target.checked ? next.add(task.id) : next.delete(task.id); return next; })} /> : null}</td>
                        {columns.map(column => {
                          const field = column.field;
                          if (kind !== "task" && field !== "name" && field !== "serial") return <td key={field} />;
                          if (field === "serial") return <td key={field} className="sched-serial sched-sticky-serial">{kind === "task" ? task.rowIndex != null ? task.rowIndex + 1 : "—" : ""}</td>;
                          if (field === "duration") return <td key={field} className="sched-readonly">{kind !== "task" ? "" : durationDays(task.startDate, task.endDate) ?? "—"}{kind === "task" && task.startDate && task.endDate ? "d" : ""}</td>;
                          if (field === "lastStatusAt") return <td key={field} className="sched-readonly">{kind === "task" ? formatDay(task.lastStatusAt) : ""}</td>;
                          const current = valueOf(task, field);
                          const alertsLabel = alerts.map(alert => <span key={alert} className={`sched-alert-tag alert-${alert}`}>{ALERT_LABELS[alert]}</span>);
                          const isEditable = canEdit && kind === "task" && column.editable;
                          if (field === "status") return <td key={field}><select className={`sched-cell-select status-${current || "not_started"}`} disabled={!isEditable} aria-label={`${task.name} status`} value={current || "not_started"} onChange={event => edit(task, "status", event.target.value)}>{STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>;
                          if (field === "progressPercentage") return <td key={field}><div className="sched-progress-cell"><input aria-label={`${task.name} percent complete`} disabled={!isEditable} type="number" min="0" max="100" value={current || "0"} onChange={event => edit(task, "progressPercentage", event.target.value)} /><span>%</span></div></td>;
                          if (["startDate", "endDate", "actualStartDate", "actualCompletionDate", "revisedExpectedDate"].includes(field)) return <td key={field}><input className="sched-cell-input sched-date-input" aria-label={`${task.name} ${column.label}`} disabled={!isEditable} type="date" value={current} onChange={event => edit(task, field as Field, event.target.value || null)} /></td>;
                          if (field === "name") return <td key={field} className="sched-sticky-description"><div className="sched-task-title">{kind === "heading" && grouping === "source" && <button className="sched-heading-toggle" onClick={() => setCollapsed(old => { const next = new Set(old); next.has(task.id) ? next.delete(task.id) : next.add(task.id); return next; })} aria-label={`${collapsed.has(task.id) ? "Expand" : "Collapse"} ${task.name}`}>{collapsed.has(task.id) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}</button>}{kind === "task" ? <><span className="sr-only">{task.name}</span><input className="sched-cell-input" aria-label={`${task.name} Task description`} disabled={!canEdit} value={current} onChange={event => edit(task, "name", event.target.value)} /></> : <span>{task.name}</span>}{kind === "task" && alertsLabel}{kind === "task" && alerts.includes("overdue") && originalEnd(task) && <span className="sched-delay-note">{dayDifference(today, originalEnd(task)!)}d late</span>}</div>{task.description && view === "detailed" && <small>{task.description}</small>}{view === "detailed" && task.deadlineHistory?.length ? <small>Prior deadline changes: {task.deadlineHistory.map(item => `${item.previousDeadline} → ${item.newDeadline}`).join(" · ")}</small> : null}{kind === "reference" && <small className="sched-reference-note">Reference · retained from source workbook</small>}{excluded && <small>Excluded from progress and alerts</small>}</td>;
                          return <td key={field}><input className="sched-cell-input" aria-label={`${task.name} ${column.label}`} disabled={!isEditable} type="text" list={field === "owner" ? "sched-members" : undefined} value={current} onChange={event => edit(task, field as Field, event.target.value)} /></td>;
                        })}
                      </tr>;
                    })}
                  </Fragment>)}</tbody>
                </table>}
              </div>
              <footer className="sched-grid-footer"><span>{filteredTasks.filter(t => rowKind(t) === "task").length} tasks shown · LINK reference rows are retained and never counted as work</span><span>{view === "simple" ? "Simple view · 6 fields" : "Detailed view · 16 columns"}</span></footer>
            </section>}
            {tab === "Overview" && <section className="sched-pane sched-overview">
              <div className="sched-section-heading"><div><span className="sched-eyebrow">THE PROJECT AT A GLANCE</span><h2>Where the work stands</h2></div><button className="sched-tool-button" onClick={() => setTab("Schedule")}>Open schedule <ArrowRight size={15} /></button></div>
              <div className="sched-overview-feature">
                <div className="sched-progress-ring" style={{ "--progress": `${summary.progress}%` } as React.CSSProperties}><div><strong>{summary.progress}<small>%</small></strong><span>complete</span></div></div>
                <div className="sched-overview-copy"><span className="sched-eyebrow">APPLICABLE TASK PROGRESS</span><h3>{summary.completed} of {summary.applicable} tasks complete</h3><p>Average completion across included task rows. Headings and LINK reference instructions never enter the count.</p></div>
                <div className="sched-finish-dates"><div><span>PLANNED FINISH</span><strong>{formatDay(summary.plannedFinish)}</strong></div><div><span>LATEST FORECAST</span><strong>{formatDay(summary.forecastFinish)}</strong></div></div>
              </div>
              <div className="sched-stat-grid">
                {[["Not started", summary.not_started, "not_started"], ["In progress", summary.in_progress, "in_progress"], ["On hold", summary.on_hold, "on_hold"], ["Completed", summary.completed, "completed"]].map(([label, count, key]) => <button key={String(key)} className="sched-stat" onClick={() => { setTab("Schedule"); setFilterValues({ status: String(key) }); setShowOverdue(false); }}><span>{label}</span><strong>{count}</strong><ArrowRight size={15} /></button>)}
                {alertCounts.map(({ key, label, count }) => <button key={key} className={`sched-stat alert-${key}`} onClick={() => metricFilter(key)}><span>{label}</span><strong>{count}</strong><ArrowRight size={15} /></button>)}
              </div>
              <div className="sched-breakdowns">
                {(["category", "room"] as const).map(field => <div className="sched-breakdown" key={field}><div className="sched-breakdown-head"><h3>{field === "category" ? "By category" : "By room"}</h3><span>AVERAGE COMPLETION</span></div>{categoryProgress(field).slice(0, 8).map(item => <button key={item.key} className="sched-breakdown-row" onClick={() => { setTab("Schedule"); setFilterValues({ [field]: item.key }); setShowOverdue(false); }}><span>{item.key}<small>{item.rows.filter(task => normalizedStatus(task) === "completed").length}/{item.rows.length} complete</small></span><div className="sched-mini-track"><i style={{ width: `${item.progress}%` }} /></div><strong>{item.progress}%</strong></button>)}</div>)}
              </div>
            </section>}
            {tab === "Quick Update" && <section className="sched-pane sched-review">
              <div className="sched-section-heading"><div><span className="sched-eyebrow">A SHORT CHECK-IN, NOT A SIGN-OFF</span><h2>Quick update</h2><p>Update the work, or acknowledge that you’ve reviewed it. Acknowledgement never changes status history.</p></div><div className="sched-review-settings"><label>Review every <select disabled={actionsBlocked} value={interval} onChange={event => void updateInterval(Number(event.target.value))}>{[3, 7, 14, 30].map(days => <option key={days} value={days}>{days} days</option>)}</select></label></div></div>
              <div className="sched-review-strip"><strong>{workspace.review.remainingIds.length}</strong><span>still need a review</span><span className="sched-review-next">Next review {formatDay(workspace.review.nextDue)}</span><button disabled={!workspace.review.remainingIds.length || actionsBlocked} onClick={() => void acknowledge(workspace.review.remainingIds)}>Acknowledge remaining</button><button disabled={workspace.review.remainingIds.length > 0 || reviewBusy || actionsBlocked || (!!schedule?.lastReviewAt && !workspace.review.due)} onClick={() => void completeReview()}>{reviewBusy ? "Completing…" : schedule?.lastReviewAt && !workspace.review.due ? "Review completed" : "Complete review"}</button></div>
              {workspace.reminderService && <p className="sched-reminder-note"><Clock3 size={14} />{workspace.reminderService.message}</p>}
              <div className="sched-review-list">{reviewTasks.length ? reviewTasks.map(task => <article className="sched-review-item" key={task.id}><div className="sched-review-item-copy"><div><strong>{task.name}</strong>{taskAlertsFor(task, today, interval).map(alert => <span key={alert} className={`sched-alert-tag alert-${alert}`}>{ALERT_LABELS[alert]}</span>)}</div><small>{task.category || task.phase || "Project task"} · baseline due {formatDay(originalEnd(task))}</small></div><select disabled={actionsBlocked} aria-label={`${task.name} update status`} value={valueOf(task, "status") || "not_started"} onChange={event => edit(task, "status", event.target.value)}>{STATUS_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><input disabled={actionsBlocked} aria-label={`${task.name} completion percent`} type="number" min="0" max="100" value={valueOf(task, "progressPercentage") || "0"} onChange={event => edit(task, "progressPercentage", event.target.value)} /><input disabled={actionsBlocked} aria-label={`${task.name} expected completion`} title="Revised forecast; original commitment stays unchanged" type="date" value={valueOf(task, "revisedExpectedDate")} onChange={event => edit(task, "revisedExpectedDate", event.target.value || null)} /><input disabled={actionsBlocked} aria-label={`${task.name} remarks`} placeholder="A quick note…" value={valueOf(task, "remarks")} onChange={event => edit(task, "remarks", event.target.value)} /><button className="sched-ack-button" disabled={workspace.review.remainingIds.includes(task.id) === false || actionsBlocked} onClick={() => void acknowledge([task.id])}><Check size={14} /> Acknowledge</button></article>) : <div className="sched-grid-empty"><Check /><strong>Nothing needs a review right now</strong><span>Outstanding work with a review condition will appear here.</span></div>}</div>
            </section>}
            {tab === "Alerts" && <section className="sched-pane sched-alerts">
              <div className="sched-section-heading"><div><span className="sched-eyebrow">KEEP THE ORIGINAL COMMITMENT IN VIEW</span><h2>Attention needed</h2><p>Baseline dates stay visible even when a forecast changes.</p></div><button className="sched-tool-button" onClick={() => void runAlerts()}><RefreshCw size={15} /> Recalculate</button></div>
              <div className="sched-alert-summary">{alertCounts.map(item => <button key={item.key} onClick={() => metricFilter(item.key)} className={`sched-alert-metric alert-${item.key}`}><span>{item.label}</span><strong>{item.count}</strong><ArrowRight size={15} /></button>)}</div>
              {unassignedTasks.length > 0 && <div className="sched-owner-needed"><div><strong>Responsible person needed</strong><p>{unassignedTasks.length} outstanding task{unassignedTasks.length === 1 ? " has" : "s have"} no assigned owner. No broadcast notification was sent.</p></div><button onClick={() => { setTab("Schedule"); setFilterValues({ owner: "_unassigned" }); setShowOverdue(false); }}>Review unassigned <ArrowRight size={14} /></button><div className="sched-owner-needed-list">{unassignedTasks.slice(0, 4).map(task => <button key={task.id} onClick={() => openTask(task.id)}>{task.name}</button>)}{unassignedTasks.length > 4 && <span>+{unassignedTasks.length - 4} more</span>}</div></div>}
              <AlertRows tasks={tasks} today={today} interval={interval} onTask={openTask} />
            </section>}
            {tab === "Timeline" && <section className="sched-pane sched-timeline">
              <div className="sched-section-heading"><div><span className="sched-eyebrow">READ-ONLY · SAME PROJECT TASKS</span><h2>Project timeline</h2><p>Planned dates, actual activity, current forecast, and the baseline delay in one view.</p></div><div className="sched-timeline-controls"><select aria-label="Group timeline" value={timelineGroup} onChange={event => setTimelineGroup(event.target.value as TimelineGroupMode)}><option value="phase">Group by phase</option><option value="category">Group by category</option><option value="source">Flat list (source order)</option></select><select aria-label="Filter timeline category" value={timelineCategory} onChange={event => setTimelineCategory(event.target.value)}><option value="">All categories</option>{unique(tasks.map(task => task.category)).map(value => <option key={value} value={value}>{value}</option>)}</select>{timelineGroup !== "source" && timelineGroupSummary.totalGroups > 0 && <button type="button" onClick={() => setTimelineExpandCmd(current => ({ mode: timelineGroupSummary.expandedCount < timelineGroupSummary.totalGroups ? "expand" : "collapse", seq: (current?.seq || 0) + 1 }))}>{timelineGroupSummary.expandedCount < timelineGroupSummary.totalGroups ? "Expand all" : "Collapse all"}</button>}<button className={timelineZoom === "week" ? "selected" : ""} onClick={() => setTimelineZoom("week")}>Weeks</button><button className={timelineZoom === "month" ? "selected" : ""} onClick={() => setTimelineZoom("month")}>Months</button></div></div>
              <Timeline tasks={tasks.filter(task => rowKind(task) === "task" && (!timelineCategory || task.category === timelineCategory))} today={today} zoom={timelineZoom} groupBy={timelineGroup} interval={interval} expandCommand={timelineExpandCmd} onExpandedSummaryChange={summary => setTimelineGroupSummary(prev => prev.totalGroups === summary.totalGroups && prev.expandedCount === summary.expandedCount ? prev : summary)} />
            </section>}
          </>}
      </Fragment>}
    <input ref={importInputRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={event => {
      const selectedFile = event.target.files?.[0] || null;
      event.target.value = "";
      setImportFile(selectedFile); setImportPreview(null); setImportError("");
      if (selectedFile) void sendImport(false, selectedFile);
    }} />
    {importFile && <div className="sched-modal-backdrop"><section className="sched-modal" role="dialog" aria-modal="true" aria-labelledby="sched-import-title"><button className="sched-modal-close" onClick={() => { setImportFile(null); setImportPreview(null); setImportError(""); }} aria-label="Close"><X /></button><span className="sched-eyebrow">SAFE SCHEDULE IMPORT</span><h2 id="sched-import-title">{importPreview ? "Review import changes" : "Previewing your file"}</h2><p>{importFile.name} · {(importFile.size / 1024).toFixed(0)} KB. Only exported Internal ID + Revision rows update existing tasks. Unrecognized rows are added separately; existing schedules are never replaced.</p>
      {importBusy && <div className="sched-import-loading"><span /><span /><span /></div>}
      {importError && <div className="sched-import-error"><AlertTriangle size={15} />{importError}</div>}
      {importPreview && <><div className="sched-preview-counts"><div><strong>{importPreview.rows}</strong><span>Rows reviewed</span></div><div><strong>{importPreview.updates}</strong><span>Matched updates</span></div><div><strong>{importPreview.additions}</strong><span>New rows</span></div></div>{importPreview.updates > 0 && importPreview.additions > 0 && <p className="sched-import-warning">This preview mixes matched updates and additions. The server rejects mixed batches; split the file into a matched export or a new-row import before confirming.</p>}<p className="sched-import-summary">Review complete. Confirming sends this same file with its one-time preview token. Existing schedules are never overwritten or deleted.</p></>}
      <div className="sched-modal-actions"><button className="sched-quiet-button" disabled={importBusy} onClick={() => { setImportFile(null); setImportPreview(null); setImportError(""); }}>Cancel</button><button className="sched-primary-button" disabled={!importPreview || importBusy || actionsBlocked || (importPreview.updates > 0 && importPreview.additions > 0)} onClick={() => void sendImport(true)}>{importBusy ? "Importing…" : <><Check size={15} /> Confirm import</>}</button></div></section></div>}
    {initPreview && <div className="sched-modal-backdrop" role="presentation"><section className="sched-modal" role="dialog" aria-modal="true" aria-labelledby="sched-init-title"><button className="sched-modal-close" onClick={() => setInitPreview(null)} aria-label="Close"><X /></button><span className="sched-eyebrow">CHECKLIST PREVIEW</span><h2 id="sched-init-title">Review before adding</h2><p>The original studio checklist remains in its source order. Reference instructions are preserved but never counted as work.</p><div className="sched-preview-counts">{[["Existing", initPreview.existing], ["New source rows", initPreview.missing], ["Tasks", initPreview.tasks], ["Headings", initPreview.headings], ["References", initPreview.references]].map(([label, count]) => <div key={String(label)}><strong>{count}</strong><span>{label}</span></div>)}</div><div className="sched-preview-list">{initPreview.rows?.slice(0, 12).map((row: any, index: number) => <div key={`${row.sourceKey}-${index}`}><span>{String(index + 1).padStart(2, "0")}</span><b>{row.name}</b><small>{row.rowKind}</small></div>)}</div><div className="sched-modal-actions"><button className="sched-quiet-button" onClick={() => setInitPreview(null)}>Not now</button><button className="sched-primary-button" disabled={actionsBlocked} onClick={() => void initialize(true)}><Check size={15} /> Confirm and add</button></div></section></div>}
    {history && <div className="sched-modal-backdrop"><section className="sched-modal sched-history-modal" role="dialog" aria-modal="true"><button className="sched-modal-close" onClick={() => setHistory(null)} aria-label="Close"><X /></button><span className="sched-eyebrow">PROJECT AUDIT TRAIL</span><h2>Schedule history</h2><div className="sched-history-list">{history.length ? history.map(event => <article key={event.id}><time>{new Date(event.createdAt).toLocaleString()}{event.actorName ? ` · ${event.actorName}` : ""}</time><strong>{event.eventType.replaceAll("_", " ")}</strong><span>{event.reason || (event.taskId ? taskById.get(event.taskId)?.name : "Project schedule")}</span>{event.before && event.after && <small>{JSON.stringify(event.before)} → {JSON.stringify(event.after)}</small>}</article>) : <p>No recorded events yet.</p>}</div></section></div>}
    {reasonModal && <div className="sched-modal-backdrop"><section className="sched-modal" role="dialog" aria-modal="true"><button className="sched-modal-close" onClick={cancelReasonEdit} aria-label="Close"><X /></button><span className="sched-eyebrow">BASELINE AMENDMENT</span><h2>Explain this date change</h2><p>This project’s original dates are locked. Add a reason to preserve the amendment history.</p><textarea value={reasonModal.reason} onChange={event => setReasonModal({ ...reasonModal, reason: event.target.value })} placeholder="Why is this commitment changing?" /><div className="sched-modal-actions"><button className="sched-quiet-button" onClick={cancelReasonEdit}>Cancel</button><button className="sched-primary-button" disabled={!reasonModal.reason.trim()} onClick={() => void flushDrafts(reasonModal.changes.reduce((out, change) => ({ ...out, [change.id]: { ...(out[change.id] || {}), ...change.changes } }), {} as Record<string, SchedulePatch>), reasonModal.reason)}>Save amendment</button></div></section></div>}
  </main>;
}

function AlertRows({ tasks, today, interval, onTask }: { tasks: Task[]; today: string; interval: number; onTask: (id: string) => void }) {
  const rows = tasks.flatMap(task => taskAlertsFor(task, today, interval).map(alert => ({ task, alert })));
  return <div className="sched-alert-list">{rows.length ? rows.map(({ task, alert }, index) => <button key={`${task.id}-${alert}-${index}`} onClick={() => onTask(task.id)}><span className={`sched-alert-pin alert-${alert}`} /><span className="sched-alert-task"><strong>{task.name}</strong><small>{task.category || task.phase || "Project task"} · {task.room || "No room assigned"}</small></span><span className={`sched-alert-tag alert-${alert}`}>{ALERT_LABELS[alert]}</span><span className="sched-alert-date">{formatDay(originalEnd(task))}</span><ArrowRight size={16} /></button>) : <div className="sched-grid-empty"><Check /><strong>No active schedule alerts</strong><span>New conditions appear here as dates or review status change.</span></div>}</div>;
}

