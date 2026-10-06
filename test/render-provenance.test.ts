import { describe, expect, it, vi } from "vitest";
import { canonicalJSON, renderContentProvenance, sha256 } from "../server/renderProvenance";
import type { StoredRenderFile } from "../server/renderWorkspaceStore";
import type { RenderRevision } from "../shared/renderWorkspace";
import { measuredScene, renderIds } from "./fixtures/renderFixtures";

const revision = (): RenderRevision => ({
  id: renderIds.source, documentId: renderIds.document, parentId: null,
  status: "accepted", label: "Approved", manifest: measuredScene(), createdAt: "2026-10-06T00:00:00Z",
});
const file = (id: string, resources: StoredRenderFile["resources"]): StoredRenderFile => ({
  id, document_id: renderIds.document, resources,
  descriptor: { id, name: "File", kind: "model", format: "glb", url: "/authorized",
    resources: {}, byteSize: 20, triangles: 0, texturePixels: 0 },
});
const source = () => file(renderIds.source, {
  "room.obj": { path: "/private/root", mime: "text/plain", sha256: sha256("vertices") },
  "room.mtl": { path: "/private/materials", mime: "text/plain", sha256: sha256("materials") },
  "textures/wood.png": { path: "/private/texture", mime: "image/png", sha256: sha256("texture") },
  "_original.zip": { path: "/private/archive", mime: "application/zip", sha256: sha256("archive") },
});
const output = () => file(renderIds.image, { image: { path: "/private/output", mime: "image/png", sha256: sha256("pixels") } });

describe("immutable render content provenance", () => {
  it("hashes bytes and stable JSON, not resource URLs or object insertion order", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(canonicalJSON({ z: [2, 1], a: { y: 2, x: 1 } })).toBe(canonicalJSON({ a: { x: 1, y: 2 }, z: [2, 1] }));
    expect(sha256(canonicalJSON([1, 2]))).not.toBe(sha256(canonicalJSON([2, 1])));
  });
  it("includes materials, textures, original package, exact manifest and separate output identity without mutation", async () => {
    const approved = revision();
    const before = structuredClone(approved);
    const read = vi.fn();
    const result = await renderContentProvenance(approved, [source()], output(), read);
    expect(Object.keys(result.inputs[0].resources)).toEqual(["_original.zip", "room.mtl", "room.obj", "textures/wood.png"]);
    expect(result.manifestSha256).toBe(sha256(canonicalJSON(approved.manifest)));
    expect(result.output.resources.image).toBe(sha256("pixels"));
    expect(result.hashMeaning).toContain("do not certify");
    expect(read).not.toHaveBeenCalled();
    expect(approved).toEqual(before);
  });
  it("deduplicates reused models and includes hidden assets, material overrides and screenshot references", async () => {
    const approved = revision();
    if (approved.manifest.mode !== "scene") throw new Error("Expected scene");
    approved.manifest.screenshotFileId = renderIds.image;
    approved.manifest.assets = [0, 1].map((_, i) => ({
      id: `66666666-6666-4666-8666-66666666666${i}`, name: "Product", kind: "model",
      fileId: renderIds.source, position: [0, 0, 0], rotation: [0, 0, 0], scale: 1, units: "m", visible: false,
      material: { color: "#ffffff", roughness: .5, metalness: 0, textureFileId: renderIds.image },
    }));
    const result = await renderContentProvenance(approved, [output(), source()], output(), vi.fn());
    expect(result.inputs).toHaveLength(2);
    expect(result.inputs.map(input => input.fileId).sort()).toEqual([renderIds.image, renderIds.source].sort());
  });
  it("changes the manifest hash when the fixed camera or dimensions change", async () => {
    const a = revision(), b = revision();
    if (b.manifest.mode !== "scene") throw new Error("Expected scene");
    b.manifest.camera.position[0] += .001;
    const first = await renderContentProvenance(a, [source()], output(), vi.fn());
    const second = await renderContentProvenance(b, [source()], output(), vi.fn());
    expect(first.manifestSha256).not.toBe(second.manifestSha256);
    b.manifest = measuredScene();
    b.manifest.measurements[0].expectedMeters += .001;
    const third = await renderContentProvenance(b, [source()], output(), vi.fn());
    expect(first.manifestSha256).not.toBe(third.manifestSha256);
  });
  it("hashes legacy bytes through an injected reader and propagates unavailable storage", async () => {
    const legacy = source();
    delete legacy.resources["room.obj"].sha256;
    const read = vi.fn().mockResolvedValue(sha256("legacy vertices"));
    const result = await renderContentProvenance(revision(), [legacy], output(), read);
    expect(result.inputs[0].resources["room.obj"]).toBe(sha256("legacy vertices"));
    expect(read).toHaveBeenCalledWith(legacy.resources["room.obj"]);
    read.mockRejectedValue(new Error("Storage offline"));
    await expect(renderContentProvenance(revision(), [legacy], output(), read)).rejects.toThrow("Storage offline");
  });
  it("rejects candidates, missing inputs, foreign documents and corrupt stored digests", async () => {
    await expect(renderContentProvenance({ ...revision(), status: "candidate" }, [source()], output(), vi.fn())).rejects.toThrow("accepted");
    await expect(renderContentProvenance(revision(), [], output(), vi.fn())).rejects.toThrow("missing");
    await expect(renderContentProvenance(revision(), [{ ...source(), document_id: "foreign" }], output(), vi.fn())).rejects.toThrow("missing");
    await expect(renderContentProvenance(revision(), [source()], { ...output(), document_id: "foreign" }, vi.fn())).rejects.toThrow("another document");
    const corrupt = source(); corrupt.resources["room.obj"].sha256 = "not-a-digest";
    await expect(renderContentProvenance(revision(), [corrupt], output(), vi.fn())).rejects.toThrow("Invalid");
  });
});
