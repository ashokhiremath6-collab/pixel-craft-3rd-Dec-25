import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { validateRenderUpload, safeResourceName } from "../server/renderModelValidation";
import { measuredRoomGLB, storedZip } from "./fixtures/renderFixtures";

describe("protected model import validation", () => {
  it("accepts the measured fixture without altering source bytes", async () => {
    const bytes = measuredRoomGLB();
    const validated = await validateRenderUpload(bytes, "measured-room.glb", "model");
    expect(validated.format).toBe("glb");
    expect(validated.triangles).toBe(6);
    expect(validated.resources[0].buffer.equals(bytes)).toBe(true);
  });
  it("fails explicitly for native SketchUp, truncation, unsupported extensions and external textures", async () => {
    await expect(validateRenderUpload(Buffer.from("sketchup"), "room.skp", "model")).rejects.toThrow(/Export SketchUp/);
    await expect(validateRenderUpload(measuredRoomGLB().subarray(0, 60), "room.glb", "model")).rejects.toThrow(/Invalid GLB/);
    await expect(validateRenderUpload(measuredRoomGLB({ images: [{ uri: "https://example.com/private.png" }] }), "room.glb", "model")).rejects.toThrow(/self-contained/);
    await expect(validateRenderUpload(measuredRoomGLB({ extensionsUsed: ["KHR_draco_mesh_compression"] }), "room.glb", "model")).rejects.toThrow(/unsupported/);
    await expect(validateRenderUpload(measuredRoomGLB({ nodes: [{ children: [0], mesh: 0 }] }), "room.glb", "model")).rejects.toThrow(/cycle/);
  });
  it("rejects traversal, absolute/URL paths and disguised HTML imagery", async () => {
    for (const path of ["../x.png", "/x", "C:\\x", "https://x", "a/../../b", "a/%2e%2e/x"]) expect(() => safeResourceName(path)).toThrow();
    expect(safeResourceName("textures/plaster.jpg")).toBe("textures/plaster.jpg");
    await expect(validateRenderUpload(Buffer.from("<html>oops</html>"), "image.png", "image")).rejects.toThrow();
  });
  it("preserves artwork source aspect and rejects missing OBJ materials", async () => {
    const png = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#ff0000" } }).png().toBuffer();
    const image = await validateRenderUpload(png, "art.png", "image");
    expect(image.imageAspect).toBe(2); expect(image.texturePixels).toBe(20000);
    const obj = Buffer.from("mtllib missing.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3");
    await expect(validateRenderUpload(obj, "room.obj", "model")).rejects.toThrow(/Missing/);
    await expect(validateRenderUpload(Buffer.from("v 0 0 0\nf 1 2 999"), "room.obj", "model")).rejects.toThrow(/face references/);
  });
  it("loads packaged OBJ materials and original textures without losing the original archive", async () => {
    const texture = await sharp({ create: { width: 32, height: 16, channels: 3, background: "#aabbcc" } }).png().toBuffer();
    const zip = storedZip([
      { name: "room.obj", data: Buffer.from("mtllib materials/room.mtl\nv 0 0 0\nv 6 0 0\nv 0 2.8 0\nusemtl plaster\nf 1 2 3\n") },
      { name: "materials/room.mtl", data: Buffer.from("newmtl plaster\nKd 0.8 0.8 0.8\nmap_Kd ../textures/plaster.png\n") },
      { name: "textures/plaster.png", data: texture },
    ]);
    const model = await validateRenderUpload(zip, "room.zip", "model");
    expect(model.format).toBe("obj"); expect(model.triangles).toBe(1); expect(model.texturePixels).toBe(512);
    expect(model.resources.find(resource => resource.name === "_original.zip")?.buffer.equals(zip)).toBe(true);
    expect(model.resources.find(resource => resource.name === "textures/plaster.png")?.buffer.equals(texture)).toBe(true);
  });
  it("rejects dangerous ZIP paths and excessive expanded size before loading resources", async () => {
    await expect(validateRenderUpload(storedZip([{ name: "../outside.obj", data: Buffer.from("bad") }]), "room.zip", "model")).rejects.toThrow();
    await expect(validateRenderUpload(storedZip([{ name: "huge.obj", data: Buffer.from("bad"), declaredSize: 110 * 1024 * 1024 }]), "room.zip", "model")).rejects.toThrow();
  });
});
