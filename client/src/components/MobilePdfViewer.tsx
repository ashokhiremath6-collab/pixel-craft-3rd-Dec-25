import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Button } from "@/components/ui/button";

interface MobilePdfViewerProps {
  fileUrl: string;
  zoom: number;
  fitWidth: boolean;
  onDownload: () => void;
}

export function MobilePdfViewer({ fileUrl, zoom, fitWidth, onDownload }: MobilePdfViewerProps) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [width, setWidth] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(entries => {
      setWidth(entries[0].contentRect.width);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let task: ReturnType<typeof import("pdfjs-dist").getDocument> | undefined;
    setPdf(null);
    setPageNumber(1);
    setLoading(true);
    setError(false);

    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        // Signed storage URLs authorize themselves and use wildcard CORS.
        // Sending cookies makes browsers reject that response. App endpoints
        // still need the session cookie for their authorization checks.
        const sameOrigin = new URL(fileUrl, window.location.href).origin === window.location.origin;
        task = pdfjs.getDocument({ url: fileUrl, withCredentials: sameOrigin });
        const document = await task.promise;
        if (!cancelled) {
          setPdf(document);
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setError(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (task) void task.destroy();
    };
  }, [fileUrl]);

  useEffect(() => {
    if (!pdf || !width || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]> | undefined;
    setRendering(true);

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const base = page.getViewport({ scale: 1 });
        const scale = ((width - 24) / base.width) * (fitWidth ? 1 : zoom / 100);
        const viewport = page.getViewport({ scale });
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.ceil(viewport.width * pixelRatio);
        canvas.height = Math.ceil(viewport.height * pixelRatio);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable");
        renderTask = page.render({
          canvasContext: context,
          viewport,
          transform: pixelRatio === 1 ? undefined : [pixelRatio, 0, 0, pixelRatio, 0, 0],
        });
        await renderTask.promise;
        if (!cancelled) setRendering(false);
      } catch (cause) {
        if (!cancelled && !(cause instanceof Error && cause.name === "RenderingCancelledException")) {
          setError(true);
          setRendering(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, width, zoom, fitWidth]);

  const changePage = (next: number) => {
    setPageNumber(next);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
        <p>Could not display this PDF. You can download it to view all pages.</p>
        <Button onClick={onDownload}>Download PDF</Button>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="flex h-full min-w-0 flex-col">
      {pdf && (
        <div className="flex shrink-0 items-center justify-center gap-3 border-b bg-background p-2">
          <Button variant="outline" size="sm" onClick={() => changePage(pageNumber - 1)}
            disabled={pageNumber <= 1} aria-label="Previous PDF page">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-24 text-center text-sm" aria-live="polite">
            Page {pageNumber} of {pdf.numPages}
          </span>
          <Button variant="outline" size="sm" onClick={() => changePage(pageNumber + 1)}
            disabled={pageNumber >= pdf.numPages} aria-label="Next PDF page">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto p-3" style={{ WebkitOverflowScrolling: "touch" }}>
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin" /> Loading PDF…
          </div>
        ) : (
          <div className="relative mx-auto w-fit">
            <canvas ref={canvasRef} className="block bg-white shadow-sm" aria-label={`PDF page ${pageNumber}`} />
            {rendering && <span className="absolute inset-0 flex items-center justify-center bg-background/70">
              <Loader2 className="h-5 w-5 animate-spin" />
            </span>}
          </div>
        )}
      </div>
    </div>
  );
}