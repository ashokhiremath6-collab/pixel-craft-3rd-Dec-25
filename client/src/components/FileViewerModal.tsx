import { useState, useEffect, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { X, ExternalLink, Download, ZoomIn, ZoomOut, RotateCcw, Maximize2, Loader2 } from "lucide-react";
import { openPdf } from "@/lib/fileUtils";
import { DxfViewer, DwgWarning } from "@/components/DxfViewer";

interface FileViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  fileUrl: string;
  fileName?: string;
  subtitle?: string;
  defaultZoom?: number;
}

type FileType = "pdf" | "image" | "text" | "word" | "excel" | "cad-dxf" | "cad-dwg" | "detecting";

function guessTypeFromName(fileName?: string, fileUrl?: string): FileType | null {
  const name = (fileName || fileUrl || "").toLowerCase();
  if (name.endsWith(".pdf") || name.includes(".pdf")) return "pdf";
  if (/\.(jpg|jpeg|png|gif|webp|svg|bmp)/.test(name)) return "image";
  if (name.endsWith(".txt")) return "text";
  if (/\.docx?/.test(name)) return "word";
  if (/\.(xlsx?|pptx?)/.test(name)) return "excel";
  if (name.endsWith(".dxf")) return "cad-dxf";
  if (name.endsWith(".dwg")) return "cad-dwg";
  return null;
}

function contentTypeToFileType(ct: string): FileType {
  if (ct.includes("pdf")) return "pdf";
  if (ct.startsWith("image/")) return "image";
  if (ct.includes("text/plain")) return "text";
  if (ct.includes("word") || ct.includes("officedocument.wordprocessing")) return "word";
  if (ct.includes("spreadsheet") || ct.includes("excel") || ct.includes("presentation") || ct.includes("powerpoint")) return "excel";
  return "pdf";
}

function isDocxFile(fileName?: string, fileUrl?: string) {
  return /\.docx(?:$|[?#])/.test((fileName || fileUrl || "").toLowerCase());
}

function wordPreviewDocument(content: string) {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; background: #f5f5f4; color: #1c1917; font-family: Arial, Helvetica, sans-serif; }
      main { max-width: 900px; min-height: 100%; margin: 0 auto; padding: 48px 56px; background: #fff; }
      h1, h2, h3, h4, h5, h6 { margin: 1.2em 0 0.55em; line-height: 1.25; }
      h1 { font-size: 2em; } h2 { font-size: 1.5em; } h3 { font-size: 1.25em; }
      p, li { font-size: 15px; line-height: 1.65; }
      p { margin: 0 0 0.85em; }
      ul, ol { padding-left: 1.5rem; margin: 0 0 1rem; }
      table { width: 100%; margin: 1rem 0; border-collapse: collapse; font-size: 14px; }
      td, th { padding: 8px; border: 1px solid #d6d3d1; text-align: left; vertical-align: top; }
      th { background: #f5f5f4; font-weight: 600; }
      img { max-width: 100%; height: auto; }
      a { color: #1d4ed8; }
    </style>
  </head>
  <body><main>${content}</main></body>
</html>`;
}

export function FileViewerModal({ isOpen, onClose, fileUrl, fileName, subtitle, defaultZoom = 100 }: FileViewerModalProps) {
  const [zoom, setZoom] = useState(defaultZoom);
  const [fitWidth, setFitWidth] = useState(true);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [fileType, setFileType] = useState<FileType>("detecting");
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [blobLoading, setBlobLoading] = useState(false);
  const [blobError, setBlobError] = useState(false);
  const [sheetHtml, setSheetHtml] = useState<string | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetError, setSheetError] = useState(false);
  const [wordHtml, setWordHtml] = useState<string | null>(null);
  const [wordLoading, setWordLoading] = useState(false);
  const [wordError, setWordError] = useState(false);
  const prevBlobUrl = useRef<string | null>(null);
  const [viewportW, setViewportW] = useState(() => window.innerWidth);
  const [viewportH, setViewportH] = useState(() => window.innerHeight);

  const revokePrev = () => {
    if (prevBlobUrl.current) {
      URL.revokeObjectURL(prevBlobUrl.current);
      prevBlobUrl.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen || !fileUrl) return;
    setFileType("detecting");
    setTextContent(null);
    setZoom(defaultZoom);
    setFitWidth(true);
    setBlobUrl(null);
    setBlobError(false);
    setSheetHtml(null);
    setSheetError(false);
    setWordHtml(null);
    setWordError(false);
    revokePrev();

    const guessed = guessTypeFromName(fileName, fileUrl);
    if (guessed) {
      setFileType(guessed);
      return;
    }

    fetch(fileUrl, { method: "HEAD" })
      .then(res => {
        const ct = res.ok ? (res.headers.get("content-type") || "") : "";
        setFileType(contentTypeToFileType(ct));
      })
      .catch(() => setFileType("pdf"));
  }, [isOpen, fileUrl, fileName]);

  // Fetch blob for image types only; PDFs stream directly via their URL
  useEffect(() => {
    if (!isOpen || !fileUrl) return;
    if (fileType !== "image") return;

    revokePrev();
    setBlobUrl(null);
    setBlobLoading(true);
    setBlobError(false);

    fetch(fileUrl)
      .then(res => {
        if (!res.ok) throw new Error("fetch failed");
        return res.blob();
      })
      .then(blob => {
        const url = URL.createObjectURL(blob);
        prevBlobUrl.current = url;
        setBlobUrl(url);
        setBlobLoading(false);
      })
      .catch(() => {
        setBlobError(true);
        setBlobLoading(false);
      });
  }, [isOpen, fileUrl, fileType]);

  // Parse Excel files client-side with SheetJS
  useEffect(() => {
    if (!isOpen || !fileUrl || fileType !== "excel") return;
    setSheetHtml(null);
    setSheetLoading(true);
    setSheetError(false);

    (async () => {
      try {
        const XLSX = await import("xlsx");
        const res = await fetch(fileUrl);
        if (!res.ok) throw new Error("fetch failed");
        const arrayBuffer = await res.arrayBuffer();
        const workbook = XLSX.read(arrayBuffer, { type: "array" });
        const firstSheet = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheet];
        const html = XLSX.utils.sheet_to_html(worksheet, { id: "xlsx-table", editable: false });
        setSheetHtml(html);
        setSheetLoading(false);
      } catch {
        setSheetError(true);
        setSheetLoading(false);
      }
    })();
  }, [isOpen, fileUrl, fileType]);

  // Convert modern Word documents to HTML in the browser. The preview is
  // rendered in a sandboxed iframe below so uploaded document content cannot
  // access the app.
  useEffect(() => {
    if (!isOpen || !fileUrl || fileType !== "word" || !isDocxFile(fileName, fileUrl)) return;

    let cancelled = false;
    setWordHtml(null);
    setWordLoading(true);
    setWordError(false);

    (async () => {
      try {
        const mammothModule = await import("mammoth");
        const mammoth = mammothModule as unknown as {
          default?: { convertToHtml: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }> };
          convertToHtml?: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
        };
        const converter = mammoth.default || mammoth;
        if (!converter.convertToHtml) throw new Error("Word converter unavailable");

        const res = await fetch(fileUrl);
        if (!res.ok) throw new Error("fetch failed");
        const result = await converter.convertToHtml({ arrayBuffer: await res.arrayBuffer() });
        if (!cancelled) {
          setWordHtml(result.value);
          setWordLoading(false);
        }
      } catch {
        if (!cancelled) {
          setWordError(true);
          setWordLoading(false);
        }
      }
    })();

    return () => { cancelled = true; };
  }, [isOpen, fileUrl, fileName, fileType]);

  // Text content fetch
  useEffect(() => {
    if (fileType === "text" && isOpen && fileUrl) {
      fetch(fileUrl)
        .then(res => res.text())
        .then(text => setTextContent(text))
        .catch(() => setTextContent("Unable to load file content"));
    }
  }, [fileType, isOpen, fileUrl]);

  // Cleanup blob URL when modal closes
  useEffect(() => {
    if (!isOpen) {
      revokePrev();
      setBlobUrl(null);
    }
  }, [isOpen]);

  const handleDownload = () => {
    const link = document.createElement("a");
    link.href = fileUrl;
    link.download = fileName || "download";
    link.click();
  };

  const handleOpenExternal = () => {
    if (fileType === "pdf") {
      openPdf(fileUrl);
    } else {
      window.open(fileUrl, "_blank", "noopener,noreferrer");
    }
  };

  // Keep viewport dimensions in sync with window resizes / device rotation
  useEffect(() => {
    const onResize = () => {
      setViewportW(window.innerWidth);
      setViewportH(window.innerHeight);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handleClose = () => {
    setZoom(defaultZoom);
    setFitWidth(true);
    onClose();
  };

  const handleZoomIn = () => { setFitWidth(false); setZoom(z => Math.min(z + 25, 500)); };
  const handleZoomOut = () => { setFitWidth(false); setZoom(z => Math.max(z - 25, 25)); };
  const handleResetZoom = () => { setFitWidth(true); setZoom(defaultZoom); };

  const canZoom = fileType === "pdf" || fileType === "image";
  const isCad = fileType === "cad-dxf" || fileType === "cad-dwg";

  // A4 at 96 dpi = 794px. When narrower, scale iframe down so full width is visible.
  const PDF_NATURAL_WIDTH = 794;

  const renderBody = () => {
    if (fileType === "cad-dxf") {
      return <DxfViewer fileUrl={fileUrl} fileName={fileName} onDownload={handleDownload} />;
    }
    if (fileType === "cad-dwg") {
      return <DwgWarning fileName={fileName} onDownload={handleDownload} />;
    }
    if (fileType === "detecting") {
      return (
        <div className="flex items-center justify-center h-full">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      );
    }
    if (fileType === "pdf") {
      // Dialog is max-w-[95vw] with a ~56px header, so:
      const containerW = viewportW * 0.95;
      const containerH = viewportH * 0.95 - 56;
      const isMobile = containerW < PDF_NATURAL_WIDTH;

      if (isMobile) {
        // On narrow screens (phones in portrait), iOS Safari ignores #zoom URL params.
        // Instead: render the iframe at A4 natural width (794px) and apply a CSS
        // transform to scale it down. This avoids iframe remounts on every zoom change
        // (which caused "instability"), and works around iOS's PDF viewer limitations.
        //
        // Geometry:
        //   fitScale         — shrinks the PDF so its full width fits the container
        //   effectiveScale   — fitScale × (zoom/100) when user zooms in
        //   visualW          — how wide the PDF appears after scaling
        //   iframeH          — iframe height before scaling; after scale it fills containerH
        //
        // When zoomed in (visualW > containerW), the outer div acts as the scroll
        // container. Because the iframe has no internal horizontal overflow (794px iframe
        // shows the full PDF width), horizontal touch events propagate to the outer div.
        const fitScale = containerW / PDF_NATURAL_WIDTH;
        const effectiveScale = fitWidth ? fitScale : fitScale * (zoom / 100);
        const visualW = PDF_NATURAL_WIDTH * effectiveScale;
        const iframeH = containerH > 0 ? containerH / effectiveScale : undefined;

        return (
          <div
            style={{
              width: "100%",
              height: "100%",
              overflow: "auto",
              WebkitOverflowScrolling: "touch",
            } as React.CSSProperties}
          >
            {/* Inner wrapper defines the scrollable content size */}
            <div style={{
              position: "relative",
              width: Math.max(containerW, visualW),
              height: containerH > 0 ? containerH : "100%",
              flexShrink: 0,
            }}>
              <iframe
                key={`${fileUrl}-mobile`}
                src={`${fileUrl}#toolbar=0&navpanes=0&scrollbar=1`}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: PDF_NATURAL_WIDTH,
                  height: iframeH ?? "100%",
                  border: "none",
                  display: "block",
                  transformOrigin: "top left",
                  transform: `scale(${effectiveScale})`,
                }}
                title={fileName || "PDF viewer"}
                data-testid="file-viewer-pdf"
              />
            </div>
          </div>
        );
      }

      // Desktop: use URL-based zoom — works in Chrome/Firefox PDF.js viewers
      const pdfZoom = fitWidth ? "FitH" : zoom;
      return (
        <iframe
          key={`${fileUrl}-${pdfZoom}`}
          src={`${fileUrl}#toolbar=0&navpanes=0&scrollbar=1&zoom=${pdfZoom}`}
          style={{ width: "100%", height: "100%", border: "none", display: "block" }}
          title={fileName || "PDF viewer"}
          data-testid="file-viewer-pdf"
        />
      );
    }
    if (fileType === "image") {
      const src = blobUrl || fileUrl;
      return (
        <div style={{
          width: "100%",
          height: "100%",
          overflow: "auto",
          display: "flex",
          alignItems: zoom <= 100 ? "center" : "flex-start",
          justifyContent: zoom <= 100 ? "center" : "flex-start",
        }}>
          <div style={{
            width: zoom > 100 ? `${zoom}%` : "100%",
            height: zoom > 100 ? `${zoom}%` : "100%",
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}>
            <img
              src={src}
              alt={fileName || "Image viewer"}
              style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
              data-testid="file-viewer-image"
            />
          </div>
        </div>
      );
    }
    if (fileType === "text") {
      return (
        <div className="p-4 h-full overflow-auto">
          {textContent === null ? (
            <div className="flex items-center justify-center h-full">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <pre className="whitespace-pre-wrap break-words text-sm font-mono bg-background p-4 rounded-md" data-testid="file-viewer-text">
              {textContent}
            </pre>
          )}
        </div>
      );
    }
    if (fileType === "excel") {
      if (sheetLoading) {
        return (
          <div className="flex flex-col items-center justify-center h-full gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Loading spreadsheet…</p>
          </div>
        );
      }
      if (sheetError || !sheetHtml) {
        return (
          <div className="flex flex-col items-center justify-center h-full gap-4 p-8">
            <p className="text-sm text-muted-foreground">Could not display this file inline.</p>
            <Button onClick={handleDownload} data-testid="button-download-office">
              <Download className="w-4 h-4 mr-2" />
              Download File
            </Button>
          </div>
        );
      }
      return (
        <div
          className="w-full h-full overflow-auto p-4 bg-white"
          data-testid="file-viewer-excel"
          dangerouslySetInnerHTML={{ __html: `<style>
            #xlsx-table { border-collapse: collapse; font-size: 13px; font-family: Arial, sans-serif; min-width: 100%; }
            #xlsx-table td, #xlsx-table th { border: 1px solid #d0d0d0; padding: 4px 8px; white-space: nowrap; }
            #xlsx-table tr:first-child td, #xlsx-table tr:first-child th { background: #f0f0f0; font-weight: 600; }
            #xlsx-table tr:nth-child(even) td { background: #fafafa; }
          </style>${sheetHtml}` }}
        />
      );
    }
    if (fileType === "word") {
      if (!isDocxFile(fileName, fileUrl)) {
        return (
          <div className="flex flex-col items-center justify-center h-full gap-4 p-8">
            <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-2">
              <Download className="w-8 h-8 text-primary" />
            </div>
            <div className="text-center">
              <p className="font-medium mb-1">{fileName}</p>
              <p className="text-sm text-muted-foreground">Older .doc files need to be downloaded to open.</p>
            </div>
            <Button onClick={handleDownload} data-testid="button-download-office">
              <Download className="w-4 h-4 mr-2" />
              Download File
            </Button>
          </div>
        );
      }
      if (wordLoading) {
        return (
          <div className="flex flex-col items-center justify-center h-full gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Loading Word document…</p>
          </div>
        );
      }
      if (wordError || wordHtml === null) {
        return (
          <div className="flex flex-col items-center justify-center h-full gap-4 p-8">
            <p className="text-sm text-muted-foreground">Could not display this Word document inline.</p>
            <Button onClick={handleDownload} data-testid="button-download-office">
              <Download className="w-4 h-4 mr-2" />
              Download File
            </Button>
          </div>
        );
      }
      return (
        <iframe
          srcDoc={wordPreviewDocument(wordHtml)}
          sandbox=""
          className="w-full h-full border-0"
          title={fileName || "Word document viewer"}
          data-testid="file-viewer-word"
        />
      );
    }
    return (
      <iframe
        src={`${fileUrl}#toolbar=0&navpanes=0&scrollbar=1&view=FitH`}
        className="w-full h-full border-0"
        title={fileName || "File viewer"}
        data-testid="file-viewer-pdf"
      />
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) handleClose(); }}>
      <DialogContent className="max-w-[95vw] max-h-[95vh] w-full h-full p-0">
        <DialogHeader className="p-3 border-b bg-background">
          <div className="flex items-center justify-between gap-2">
            <div className="flex-1 min-w-0">
              <DialogTitle className="text-sm truncate" data-testid="viewer-file-name">
                {fileName || "File Viewer"}
              </DialogTitle>
              {subtitle && (
                <p className="text-xs text-muted-foreground truncate mt-0.5">{subtitle}</p>
              )}
            </div>
            <div className="flex items-center gap-1">
              {canZoom && (
                <>
                  <Button variant="ghost" size="icon" onClick={handleZoomOut} disabled={!fitWidth && zoom <= 25} data-testid="button-zoom-out">
                    <ZoomOut className="w-4 h-4" />
                  </Button>
                  <span className="text-xs text-muted-foreground min-w-[3rem] text-center">
                    {fitWidth && fileType === "pdf" ? "Fit" : `${zoom}%`}
                  </span>
                  <Button variant="ghost" size="icon" onClick={handleZoomIn} disabled={!fitWidth && zoom >= 500} data-testid="button-zoom-in">
                    <ZoomIn className="w-4 h-4" />
                  </Button>
                  <Button variant="ghost" size="icon" onClick={handleResetZoom} title="Reset to fit width" data-testid="button-reset-zoom">
                    <RotateCcw className="w-4 h-4" />
                  </Button>
                  <Button variant="ghost" size="icon" onClick={handleResetZoom} title="Fit to width" data-testid="button-fit-width">
                    <Maximize2 className="w-4 h-4" />
                  </Button>
                  <div className="w-px h-6 bg-border mx-1" />
                </>
              )}
              <Button variant="ghost" size="icon" onClick={handleOpenExternal} title="Open in new tab" data-testid="button-open-external">
                <ExternalLink className="w-4 h-4" />
              </Button>
              <Button variant="ghost" size="icon" onClick={handleDownload} title="Download file" data-testid="button-download-file">
                <Download className="w-4 h-4" />
              </Button>
              <Button variant="destructive" size="sm" onClick={handleClose} className="ml-2" data-testid="button-close-viewer">
                <X className="w-4 h-4 mr-1" />
                Close
              </Button>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 bg-muted/30" style={{ height: "calc(95vh - 56px)", overflow: "hidden", display: "flex", flexDirection: "column" }}>
          {renderBody()}
        </div>
      </DialogContent>
    </Dialog>
  );
}
