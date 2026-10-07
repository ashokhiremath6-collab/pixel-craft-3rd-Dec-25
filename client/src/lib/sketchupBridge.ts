import { RENDER_LIMITS } from "@shared/renderWorkspace";

type SketchUpHost = {
  pixelcraft_export: () => void;
  pixelcraft_chunk: (id: string, index: number) => void;
  pixelcraft_release: () => void;
};
const host = () => (window as unknown as { sketchup?: SketchUpHost }).sketchup;
export const hasSketchUpBridge = () => typeof host()?.pixelcraft_export === "function";
let active = false;
export function requestSketchUpExport(onFile: (file: File) => Promise<void>): Promise<void> {
  if (!hasSketchUpBridge()) return Promise.reject(new Error("Open Extensions → Send to Pixelcraft inside desktop SketchUp."));
  if (active) return Promise.reject(new Error("A SketchUp export is already running."));
  active = true;
  return new Promise((resolve, reject) => {
    let id = "", name = "", byteSize = 0, count = 0, next = 0, settled = false, processing = false;
    const parts: BlobPart[] = [];
    const timeout = window.setTimeout(() => finish(new Error("SketchUp export timed out. Retry from the desktop helper.")), 180_000);
    const finish = (error?: Error) => {
      if (settled) return; settled = true; active = false; window.clearTimeout(timeout);
      window.removeEventListener("pixelcraft-export-ready", ready);
      window.removeEventListener("pixelcraft-export-chunk", chunk);
      window.removeEventListener("pixelcraft-export-error", failed);
      host()?.pixelcraft_release(); parts.length = 0;
      error ? reject(error) : resolve();
    };
    const ready = (event: Event) => {
      if (id) { finish(new Error("Unexpected second SketchUp export.")); return; }
      const value = (event as CustomEvent).detail;
      if (!value || typeof value.id !== "string" || value.id.length > 100 || typeof value.name !== "string" ||
          !Number.isInteger(value.bytes) || value.bytes <= 0 || value.bytes > RENDER_LIMITS.uploadBytes ||
          !Number.isInteger(value.chunks) || value.chunks !== Math.ceil(4 * Math.ceil(value.bytes / 3) / (256 * 1024))) {
        finish(new Error("SketchUp returned an invalid or oversized package.")); return;
      }
      id = value.id; name = value.name; byteSize = value.bytes; count = value.chunks;
      host()!.pixelcraft_chunk(id, 0);
    };
    const chunk = (event: Event) => {
      const value = (event as CustomEvent).detail;
      if (!id || value?.id !== id || processing || settled) return;
      if (value.index !== next || typeof value.data !== "string" || value.data.length > 256 * 1024) {
        finish(new Error("SketchUp export chunks arrived out of order.")); return;
      }
      try {
        const binary = atob(value.data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        parts.push(bytes); next++;
        if (next < count) { host()!.pixelcraft_chunk(id, next); return; }
        processing = true;
        const file = new File(parts, name.replace(/[\\/]/g, "-"), { type: "application/zip" });
        if (file.size !== byteSize) throw new Error("SketchUp export is incomplete. Nothing was uploaded.");
        void onFile(file).then(() => finish(), error => finish(error instanceof Error ? error : new Error("SketchUp import failed.")));
      } catch (error) { finish(error instanceof Error ? error : new Error("Invalid SketchUp export.")); }
    };
    const failed = (event: Event) => finish(new Error(String((event as CustomEvent).detail?.message || "SketchUp export failed.")));
    window.addEventListener("pixelcraft-export-ready", ready);
    window.addEventListener("pixelcraft-export-chunk", chunk);
    window.addEventListener("pixelcraft-export-error", failed);
    try { host()!.pixelcraft_export(); } catch (error) { finish(error instanceof Error ? error : new Error("SketchUp helper is unavailable.")); }
  });
}
