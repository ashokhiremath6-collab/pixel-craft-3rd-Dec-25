import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import {
  CalendarDays,
  ClipboardList,
  Eye,
  FileText,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  Share2,
  Trash2,
  Upload,
} from "lucide-react";
import { queryClient } from "@/lib/queryClient";
import { sortProjectsForDropdown } from "@/lib/projectSort";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { FileViewerModal } from "@/components/FileViewerModal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { Project } from "@shared/schema";

interface ReportAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: string;
  downloadUrl: string;
}

interface ProgressReport {
  id: string;
  projectId: string;
  reportDate: string;
  title: string;
  overallStatus: "on_track" | "at_risk" | "delayed" | "completed";
  summary: string;
  challenges: string | null;
  nextSteps: string | null;
  shareWithClient: boolean;
  authorName: string;
  createdAt: string;
  attachments: ReportAttachment[];
}

const emptyForm = () => ({
  projectId: "",
  reportDate: new Date().toISOString().slice(0, 10),
  title: "",
  overallStatus: "on_track" as ProgressReport["overallStatus"],
  summary: "",
  challenges: "",
  nextSteps: "",
  shareWithClient: false,
});

const statusLabels: Record<ProgressReport["overallStatus"], string> = {
  on_track: "On track",
  at_risk: "At risk",
  delayed: "Delayed",
  completed: "Completed",
};

const statusClasses: Record<ProgressReport["overallStatus"], string> = {
  on_track: "bg-emerald-50 text-emerald-700 border-emerald-200",
  at_risk: "bg-amber-50 text-amber-700 border-amber-200",
  delayed: "bg-red-50 text-red-700 border-red-200",
  completed: "bg-blue-50 text-blue-700 border-blue-200",
};

function readableBytes(value: string) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ProgressReportsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const role = (user as any)?.role?.toLowerCase();
  const canManage = role === "admin" || role === "project_manager";
  const [projectFilter, setProjectFilter] = useState("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ProgressReport | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [viewerAttachment, setViewerAttachment] = useState<ReportAttachment | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [files, setFiles] = useState<File[]>([]);

  const { data: projects = [], isLoading: projectsLoading } = useQuery<Project[]>({
    queryKey: ["/api/projects"],
  });
  const { data: reports = [], isLoading: reportsLoading } = useQuery<ProgressReport[]>({
    queryKey: ["/api/progress-reports"],
    queryFn: async () => {
      const response = await fetch("/api/progress-reports", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to load progress reports");
      return response.json();
    },
  });

  const projectMap = useMemo(() => new Map(projects.map(project => [project.id, project.projectName])), [projects]);
  const sortedProjects = useMemo(() => sortProjectsForDropdown(projects), [projects]);
  const filteredReports = projectFilter === "all"
    ? reports
    : reports.filter(report => report.projectId === projectFilter);

  const resetDialog = () => {
    setEditing(null);
    setForm(emptyForm());
    setFiles([]);
  };

  const openCreate = () => {
    resetDialog();
    if (projectFilter !== "all") setForm(current => ({ ...current, projectId: projectFilter }));
    setDialogOpen(true);
  };

  const openEdit = (report: ProgressReport) => {
    setEditing(report);
    setForm({
      projectId: report.projectId,
      reportDate: report.reportDate,
      title: report.title,
      overallStatus: report.overallStatus,
      summary: report.summary,
      challenges: report.challenges || "",
      nextSteps: report.nextSteps || "",
      shareWithClient: report.shareWithClient,
    });
    setFiles([]);
    setDialogOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = new FormData();
      Object.entries(form).forEach(([key, value]) => payload.append(key, String(value)));
      files.forEach(file => payload.append("files", file));
      const response = await fetch(editing ? `/api/progress-reports/${editing.id}` : "/api/progress-reports", {
        method: editing ? "PUT" : "POST",
        credentials: "include",
        body: payload,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "Failed to save progress report");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/progress-reports"] });
      setDialogOpen(false);
      resetDialog();
      toast({
        title: editing ? "Report updated" : "Report created",
        description: "The project progress history is now up to date.",
      });
    },
    onError: (error: Error) => {
      toast({ title: "Could not save report", description: error.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/progress-reports/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to delete progress report");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/progress-reports"] });
      setDeletingId(null);
      toast({ title: "Report deleted" });
    },
    onError: (error: Error) => {
      toast({ title: "Could not delete report", description: error.message, variant: "destructive" });
    },
  });

  const submit = () => {
    if (!form.projectId || !form.reportDate || !form.title.trim() || !form.summary.trim()) {
      toast({
        title: "Complete the required fields",
        description: "Project, date, title, and progress summary are required.",
        variant: "destructive",
      });
      return;
    }
    saveMutation.mutate();
  };

  const loading = projectsLoading || reportsLoading;

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Progress Reports</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Keep dated project updates, supporting files, challenges, and next steps in one place.
          </p>
        </div>
        {canManage && (
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4 mr-2" />
            New report
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="pt-5">
          <div className="max-w-sm space-y-2">
            <Label>Project</Label>
            <Select value={projectFilter} onValueChange={setProjectFilter}>
              <SelectTrigger>
                <SelectValue placeholder="All projects" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All projects</SelectItem>
                {sortedProjects.map(project => (
                  <SelectItem key={project.id} value={project.id}>{project.projectName}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <div className="min-h-48 flex items-center justify-center text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading progress reports…
        </div>
      ) : filteredReports.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-14 text-center">
            <ClipboardList className="h-10 w-10 mx-auto text-muted-foreground/60 mb-3" />
            <h2 className="font-semibold">No progress reports yet</h2>
            <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
              {canManage
                ? "Create the first report to start a clear, dated record of project progress."
                : "Progress reports will appear here when a project manager adds them."}
            </p>
            {canManage && <Button className="mt-4" onClick={openCreate}>Create first report</Button>}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredReports.map(report => (
            <Card key={report.id}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <CardTitle className="text-lg">{report.title}</CardTitle>
                      <Badge variant="outline" className={statusClasses[report.overallStatus]}>
                        {statusLabels[report.overallStatus]}
                      </Badge>
                      {report.shareWithClient && (
                        <Badge variant="secondary"><Share2 className="h-3 w-3 mr-1" /> Shared with client</Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{projectMap.get(report.projectId) || "Project"}</span>
                      <span className="flex items-center gap-1">
                        <CalendarDays className="h-3.5 w-3.5" />
                        {format(parseISO(report.reportDate), "dd MMM yyyy")}
                      </span>
                      <span>By {report.authorName}</span>
                    </div>
                  </div>
                  {canManage && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label="Report actions">
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => openEdit(report)}>
                          <Pencil className="h-4 w-4 mr-2" /> Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive" onClick={() => setDeletingId(report.id)}>
                          <Trash2 className="h-4 w-4 mr-2" /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Progress summary</h3>
                  <p className="text-sm whitespace-pre-wrap">{report.summary}</p>
                </div>
                {(report.challenges || report.nextSteps) && (
                  <div className="grid md:grid-cols-2 gap-4">
                    {report.challenges && (
                      <div className="rounded-lg border bg-muted/30 p-3">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Challenges / delays</h3>
                        <p className="text-sm whitespace-pre-wrap">{report.challenges}</p>
                      </div>
                    )}
                    {report.nextSteps && (
                      <div className="rounded-lg border bg-muted/30 p-3">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Next steps</h3>
                        <p className="text-sm whitespace-pre-wrap">{report.nextSteps}</p>
                      </div>
                    )}
                  </div>
                )}
                {report.attachments.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Attachments</h3>
                    <div className="flex flex-wrap gap-2">
                      {report.attachments.map(file => (
                        <button
                          type="button"
                          key={file.id}
                          onClick={() => setViewerAttachment(file)}
                          className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted"
                        >
                          <FileText className="h-4 w-4 text-primary" />
                          <span className="max-w-56 truncate">{file.fileName}</span>
                          <span className="text-xs text-muted-foreground">{readableBytes(file.fileSize)}</span>
                          <Eye className="h-3.5 w-3.5 text-muted-foreground" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={open => {
        setDialogOpen(open);
        if (!open) resetDialog();
      }}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit progress report" : "New progress report"}</DialogTitle>
            <DialogDescription>
              Add a dated update for the project team. Turn on client sharing only when the report is ready.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Project *</Label>
                <Select value={form.projectId} onValueChange={projectId => setForm(current => ({ ...current, projectId }))}>
                  <SelectTrigger><SelectValue placeholder="Select a project" /></SelectTrigger>
                  <SelectContent>
                    {sortedProjects.map(project => (
                      <SelectItem key={project.id} value={project.id}>{project.projectName}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="report-date">Report date *</Label>
                <Input id="report-date" type="date" value={form.reportDate}
                  onChange={event => setForm(current => ({ ...current, reportDate: event.target.value }))} />
              </div>
            </div>
            <div className="grid sm:grid-cols-[1fr_180px] gap-4">
              <div className="space-y-2">
                <Label htmlFor="report-title">Title *</Label>
                <Input id="report-title" value={form.title} placeholder="e.g. Weekly site progress — Week 12"
                  onChange={event => setForm(current => ({ ...current, title: event.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Overall status *</Label>
                <Select value={form.overallStatus} onValueChange={(overallStatus: ProgressReport["overallStatus"]) => setForm(current => ({ ...current, overallStatus }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(statusLabels).map(([value, label]) => (
                      <SelectItem key={value} value={value}>{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="report-summary">Progress summary *</Label>
              <Textarea id="report-summary" rows={5} value={form.summary}
                placeholder="Work completed, current stage, important decisions, and overall progress."
                onChange={event => setForm(current => ({ ...current, summary: event.target.value }))} />
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="report-challenges">Challenges or delays</Label>
                <Textarea id="report-challenges" rows={4} value={form.challenges}
                  placeholder="Risks, blockers, or reasons for delay."
                  onChange={event => setForm(current => ({ ...current, challenges: event.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="report-next">Next steps</Label>
                <Textarea id="report-next" rows={4} value={form.nextSteps}
                  placeholder="Planned work and decisions needed next."
                  onChange={event => setForm(current => ({ ...current, nextSteps: event.target.value }))} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="report-files">{editing ? "Add more attachments" : "Attachments"}</Label>
              <div className="rounded-lg border border-dashed p-4">
                <Input id="report-files" type="file" multiple
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.webp"
                  onChange={event => setFiles(Array.from(event.target.files || []))} />
                <p className="text-xs text-muted-foreground mt-2">
                  Up to 10 files, 25 MB each. PDF, Word, Excel, and images are supported.
                </p>
                {files.length > 0 && (
                  <p className="text-sm mt-2 flex items-center gap-1.5">
                    <Upload className="h-4 w-4 text-primary" />
                    {files.length} file{files.length === 1 ? "" : "s"} selected
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-lg border p-3">
              <Checkbox id="share-client" checked={form.shareWithClient}
                onCheckedChange={checked => setForm(current => ({ ...current, shareWithClient: checked === true }))} />
              <div>
                <Label htmlFor="share-client" className="cursor-pointer">Share this report with the client</Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  The report and its attachments will appear in the client portal. Leave this off for internal drafts.
                </p>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saveMutation.isPending}>Cancel</Button>
            <Button onClick={submit} disabled={saveMutation.isPending}>
              {saveMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {editing ? "Save changes" : "Create report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        isOpen={!!deletingId}
        onClose={() => setDeletingId(null)}
        onConfirm={() => deletingId && deleteMutation.mutate(deletingId)}
        isDeleting={deleteMutation.isPending}
      />
      <FileViewerModal
        isOpen={!!viewerAttachment}
        onClose={() => setViewerAttachment(null)}
        fileUrl={viewerAttachment?.downloadUrl || ""}
        fileName={viewerAttachment?.fileName}
        subtitle="Progress report attachment"
      />
    </div>
  );
}