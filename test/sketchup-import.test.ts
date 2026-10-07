import { describe, expect, it, vi } from "vitest";
import yauzl from "yauzl";
import { googleDriveFileId, downloadGoogleDriveFile } from "../server/googleDriveImport";
import { sketchupHelperArchive, storedZip } from "../server/sketchupHelperArchive";
import { validateRenderUpload } from "../server/renderModelValidation";
import { measuredRoomGLB } from "./fixtures/renderFixtures";
const id = "model_file_123456";
const link = `https://drive.google.com/file/d/${id}/view?usp=sharing`;
function metadata(up = "y") {
  return { version: 1, format: "pixelcraft-sketchup", sourceUnits: "m", sourceUpAxis: up, componentNames: ["Lobby sofa"],
    camera: { type: "perspective", position: [5, 4, 7], target: [0, 1, 0], up: [0, 1, 0], fov: 45, orthoHeight: 8, aspect: 1.4 } };
}
describe("safe Google Drive model download", () => {
  it("accepts file links and rejects arbitrary hosts, credentials, folders and deceptive hostnames", () => {
    expect(googleDriveFileId(link)).toBe(id);
    expect(googleDriveFileId(`https://drive.google.com/open?id=${id}`)).toBe(id);
    for (const url of ["http://drive.google.com/file/d/abc", "https://127.0.0.1/file/d/" + id,
      "https://drive.google.com.evil.test/file/d/" + id, "https://user:pass@drive.google.com/file/d/" + id,
      "https://drive.google.com/drive/folders/" + id]) expect(() => googleDriveFileId(url)).toThrow();
  });
  it("keeps downloaded bytes and filename without passing login credentials", async () => {
    const bytes = Buffer.from("model bytes");
    const fetcher = vi.fn(async () => new Response(bytes, { headers: {
      "content-type": "application/octet-stream", "content-disposition": 'attachment; filename="room.glb"' } }));
    const result = await downloadGoogleDriveFile(link, "fallback.glb", fetcher);
    expect(result.buffer.equals(bytes)).toBe(true); expect(result.filename).toBe("room.glb");
    expect(fetcher.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });
  it("refuses redirects to private or unrelated hosts and HTML permission pages", async () => {
    const redirect = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } }));
    await expect(downloadGoogleDriveFile(link, "model.glb", redirect)).rejects.toThrow(/trusted download/);
    expect(redirect).toHaveBeenCalledOnce();
    await expect(downloadGoogleDriveFile(link, "model.glb", async () =>
      new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } }))).rejects.toThrow(/Private Drive/);
  });
  it("bounds both declared and streamed bytes, including a distinct native-source limit", async () => {
    await expect(downloadGoogleDriveFile(link, "model.glb", async () => new Response("bytes", { headers: { "content-length": "100" } }), 4)).rejects.toThrow(/Maximum/);
    await expect(downloadGoogleDriveFile(link, "model.glb", async () => new Response("five!"), 4)).rejects.toThrow(/Maximum/);
    expect((await downloadGoogleDriveFile(link, "model.skp", async () => new Response("five!"), 10)).buffer.length).toBe(5);
  });
});
describe("native sources and desktop camera packages", () => {
  it("stores a native original byte-for-byte but does not accept it as renderable geometry", async () => {
    const original = Buffer.concat([Buffer.from([255, 254, 255, 14]), Buffer.from("SketchUp Model", "utf16le"), Buffer.alloc(32)]);
    const result = await validateRenderUpload(original, "room.skp", "native");
    expect(result.format).toBe("skp"); expect(result.resources[0].buffer.equals(original)).toBe(true);
    await expect(validateRenderUpload(original, "room.skp", "model")).rejects.toThrow(/cannot be rendered directly/);
    await expect(validateRenderUpload(Buffer.from("<html>not a model</html>"), "room.skp", "native")).rejects.toThrow(/original SketchUp/);
  });
  it("preserves a GLB and its fixed-camera sidecar without introducing unit scaling", async () => {
    const glb = measuredRoomGLB();
    const zip = storedZip([{ name: "scene.glb", buffer: glb }, { name: "pixelcraft.json", buffer: Buffer.from(JSON.stringify(metadata())) }]);
    const result = await validateRenderUpload(zip, "from-sketchup.zip", "model");
    expect(result.format).toBe("glb"); expect(result.sketchup?.sourceUnits).toBe("m");
    expect(result.sketchup?.camera.position).toEqual([5, 4, 7]);
    expect(result.resources.find(resource => resource.name === "model.glb")?.buffer.equals(glb)).toBe(true);
    expect(result.resources.find(resource => resource.name === "_original.zip")?.buffer.equals(zip)).toBe(true);
  });
  it("imports metre Z-up OBJ metadata and rejects inconsistent or malformed sidecars", async () => {
    const obj = Buffer.from("v 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 2 3\n");
    const result = await validateRenderUpload(storedZip([{ name: "scene.obj", buffer: obj },
      { name: "pixelcraft.json", buffer: Buffer.from(JSON.stringify(metadata("z"))) }]), "desktop.zip", "model");
    expect(result.sketchup?.sourceUpAxis).toBe("z");
    await expect(validateRenderUpload(storedZip([{ name: "scene.glb", buffer: measuredRoomGLB() },
      { name: "pixelcraft.json", buffer: Buffer.from(JSON.stringify(metadata("z"))) }]), "bad.zip", "model")).rejects.toThrow(/Y-up/);
    const invalid = metadata(); invalid.camera.fov = 999;
    await expect(validateRenderUpload(storedZip([{ name: "scene.glb", buffer: measuredRoomGLB() },
      { name: "pixelcraft.json", buffer: Buffer.from(JSON.stringify(invalid)) }]), "invalid.zip", "model")).rejects.toThrow();
  });
  it("produces a valid RBZ containing the extension loader and implementation", async () => {
    const bytes = await sketchupHelperArchive();
    const names: string[] = [];
    await new Promise<void>((resolve, reject) => yauzl.fromBuffer(bytes, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return reject(error);
      zip.on("entry", entry => { names.push(entry.fileName); zip.readEntry(); });
      zip.on("end", resolve); zip.on("error", reject); zip.readEntry();
    }));
    expect(names).toEqual(["pixelcraft.rb", "pixelcraft/main.rb"]);
  });
});
