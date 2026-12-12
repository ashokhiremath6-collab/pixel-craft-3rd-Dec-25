import { Link } from "wouter";
import { useProjectFeatureAccess } from "@/hooks/useProjectFeatureAccess";
import { Card, CardContent } from "@/components/ui/card";
import type { ProjectFeatureKey } from "@shared/projectFeatures";
import {
  FolderKanban,
  Palette,
  Sparkles,
  BookOpen,
  PenTool,
  FileCheck2,
  Calendar,
  ClipboardList,
  ChevronRight,
} from "lucide-react";

const sections: Array<{ key: ProjectFeatureKey; title: string; path: string; icon: React.ElementType }> = [
  { key: "projects", title: "Projects", path: "/projects", icon: FolderKanban },
  { key: "moodboards", title: "Moodboards", path: "/moodboards", icon: Palette },
  { key: "renders", title: "Renders", path: "/renders", icon: Sparkles },
  { key: "concept_drawings", title: "Concept Drawings", path: "/concept-drawings", icon: BookOpen },
  { key: "working_drawings", title: "Working Drawings", path: "/working-drawings", icon: PenTool },
  { key: "permission_drawings", title: "Permission Drawings", path: "/permission-drawings", icon: FileCheck2 },
  { key: "meeting_minutes", title: "Meeting Minutes", path: "/meeting-minutes", icon: Calendar },
  { key: "progress_reports", title: "Progress Reports", path: "/progress-reports", icon: ClipboardList },
];

export function ExternalAgencyHome() {
  const { canAccess, loading } = useProjectFeatureAccess();
  const available = sections.filter(section => canAccess(section.key));
  return (
    <div className="p-6 max-w-3xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Your Project Sections</h1>
        <p className="text-sm text-muted-foreground">
          Tap any section below to view or upload files for your assigned projects.
        </p>
      </div>
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading your sections…</p>
      ) : available.length ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {available.map(section => {
            const Icon = section.icon;
            return (
              <Link key={section.key} href={section.path}>
                <Card className="hover:bg-accent/50 transition-colors cursor-pointer">
                  <CardContent className="p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-9 w-9 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <Icon className="h-4 w-4" />
                      </div>
                      <span className="font-medium text-sm truncate">{section.title}</span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No project sections have been shared yet. Ask your administrator to assign a project and save its access.
        </p>
      )}
    </div>
  );
}
