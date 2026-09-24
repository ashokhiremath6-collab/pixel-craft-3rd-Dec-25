import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { GpayQrImage } from "./GpayQrImage";

export function VendorGpayQrUpload({ vendorId }: { vendorId: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [exists, setExists] = useState(false);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const url = `/api/vendors/${encodeURIComponent(vendorId)}/gpay-qr`;

  useEffect(() => {
    let active = true;
    fetch(url).then(r => { if (active) setExists(r.ok); }).catch(() => { if (active) setExists(false); });
    return () => { active = false; };
  }, [url, version]);

  async function upload(file: File) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      toast({ variant: "destructive", title: "Choose a PNG, JPEG or WebP image under 2 MB" });
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append("qr", file);
      const response = await fetch(url, { method: "POST", body: form });
      if (!response.ok) throw new Error((await response.json()).error || "Upload failed");
      setExists(true);
      setVersion(v => v + 1);
      queryClient.invalidateQueries({ queryKey: ['/api/vendors', vendorId, 'gpay-qr-exists'] });
      toast({ title: "GPay QR code saved" });
    } catch (error) {
      toast({ variant: "destructive", title: "Could not upload QR code", description: String(error) });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      const response = await fetch(url, { method: "DELETE" });
      if (!response.ok) throw new Error("Remove failed");
      setExists(false);
      setVersion(v => v + 1);
      queryClient.invalidateQueries({ queryKey: ['/api/vendors', vendorId, 'gpay-qr-exists'] });
      toast({ title: "GPay QR code removed" });
    } catch {
      toast({ variant: "destructive", title: "Could not remove QR code" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-md border p-3">
      <label htmlFor="vendor-gpay-qr" className="text-sm font-medium">GPay payment QR code</label>
      {exists && <GpayQrImage key={version} src={`${url}?v=${version}`} />}
      <input
        id="vendor-gpay-qr"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        disabled={busy}
        className="block w-full text-sm"
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
          e.target.value = "";
        }}
      />
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>Shown to clients on payment requests. Confirm it belongs to this vendor.</span>
        {exists && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={remove}>Remove</Button>}
      </div>
    </div>
  );
}