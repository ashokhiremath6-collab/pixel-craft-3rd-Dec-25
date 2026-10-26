import { useEffect, useState } from "react";
import { Download, Loader2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Prepare before the click: iOS requires share() during a fresh user gesture. */
export function PdfShareButton({ fileUrl, fileName }: { fileUrl: string; fileName?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setFile(null);
    setError("");
    setSharing(false);
    void (async () => {
      try {
        const response = await fetch(fileUrl, { signal: controller.signal });
        if (!response.ok) throw new Error(`Could not prepare PDF (HTTP ${response.status}).`);
        const blob = await response.blob();
        // Never forward an HTML login/error page disguised as a drawing.
        if ((await blob.slice(0, 5).text()) !== "%PDF-") {
          throw new Error("The downloaded file is not a PDF. Close and reopen the drawing to try again.");
        }
        const name = (fileName || "drawing.pdf").replace(/[/\\]/g, "_");
        if (!controller.signal.aborted) {
          setFile(new File([blob], /\.pdf$/i.test(name) ? name : `${name}.pdf`, { type: "application/pdf" }));
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not prepare PDF.");
      }
    })();
    return () => controller.abort();
  }, [fileUrl, fileName, retry]);

  let canShare = false;
  try {
    canShare = !!file && !!navigator.share && !!navigator.canShare?.({ files: [file] });
  } catch { /* Unsupported file sharing uses the explicit download option. */ }

  const handleShare = async () => {
    if (!file) return;
    setError("");
    if (!canShare) {
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Give Safari time to start the download before releasing its URL.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return;
    }
    setSharing(true);
    try {
      // Share the actual file, never the private app URL or an expiring link.
      await navigator.share({ files: [file] });
    } catch (err) {
      if (!(err && typeof err === "object" && "name" in err && err.name === "AbortError")) {
        setError("Could not open file sharing. Try again, or use the download button to save and forward the PDF.");
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-left">
      <Button size="sm" variant="outline" onClick={handleShare} disabled={!file || sharing}>
        {!file && !error ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> :
          canShare ? <Share2 className="mr-2 h-4 w-4" /> : <Download className="mr-2 h-4 w-4" />}
        {!file ? error ? "PDF unavailable" : "Preparing PDF…" : sharing ? "Sharing…" : canShare ? "Share PDF" : "Save PDF to forward"}
      </Button>
      {error ? (
        <span className="text-xs text-destructive" role="alert">
          {error} {!file && <button className="underline" onClick={() => setRetry(value => value + 1)}>Retry</button>}
        </span>
      ) : file && !canShare ? (
        <span className="text-xs text-muted-foreground">Save the file, then attach it in WhatsApp or email.</span>
      ) : null}
    </div>
  );
}
