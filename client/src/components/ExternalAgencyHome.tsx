import { Link } from "wouter";
import { useProjectFeatureAccess } from "@/hooks/useProjectFeatureAccess";
import { Button } from "@/components/ui/button";
import type { ProjectFeatureKey } from "@shared/projectFeatures";

const sections: Array<{ key: ProjectFeatureKey; title: string; path: string }> = [
  { key: "projects", title: "Projects", path: "/projects" },
  { key: "moodboards", title: "Moodboards", path: "/moodboards" },
  { key: "renders", title: "Renders", path: "/renders" },
  { key: "concept_drawings", title: "Concept Drawings", path: "/concept-drawings" },
  { key: "working_drawings", title: "Working Drawings", path: "/working-drawings" },
  { key: "permission_drawings", title: "Permission drawings", path: "/permission-drawings" },
  { key: "meeting_minutes", title: "Meeting Minutes", path: "/meeting-minutes" },
  { key: "progress_reports", title: "Progress Reports", path: "/progress-reports" },
];

export function ExternalAgencyHome() {
  const { canAccess, loading } = useProjectFeatureAccess();
  const available = sections.filter(section => canAccess(section.key));
  return (
    <div className="p-6 space-y-4">
      <h1 className="text-2xl font-semibold">External agency</h1>
      <p className="text-muted-foreground">
        View and upload documents in the project sections your administrator has shared with you.
        Existing records, approvals and team settings cannot be changed.
      </p>
      {loading ? <p>Loading access…</p> : available.length ? (
        <div className="flex flex-wrap gap-3">
          {available.map(section => <Button key={section.key} asChild variant="outline">
            <Link href={section.path}>{section.title}</Link>
          </Button>)}
        </div>
      ) : <p>No project sections have been shared yet. Ask your organisation administrator to assign a project and save its feature access.</p>}
    </div>
  );
}
