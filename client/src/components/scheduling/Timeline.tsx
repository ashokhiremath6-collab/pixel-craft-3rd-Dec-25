import { CalendarDays } from "lucide-react";
import type { Task } from "@shared/schema";
import { normalizedStatus, originalEnd, taskAlertsFor } from "@shared/scheduling";

type TimelineProps = { tasks: Task[]; today: string; zoom: "week" | "month"; groupBy: "source" | "category"; interval: number };
const dateText = (value?: string | null) => value ? value.slice(0, 10) : "";
const utcDate = (value: string) => new Date(`${dateText(value)}T00:00:00Z`);
const formatDay = (value?: string | null) => value ? utcDate(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—";

export default function Timeline({ tasks, today, zoom, groupBy, interval }: TimelineProps) {
  const dated = tasks.filter(task =>
    task.included !== false && normalizedStatus(task) !== "not_applicable" &&
    [task.startDate, task.endDate, task.targetStartDate, task.targetEndDate, task.actualStartDate, task.actualCompletionDate, task.revisedExpectedDate, originalEnd(task)].some(Boolean)
  ).sort((a, b) =>
    groupBy === "category" ? (a.category || "Uncategorized").localeCompare(b.category || "Uncategorized") || (a.rowIndex || 0) - (b.rowIndex || 0) : (a.rowIndex || 0) - (b.rowIndex || 0));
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
  return <div className="sched-timeline-wrap"><div className="sched-timeline-grid">
    <div className="sched-timeline-head"><div className="sched-timeline-label">TASK · BASELINE / FORECAST</div><div className="sched-timeline-dates" style={columnStyle}>{headers.map((head, index) => <span key={`${head}-${index}`}>{head}</span>)}</div></div>
    {dated.map(task => {
      const left = pos(task.startDate), right = pos(task.endDate);
      const width = left != null && right != null ? Math.max(.3, right - left) : 0;
      const originalStart = task.targetStartDate || task.startDate;
      const originalEndDate = originalEnd(task);
      const originalLeft = pos(originalStart), originalRight = pos(originalEndDate);
      const originalWidth = originalLeft != null && originalRight != null ? Math.max(.3, originalRight - originalLeft) : 0;
      const alerts = taskAlertsFor(task, today, interval);
      const late = alerts.includes("overdue") || alerts.includes("delayed");
      return <div className="sched-timeline-row" key={task.id}>
        <div className="sched-timeline-label"><strong>{task.name}</strong><small>{task.category || task.phase || "Uncategorized"} · {Number(task.progressPercentage || 0)}%</small></div>
        <div className="sched-timeline-track" style={{ minWidth: `${headers.length * 60}px` }}><div className="sched-timeline-columns" style={columnStyle}>{headers.map((header, index) => <i key={`${header}-${index}`} />)}</div>
          {originalLeft != null && originalRight != null && <div className={`sched-timeline-original ${late ? "is-overdue" : ""}`} style={{ left: `${originalLeft}%`, width: `${originalWidth}%` }} title={`Original commitment ${formatDay(originalStart)} – ${formatDay(originalEndDate)}`} />}
          {left != null && right != null && <div className={`sched-timeline-bar ${late ? "is-late" : ""}`} style={{ left: `${left}%`, width: `${width}%` }}><span style={{ width: `${Number(task.progressPercentage || 0)}%` }} /></div>}
          {task.actualStartDate && <div className="sched-timeline-actual" style={{ left: `${pos(task.actualStartDate)}%` }} />}
          {task.revisedExpectedDate && <div className="sched-timeline-forecast" style={{ left: `${pos(task.revisedExpectedDate)}%` }} title={`Revised forecast ${formatDay(task.revisedExpectedDate)}`} />}
          {task.actualCompletionDate && <div className="sched-timeline-complete" style={{ left: `${pos(task.actualCompletionDate)}%` }} />}
        </div>
      </div>;
    })}
    <div className="sched-timeline-today" style={{ left: `calc(244px + (100% - 244px) * ${todayPos / 100})` }}><span>TODAY</span></div>
  </div><div className="sched-timeline-legend"><span><i className="legend-planned" /> Planned</span><span><i className="legend-original" /> Original commitment</span><span><i className="legend-actual" /> Actual start</span><span><i className="legend-forecast" /> Revised forecast</span><span><i className="legend-completed" /> Actual completion</span><span><i className="legend-overdue" /> Baseline overdue</span></div></div>;
}
