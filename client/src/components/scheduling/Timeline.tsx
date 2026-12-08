import { Fragment, useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronDown, ChevronRight } from "lucide-react";
import type { Task } from "@shared/schema";
import { normalizedStatus, originalEnd, taskAlertsFor } from "@shared/scheduling";

export type TimelineGroupMode = "phase" | "category" | "source";

type TimelineProps = {
  tasks: Task[];
  today: string;
  zoom: "week" | "month";
  groupBy: TimelineGroupMode;
  interval: number;
  expandCommand?: { mode: "expand" | "collapse"; seq: number } | null;
  onExpandedSummaryChange?: (summary: { totalGroups: number; expandedCount: number }) => void;
};

type TimelineGroup = {
  key: string;
  label: string;
  tasks: Task[];
  minRowIndex: number;
  startDate: string | null;
  endDate: string | null;
  originalStart: string | null;
  originalEnd: string | null;
  progress: number;
  lateCount: number;
};

const dateText = (value?: string | null) => value ? value.slice(0, 10) : "";
const utcDate = (value: string) => new Date(`${dateText(value)}T00:00:00Z`);
const formatDay = (value?: string | null) => value ? utcDate(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—";

const earliestDate = (values: Array<string | null | undefined>): string | null => {
  const clean = values.map(dateText).filter(Boolean).sort();
  return clean[0] || null;
};

const latestDate = (values: Array<string | null | undefined>): string | null => {
  const clean = values.map(dateText).filter(Boolean).sort();
  return clean[clean.length - 1] || null;
};

export default function Timeline({
  tasks,
  today,
  zoom,
  groupBy,
  interval,
  expandCommand,
  onExpandedSummaryChange,
}: TimelineProps) {
  const dated = useMemo(() => tasks.filter(task =>
    task.included !== false && normalizedStatus(task) !== "not_applicable" &&
    [task.startDate, task.endDate, task.targetStartDate, task.targetEndDate, task.actualStartDate, task.actualCompletionDate, task.revisedExpectedDate, originalEnd(task)].some(Boolean)
  ).sort((a, b) => (a.rowIndex || 0) - (b.rowIndex || 0)), [tasks]);

  const groups = useMemo<TimelineGroup[]>(() => {
    if (groupBy === "source") return [];
    const byKey = new Map<string, Task[]>();
    for (const task of dated) {
      const raw = groupBy === "phase" ? task.phase : task.category;
      const label = (raw || "").trim() || (groupBy === "phase" ? "Unassigned phase" : "Uncategorized");
      const list = byKey.get(label) || [];
      list.push(task);
      byKey.set(label, list);
    }
    return Array.from(byKey.entries()).map(([label, list]) => {
      const lateCount = list.filter(task => {
        const alerts = taskAlertsFor(task, today, interval);
        return alerts.includes("overdue") || alerts.includes("delayed");
      }).length;
      const progress = Math.round(list.reduce((sum, task) => sum + Number(task.progressPercentage || 0), 0) / Math.max(1, list.length));
      const startDate = earliestDate(list.map(task => task.startDate || task.endDate));
      const endDate = latestDate(list.map(task => task.endDate || task.startDate));
      const origStart = earliestDate(list.map(task => task.targetStartDate || task.startDate));
      const origEnd = latestDate(list.map(task => originalEnd(task)));
      const minRowIndex = Math.min(...list.map(task => task.rowIndex || 0));
      return {
        key: `${groupBy}:${label}`,
        label,
        tasks: list,
        minRowIndex,
        startDate,
        endDate,
        originalStart: origStart,
        originalEnd: origEnd,
        progress,
        lateCount,
      };
    }).sort((a, b) => a.minRowIndex - b.minRowIndex || a.label.localeCompare(b.label));
  }, [dated, groupBy, today, interval]);

  const groupKeysSignature = groups.map(group => group.key).join("|");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (groups.length === 1) {
      setExpanded(new Set([groups[0].key]));
    } else {
      setExpanded(new Set());
    }
  }, [groupBy, groupKeysSignature]);

  useEffect(() => {
    if (!expandCommand) return;
    if (expandCommand.mode === "expand") {
      setExpanded(new Set(groups.map(group => group.key)));
    } else {
      setExpanded(new Set());
    }
  }, [expandCommand?.seq]);

  const totalGroups = groups.length;
  const expandedCount = groups.reduce((count, group) => count + (expanded.has(group.key) ? 1 : 0), 0);

  useEffect(() => {
    onExpandedSummaryChange?.({ totalGroups, expandedCount });
  }, [totalGroups, expandedCount]);

  const toggleGroup = (key: string) => {
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (!dated.length) return <div className="sched-grid-empty"><CalendarDays /><strong>No planned dates yet</strong><span>Add planned start and completion dates to plot the project timeline.</span></div>;

  const dateValues = dated.flatMap(task => [task.startDate, task.endDate, task.targetStartDate, task.targetEndDate, task.actualStartDate, task.actualCompletionDate, task.revisedExpectedDate, originalEnd(task)].filter(Boolean).map(value => Date.parse(`${dateText(value)}T00:00:00Z`)));
  const minValue = Math.min(...dateValues, Date.parse(`${today}T00:00:00Z`));
  const maxValue = Math.max(...dateValues, Date.parse(`${today}T00:00:00Z`));
  let domainStart: Date;
  let domainEnd: Date;
  let headers: string[];
  if (zoom === "month") {
    const minDate = new Date(minValue), maxDate = new Date(maxValue);
    domainStart = new Date(Date.UTC(minDate.getUTCFullYear(), minDate.getUTCMonth() - 3, 1));
    domainEnd = new Date(Date.UTC(maxDate.getUTCFullYear(), maxDate.getUTCMonth() + 4, 1));
    const columns = Math.max(1, (domainEnd.getUTCFullYear() - domainStart.getUTCFullYear()) * 12 + domainEnd.getUTCMonth() - domainStart.getUTCMonth());
    headers = Array.from({ length: columns }, (_, index) => new Date(Date.UTC(domainStart.getUTCFullYear(), domainStart.getUTCMonth() + index, 1)).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }));
  } else {
    const minDate = new Date(minValue), maxDate = new Date(maxValue);
    const startOfWeek = (date: Date) => {
      const result = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
      result.setUTCDate(result.getUTCDate() - ((result.getUTCDay() + 6) % 7));
      return result;
    };
    domainStart = startOfWeek(new Date(minDate.getTime() - 21 * 86400000));
    const last = startOfWeek(new Date(maxDate.getTime() + 21 * 86400000));
    domainEnd = new Date(last.getTime() + 7 * 86400000);
    const columns = Math.max(1, Math.ceil((domainEnd.getTime() - domainStart.getTime()) / (7 * 86400000)));
    headers = Array.from({ length: columns }, (_, index) => {
      const week = new Date(domainStart.getTime() + index * 7 * 86400000);
      return week.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
    });
  }
  const spanMs = domainEnd.getTime() - domainStart.getTime();
  const columnStyle = { gridTemplateColumns: `repeat(${headers.length}, minmax(60px, 1fr))`, minWidth: `${headers.length * 60}px` };
  const pos = (value?: string | null) => {
    if (!value) return null;
    const date = utcDate(value);
    if (zoom === "month") {
      const monthOffset = (date.getUTCFullYear() - domainStart.getUTCFullYear()) * 12 + date.getUTCMonth() - domainStart.getUTCMonth();
      const monthLength = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      return Math.max(0, Math.min(100, ((monthOffset + (date.getUTCDate() - 1) / monthLength) / headers.length) * 100));
    }
    return Math.max(0, Math.min(100, ((date.getTime() - domainStart.getTime()) / spanMs) * 100));
  };
  const todayPos = pos(today) || 0;

  const renderTaskRow = (task: Task, isChild: boolean) => {
    const left = pos(task.startDate), right = pos(task.endDate);
    const width = left != null && right != null ? Math.max(.3, right - left) : 0;
    const originalStart = task.targetStartDate || task.startDate;
    const originalEndDate = originalEnd(task);
    const originalLeft = pos(originalStart), originalRight = pos(originalEndDate);
    const originalWidth = originalLeft != null && originalRight != null ? Math.max(.3, originalRight - originalLeft) : 0;
    const alerts = taskAlertsFor(task, today, interval);
    const late = alerts.includes("overdue") || alerts.includes("delayed");
    return <div className={`sched-timeline-row ${isChild ? "is-child" : ""}`} key={task.id}>
      <div className="sched-timeline-label"><strong>{task.name}</strong><small>{task.category || task.phase || "Uncategorized"} · {Number(task.progressPercentage || 0)}%</small></div>
      <div className="sched-timeline-track" style={{ minWidth: `${headers.length * 60}px` }}><div className="sched-timeline-columns" style={columnStyle}>{headers.map((header, index) => <i key={`${header}-${index}`} />)}</div>
        {originalLeft != null && originalRight != null && <div className={`sched-timeline-original ${late ? "is-overdue" : ""}`} style={{ left: `${originalLeft}%`, width: `${originalWidth}%` }} title={`Original commitment ${formatDay(originalStart)} – ${formatDay(originalEndDate)}`} />}
        {left != null && right != null && <div className={`sched-timeline-bar ${late ? "is-late" : ""}`} style={{ left: `${left}%`, width: `${width}%` }} title={`Planned ${formatDay(task.startDate)} – ${formatDay(task.endDate)} (${Number(task.progressPercentage || 0)}%)`}><span style={{ width: `${Number(task.progressPercentage || 0)}%` }} /></div>}
        {task.actualStartDate && <div className="sched-timeline-actual" style={{ left: `${pos(task.actualStartDate)}%` }} title={`Actual start ${formatDay(task.actualStartDate)}`} />}
        {task.revisedExpectedDate && <div className="sched-timeline-forecast" style={{ left: `${pos(task.revisedExpectedDate)}%` }} title={`Revised forecast ${formatDay(task.revisedExpectedDate)}`} />}
        {task.actualCompletionDate && <div className="sched-timeline-complete" style={{ left: `${pos(task.actualCompletionDate)}%` }} title={`Actual completion ${formatDay(task.actualCompletionDate)}`} />}
      </div>
    </div>;
  };

  return <div className="sched-timeline-wrap"><div className="sched-timeline-grid">
    <div className="sched-timeline-head"><div className="sched-timeline-label">TASK · BASELINE / FORECAST</div><div className="sched-timeline-dates" style={columnStyle}>{headers.map((head, index) => <span key={`${head}-${index}`}>{head}</span>)}</div></div>
    {groupBy === "source"
      ? dated.map(task => renderTaskRow(task, false))
      : groups.map(group => {
        const isExpanded = expanded.has(group.key);
        const left = pos(group.startDate), right = pos(group.endDate);
        const width = left != null && right != null ? Math.max(.5, right - left) : 0;
        const originalLeft = pos(group.originalStart), originalRight = pos(group.originalEnd);
        const originalWidth = originalLeft != null && originalRight != null ? Math.max(.5, originalRight - originalLeft) : 0;
        const late = group.lateCount > 0;
        return <Fragment key={group.key}>
          <div className={`sched-timeline-row sched-timeline-group-row ${isExpanded ? "is-expanded" : ""}`}>
            <button
              type="button"
              className="sched-timeline-label sched-timeline-group-toggle"
              aria-expanded={isExpanded}
              onClick={() => toggleGroup(group.key)}
            >
              <span className="sched-timeline-group-title">
                {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <strong>{group.label}</strong>
              </span>
              <small>
                {group.tasks.length} {group.tasks.length === 1 ? "task" : "tasks"} · {group.progress}%
                {late && <span className="sched-timeline-late-count"> · {group.lateCount} overdue</span>}
              </small>
            </button>
            <div
              className="sched-timeline-track sched-timeline-group-track"
              style={{ minWidth: `${headers.length * 60}px` }}
              onClick={() => toggleGroup(group.key)}
            >
              <div className="sched-timeline-columns" style={columnStyle}>{headers.map((header, index) => <i key={`${header}-${index}`} />)}</div>
              {originalLeft != null && originalRight != null && <div className={`sched-timeline-original ${late ? "is-overdue" : ""}`} style={{ left: `${originalLeft}%`, width: `${originalWidth}%` }} title={`${group.label} original commitment ${formatDay(group.originalStart)} – ${formatDay(group.originalEnd)}`} />}
              {left != null && right != null && <div className={`sched-timeline-bar sched-timeline-group-bar ${late ? "is-late" : ""}`} style={{ left: `${left}%`, width: `${width}%` }} title={`${group.label}: ${formatDay(group.startDate)} – ${formatDay(group.endDate)} (${group.progress}% avg)`}><span style={{ width: `${group.progress}%` }} /></div>}
            </div>
          </div>
          {isExpanded && group.tasks.map(task => renderTaskRow(task, true))}
        </Fragment>;
      })}
    <div className="sched-timeline-today" style={{ left: `calc(244px + (100% - 244px) * ${todayPos / 100})` }}><span>TODAY</span></div>
  </div><div className="sched-timeline-legend"><span><i className="legend-planned" /> Planned</span><span><i className="legend-original" /> Original commitment</span><span><i className="legend-actual" /> Actual start</span><span><i className="legend-forecast" /> Revised forecast</span><span><i className="legend-completed" /> Actual completion</span><span><i className="legend-overdue" /> Baseline overdue</span></div></div>;
}
