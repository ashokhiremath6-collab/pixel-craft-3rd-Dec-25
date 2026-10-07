// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasSketchUpBridge, requestSketchUpExport } from "../client/src/lib/sketchupBridge";
const emit = (name: string, detail: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));
function installHost(bytes = new Uint8Array([80, 75, 3, 4])) {
  const encoded = Buffer.from(bytes).toString("base64"), id = "export-1";
  const sketchup = {
    pixelcraft_export: vi.fn(() => emit("pixelcraft-export-ready", { id, name: "scene.zip", bytes: bytes.length, chunks: Math.ceil(encoded.length / (256 * 1024)) })),
    pixelcraft_chunk: vi.fn((_id: string, index: number) => emit("pixelcraft-export-chunk", { id, index, data: encoded.slice(index * 256 * 1024, (index + 1) * 256 * 1024) })),
    pixelcraft_release: vi.fn(),
  };
  (window as any).sketchup = sketchup;
  return sketchup;
}
afterEach(() => { delete (window as any).sketchup; vi.useRealTimers(); });
describe("desktop authenticated-page transfer", () => {
  it("requires the actual desktop bridge rather than faking conversion in an ordinary browser", async () => {
    expect(hasSketchUpBridge()).toBe(false);
    await expect(requestSketchUpExport(vi.fn())).rejects.toThrow(/desktop SketchUp/);
  });
  it("assembles ordered chunks once and passes the complete package to the normal uploader", async () => {
    const bytes = new Uint8Array(300_000).fill(42), host = installHost(bytes);
    const upload = vi.fn(async (file: File) => { expect(file.name).toBe("scene.zip"); expect(file.size).toBe(bytes.length); });
    await requestSketchUpExport(upload);
    expect(upload).toHaveBeenCalledOnce(); expect(host.pixelcraft_chunk).toHaveBeenCalledTimes(2); expect(host.pixelcraft_release).toHaveBeenCalledOnce();
  });
  it("rejects incomplete data without uploading and releases the export", async () => {
    const host = installHost(); host.pixelcraft_chunk.mockImplementation((_id, index) =>
      emit("pixelcraft-export-chunk", { id: "export-1", index, data: btoa("x") }));
    const upload = vi.fn();
    await expect(requestSketchUpExport(upload)).rejects.toThrow(/incomplete/);
    expect(upload).not.toHaveBeenCalled(); expect(host.pixelcraft_release).toHaveBeenCalledOnce();
  });
  it("surfaces export failures without uploading", async () => {
    const host = installHost(); host.pixelcraft_export.mockImplementation(() => { emit("pixelcraft-export-error", { message: "GLB unsupported by this desktop version" }); });
    const upload = vi.fn();
    await expect(requestSketchUpExport(upload)).rejects.toThrow(/unsupported/);
    expect(upload).not.toHaveBeenCalled(); expect(host.pixelcraft_release).toHaveBeenCalledOnce();
  });
});
