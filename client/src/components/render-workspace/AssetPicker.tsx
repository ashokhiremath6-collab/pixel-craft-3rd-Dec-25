import { useState } from "react";
import { AssetPicker as LibraryAssetPicker, type SelectedAsset } from "@/components/AssetPicker";
import { Button } from "@/components/ui/button";
import { ImagePlus } from "lucide-react";

type Props = { onImage: (file: File, name: string) => Promise<void> };

async function getOriginal(asset: SelectedAsset): Promise<File> {
  if (asset.type === "external" && asset.file) return asset.file;
  if (!asset.filePath) throw new Error("The selected asset has no original file path.");
  const path = asset.filePath.startsWith("/objects/") ? asset.filePath : `/objects/${asset.filePath.replace(/^\/+/, "")}`;
  const response = await fetch(path, { credentials: "include" });
  if (!response.ok) throw new Error("Could not retrieve the original asset bytes.");
  const blob = await response.blob();
  const ext = blob.type.includes("png") ? ".png" : blob.type.includes("webp") ? ".webp" : ".jpg";
  return new File([blob], `${asset.displayName}${ext}`, { type: blob.type || "image/jpeg" });
}

export function ArtworkAssetPicker({ onImage }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <>
    <Button variant="outline" onClick={() => setOpen(true)}><ImagePlus className="mr-2 h-4 w-4" />Choose artwork</Button>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    <LibraryAssetPicker open={open} onOpenChange={setOpen} title="Choose original artwork" description="The original image file is uploaded to this scene; thumbnails are never used as source." onSelect={async asset => {
      setBusy(true); setError("");
      try { await onImage(await getOriginal(asset), asset.displayName); }
      catch (cause) { setError(cause instanceof Error ? cause.message : "Could not add image."); }
      finally { setBusy(false); }
    }} />
    {busy && <span className="sr-only">Uploading original artwork</span>}
  </>;
}
