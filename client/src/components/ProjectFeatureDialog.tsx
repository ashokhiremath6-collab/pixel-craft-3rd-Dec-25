import { useState, useEffect } from "react";
import { EXTERNAL_AGENCY_FEATURES, externalAgencyFeatures } from "@shared/externalAgency";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  ALL_PROJECT_FEATURES,
  PROJECT_FEATURE_GROUPS,
  defaultProjectFeaturesForRole,
  type ProjectFeatureKey,
} from "@shared/projectFeatures";

interface ProjectFeatureDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The role of the user being added/edited — used for defaults */
  role?: string | null;
  /** Pre-selected features (for editing existing access) */
  initialFeatures?: ProjectFeatureKey[];
  /** Title shown in the dialog header */
  title?: string;
  description?: string;
  onSave: (features: ProjectFeatureKey[]) => void;
  isSaving?: boolean;
}

export function ProjectFeatureDialog({
  open,
  onOpenChange,
  role,
  initialFeatures,
  title = "Feature Access",
  description = "Choose which features this member can access.",
  onSave,
  isSaving = false,
}: ProjectFeatureDialogProps) {
  const [selected, setSelected] = useState<Set<ProjectFeatureKey>>(new Set());
  const availableFeatures = role === "external_agency" ? EXTERNAL_AGENCY_FEATURES : ALL_PROJECT_FEATURES;

  // Reset to appropriate defaults whenever the dialog opens
  useEffect(() => {
    if (open) {
      if (initialFeatures) {
        setSelected(new Set(role === "external_agency" ? externalAgencyFeatures(initialFeatures) : initialFeatures));
      } else {
        setSelected(new Set(defaultProjectFeaturesForRole(role)));
      }
    }
  }, [open, role, initialFeatures]);

  const allSelected = availableFeatures.every(f => selected.has(f));
  const noneSelected = selected.size === 0;

  const toggle = (key: ProjectFeatureKey) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(availableFeatures));
  const clearAll = () => setSelected(new Set());

  const handleSave = () => {
    onSave(Array.from(selected));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[95vw] sm:max-w-[520px] max-h-[90vh] flex flex-col gap-0 p-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
          {role === "external_agency" && (
            <p className="text-sm text-muted-foreground">
              External agencies can view and upload in the selected document sections of this project.
              They cannot edit or delete existing records, approve drawings, or manage members.
            </p>
          )}
        </DialogHeader>

        {/* Select all / clear all + count summary */}
        <div className="flex items-center justify-between px-6 py-3 border-b bg-muted/30">
          <span className="text-sm text-muted-foreground">
            {selected.size} of {availableFeatures.length} features selected
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={selectAll}
              disabled={allSelected}
            >
              Select all
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={clearAll}
              disabled={noneSelected}
            >
              Clear all
            </Button>
          </div>
        </div>

        {/* Grouped checkboxes */}
        <ScrollArea className="flex-1 px-6 py-4 overflow-y-auto max-h-[50vh]">
          <div className="space-y-5">
            {PROJECT_FEATURE_GROUPS.map(group => {
              const visibleFeatures = group.features.filter(feature => availableFeatures.includes(feature.key));
              if (!visibleFeatures.length) return null;
              const groupKeys = visibleFeatures.map(f => f.key as ProjectFeatureKey);
              const groupSelected = groupKeys.filter(k => selected.has(k)).length;
              const groupAll = groupKeys.length;

              const toggleGroup = () => {
                setSelected(prev => {
                  const next = new Set(prev);
                  if (groupSelected === groupAll) {
                    // Deselect all in group
                    groupKeys.forEach(k => next.delete(k));
                  } else {
                    // Select all in group
                    groupKeys.forEach(k => next.add(k));
                  }
                  return next;
                });
              };

              return (
                <div key={group.id} className="space-y-2">
                  {/* Group header — acts as a select-all for the group */}
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id={`group-${group.id}`}
                      checked={groupSelected === 0
                        ? false
                        : groupSelected === groupAll
                          ? true
                          : "indeterminate"}
                      onCheckedChange={toggleGroup}
                      className="shrink-0"
                    />
                    <label
                      htmlFor={`group-${group.id}`}
                      className="text-xs font-semibold uppercase tracking-wide text-muted-foreground cursor-pointer select-none"
                    >
                      {group.label}
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 pl-6">
                    {visibleFeatures.map(feature => {
                      const key = feature.key as ProjectFeatureKey;
                      return (
                        <div key={key} className="flex items-center gap-2">
                          <Checkbox
                            id={`feat-${key}`}
                            checked={selected.has(key)}
                            onCheckedChange={() => toggle(key)}
                          />
                          <label
                            htmlFor={`feat-${key}`}
                            className="text-sm cursor-pointer select-none leading-none"
                          >
                            {feature.label}
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </ScrollArea>

        <DialogFooter className="px-6 py-4 border-t">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSaving}
          >
            Cancel
          </Button>
          <Button type="button" onClick={handleSave} disabled={isSaving}>
            {isSaving ? "Saving..." : "Save access"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
