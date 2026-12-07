import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type RoomRenameDialogProps = {
  open: boolean;
  roomName: string;
  onOpenChange: (open: boolean) => void;
  onSave: (name: string) => Promise<void>;
};

export function RoomRenameDialog({ open, roomName, onOpenChange, onSave }: RoomRenameDialogProps) {
  const [name, setName] = useState(roomName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const trimmedName = name.trim();
  const invalid = trimmedName.length < 1 || trimmedName.length > 100;

  useEffect(() => {
    if (open) {
      setName(roomName);
      setError("");
    }
  }, [open, roomName]);

  const save = async () => {
    if (invalid || saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave(trimmedName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename this room. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !saving && onOpenChange(nextOpen)}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Rename room</DialogTitle>
          <DialogDescription>Change this room heading without renaming its renders.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label htmlFor="room-rename-name">Room name</Label>
          <Input
            id="room-rename-name"
            autoFocus
            maxLength={100}
            value={name}
            aria-invalid={invalid || !!error}
            aria-describedby="room-rename-help"
            onChange={(event) => { setName(event.target.value); setError(""); }}
            onKeyDown={(event) => { if (event.key === "Enter" && !invalid) void save(); }}
          />
          <p id="room-rename-help" className="text-xs text-muted-foreground">
            Use 1–100 characters. Individual render names will stay unchanged.
          </p>
          {(invalid || error) && (
            <p role="alert" className="text-sm text-destructive">
              {error || "Enter a room name between 1 and 100 characters."}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} disabled={invalid || saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
