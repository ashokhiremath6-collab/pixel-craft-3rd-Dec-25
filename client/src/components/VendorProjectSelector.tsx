import { Checkbox } from "@/components/ui/checkbox";

type ProjectOption = { id: string; projectName: string };

export function VendorProjectSelector({
  projects, selected, existing, onChange, loading, error,
}: {
  projects: ProjectOption[];
  selected: string[];
  existing: string[];
  onChange: (ids: string[]) => void;
  loading: boolean;
  error: boolean;
}) {
  return <fieldset className="space-y-2">
    <legend className="text-sm font-medium">Projects</legend>
    <p className="text-xs text-muted-foreground">Select one or more projects for this vendor.</p>
    {loading ? <p className="text-sm text-muted-foreground">Loading projects…</p>
      : error ? <p className="text-sm text-destructive">Projects could not be loaded. Close and reopen this form to retry.</p>
      : !projects.length ? <p className="text-sm text-muted-foreground">No projects available in this workspace.</p>
      : <div className="max-h-44 overflow-y-auto rounded-md border p-3 space-y-3">
        {projects.map(project => <label key={project.id} className="flex items-center gap-2 text-sm cursor-pointer">
          <Checkbox
            checked={existing.includes(project.id) || selected.includes(project.id)}
            disabled={existing.includes(project.id)}
            onCheckedChange={checked => onChange(checked === true
              ? Array.from(new Set([...selected, project.id]))
              : selected.filter(id => id !== project.id))}
          />
          <span>{project.projectName}</span>
          {existing.includes(project.id) && <span className="text-xs text-muted-foreground">Assigned</span>}
        </label>)}
      </div>}
    {!!existing.length && <p className="text-xs text-muted-foreground">
      Existing project links are retained to protect quotations and financial history.
    </p>}
  </fieldset>;
}
