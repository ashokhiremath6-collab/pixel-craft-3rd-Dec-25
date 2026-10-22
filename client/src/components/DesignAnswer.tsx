import { useId, useMemo, useState, type ReactNode } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

export type DesignAnswerPart =
  | { type: "prose"; text: string }
  | { type: "sketch"; source: string; truncated?: boolean };

export interface SanitizedSketch {
  ok: boolean;
  svg?: string;
  title?: string;
  description?: string;
  viewBox?: string;
  error?: string;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const ELEMENTS = new Set([
  "svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "title", "desc", "defs", "marker", "clippath", "pattern", "use",
]);
const ATTRIBUTES = new Set([
  "xmlns", "viewbox", "width", "height", "x", "y", "x1", "y1", "x2", "y2",
  "cx", "cy", "r", "rx", "ry", "d", "points", "transform", "fill", "fill-rule",
  "fill-opacity", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin",
  "stroke-dasharray", "stroke-dashoffset", "stroke-opacity", "opacity",
  "font-family", "font-size", "font-weight", "text-anchor", "dominant-baseline",
  "dy", "dx", "rotate", "id", "preserveaspectratio", "markerwidth", "markerheight",
  "refx", "refy", "orient", "markerunits", "clip-path", "mask", "marker-start",
  "marker-mid", "marker-end", "patternunits", "patterncontentunits", "patterntransform",
  "href",
]);
const REFERENCE_ATTRIBUTES = new Set([
  "fill", "stroke", "clip-path", "mask", "marker-start", "marker-mid", "marker-end",
]);

/** Split only svg fences; all other markdown fences are left untouched as prose. */
export function splitDesignAnswer(text: string): DesignAnswerPart[] {
  const parts: DesignAnswerPart[] = [];
  const fence = /(^|\n)```svg[^\S\r\n]*\r?\n([\s\S]*?)(\r?\n```|$)/gi;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(text))) {
    const start = match.index + match[1].length;
    const end = fence.lastIndex;
    const prose = text.slice(cursor, start);
    if (prose) parts.push({ type: "prose", text: prose });
    parts.push({ type: "sketch", source: match[2], truncated: match[3] === "" });
    cursor = end;
  }
  if (cursor < text.length) parts.push({ type: "prose", text: text.slice(cursor) });
  return parts.length ? parts : [{ type: "prose", text }];
}

function hasParserError(document: Document): boolean {
  return Array.from(document.getElementsByTagName("*")).some(
    (element) => element.localName.toLowerCase() === "parsererror",
  );
}

function sanitizeElement(element: Element): void {
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name.toLowerCase();
    const value = attribute.value.trim();
    if (
      name.startsWith("on") ||
      !ATTRIBUTES.has(name) ||
      (name === "href" && !/^#[\w:.-]+$/.test(value)) ||
      (REFERENCE_ATTRIBUTES.has(name) && /url\s*\(/i.test(value) && !/^url\(\s*#[\w:.-]+\s*\)$/i.test(value)) ||
      (name !== "xmlns" || value !== SVG_NS) && /(?:javascript|data|https?|file|ftp):/i.test(value) ||
      /url\s*\(/i.test(value) && !REFERENCE_ATTRIBUTES.has(name)
    ) {
      element.removeAttribute(attribute.name);
    }
  }

  for (const child of Array.from(element.children)) {
    const name = child.localName.toLowerCase();
    if (!ELEMENTS.has(name) || (child.namespaceURI !== SVG_NS && child.namespaceURI !== null)) {
      child.remove();
    } else {
      sanitizeElement(child);
    }
  }
}

/** Parse and reduce generated SVG to a strict, resource-free geometry subset. */
export function sanitizeSketch(source: string): SanitizedSketch {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) {
    return { ok: false, error: "This sketch contains unsupported XML declarations." };
  }
  if (!source.trim()) {
    return { ok: false, error: "The sketch is empty or truncated." };
  }

  try {
    const document = new DOMParser().parseFromString(source, "image/svg+xml");
    const root = document.documentElement;
    if (
      hasParserError(document) ||
      root.localName.toLowerCase() !== "svg" ||
      (root.namespaceURI !== SVG_NS && root.namespaceURI !== null)
    ) {
      return { ok: false, error: "The SVG is invalid or truncated." };
    }

    const viewBox = root.getAttribute("viewBox") ?? root.getAttribute("viewbox") ?? "";
    const values = viewBox.trim().split(/[,\s]+/).map(Number);
    if (values.length !== 4 || values.some((value) => !Number.isFinite(value)) || values[2] <= 0 || values[3] <= 0) {
      return { ok: false, error: "The SVG is missing a valid viewBox." };
    }
    const title = Array.from(root.children).find((child) => child.localName.toLowerCase() === "title")?.textContent?.trim();
    const description = Array.from(root.children).find((child) => child.localName.toLowerCase() === "desc")?.textContent?.trim();
    if (!title || !description) {
      return { ok: false, error: "The sketch needs a title and description." };
    }

    sanitizeElement(root);
    root.setAttribute("xmlns", SVG_NS);
    const svg = new XMLSerializer().serializeToString(root);
    return { ok: true, svg, title, description, viewBox: viewBox.trim() };
  } catch {
    return { ok: false, error: "The SVG could not be parsed." };
  }
}

export function downloadSanitizedSketch(svg: string, title: string): void {
  const safeName = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "design-sketch";
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${safeName}.svg`;
  anchor.click();
  URL.revokeObjectURL(url);
}

interface DesignAnswerProps {
  text: string;
  renderMarkdown: (text: string) => ReactNode;
}

export default function DesignAnswer({ text, renderMarkdown }: DesignAnswerProps) {
  const parts = useMemo(() => splitDesignAnswer(text), [text]);
  return (
    <div className="space-y-3">
      {parts.map((part, index) => {
        if (part.type === "prose") {
          return part.text ? <div key={`prose-${index}`}>{renderMarkdown(part.text)}</div> : null;
        }
        const result = sanitizeSketch(part.source);
        if (part.truncated || !result.ok || !result.svg || !result.title) {
          return (
            <div key={`sketch-${index}`} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              <p className="font-medium">Sketch could not be displayed</p>
              <p>{part.truncated ? "The fenced SVG block is incomplete." : result.error ?? "The SVG is invalid or truncated."} Please ask the assistant to retry the labelled sketch.</p>
            </div>
          );
        }
        return (
          <SketchPreview
            key={`sketch-${index}`}
            svg={result.svg}
            title={result.title}
            description={result.description ?? ""}
            viewBox={result.viewBox ?? "0 0 100 60"}
          />
        );
      })}
    </div>
  );
}

function SketchPreview({
  svg,
  title,
  description,
  viewBox,
}: {
  svg: string;
  title: string;
  description: string;
  viewBox: string;
}) {
  const [enlarged, setEnlarged] = useState(false);
  const drawingId = useId();
  return (
    <figure className="overflow-hidden rounded-lg border border-border bg-white">
      <div
        id={drawingId}
        role="region"
        aria-label={`${title} drawing surface`}
        className={`w-full bg-white p-3 sm:p-4 ${enlarged ? "max-h-[70vh] overflow-auto" : "overflow-hidden"}`}
      >
        <img
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
          alt={title}
          className={`block h-auto object-contain ${enlarged ? "max-h-none min-w-[900px] w-[900px]" : "max-h-[460px] w-full"}`}
          style={{ aspectRatio: viewBox.split(/[,\s]+/).slice(2).join("/") }}
        />
      </div>
      <figcaption className="flex flex-wrap items-center gap-3 border-t border-border px-3 py-2.5 sm:px-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">{title}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 gap-1.5"
          aria-expanded={enlarged}
          aria-controls={drawingId}
          onClick={() => setEnlarged((value) => !value)}
        >
          {enlarged ? "Fit sketch" : "Enlarge sketch"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 gap-1.5"
          onClick={() => downloadSanitizedSketch(svg, title)}
        >
          <Download className="h-3.5 w-3.5" />
          Download sketch
        </Button>
      </figcaption>
    </figure>
  );
}
