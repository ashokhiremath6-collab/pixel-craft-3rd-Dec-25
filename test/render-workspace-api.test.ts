import { beforeEach, describe, it, expect, vi } from "vitest";
import express from "express";
import supertest from "supertest";
import { measuredScene, renderIds } from "./fixtures/renderFixtures";
import type { RenderDocument } from "../shared/renderWorkspace";
const mocks = vi.hoisted(() => ({
  get: vi.fn(), files: vi.fn(), getProject: vi.fn(), candidate: vi.fn(), apply: vi.fn(), discard: vi.fn(),
  revisions: vi.fn(), file: vi.fn(), createMoodboard: vi.fn(),
  driveDownload: vi.fn(), addFile: vi.fn(), saveObject: vi.fn(), deleteObject: vi.fn(),
  project: "44444444-4444-4444-8444-444444444444",
}));
vi.mock("../server/db", () => ({ pool: { query: vi.fn(async () => ({ rows: [], rowCount: 0 })) } }));
vi.mock("../server/renderWorkspaceStore", () => ({ renderStore: {
  get: mocks.get, files: mocks.files, candidate: mocks.candidate, apply: mocks.apply, discard: mocks.discard,
  revisions: mocks.revisions, file: mocks.file, addFile: mocks.addFile,
} }));
vi.mock("../server/storage", () => ({ storage: { getProject: mocks.getProject, createMoodboard: mocks.createMoodboard } }));
vi.mock("../server/googleDriveImport", () => ({ downloadGoogleDriveFile: mocks.driveDownload }));
vi.mock("../server/objectStorage", () => ({
  ObjectStorageService: class { getPrivateObjectDir() { return "/private-bucket/workspace"; } },
  objectStorageClient: { bucket: () => ({ file: () => ({ save: mocks.saveObject, delete: mocks.deleteObject }) }) },
  parseObjectPath: (value: string) => ({ bucketName: "private-bucket", objectName: value }),
}));
vi.mock("../server/localAuth", () => ({ requireAuth: (req: any, res: any, next: any) => {
  if (!req.headers["x-test-user"]) return res.status(401).json({ error: "Unauthorized" });
  req.user = { id: "fixture-user" }; req.orgId = req.headers["x-test-org"] || "workspace-a"; next();
} }));
vi.mock("../server/projectFeatureAccess", () => ({
  getEffectiveFeatureContext: async (req: any) => ({ role: req.headers["x-test-role"] || "designer", orgId: req.orgId,
    accessibleProjectIds: new Set(req.headers["x-test-access"] === "none" ? [] : [mocks.project]) }),
  hasFeatureOnProject: (context: any) => context.role !== "blocked",
}));
import { registerRenderWorkspaceRoutes, validateManifestFiles } from "../server/renderWorkspaceRoutes";
const document: RenderDocument = { id: renderIds.document, projectId: mocks.project, name: "Measured room", mode: "scene", headId: null, lockVersion: 0, createdAt: new Date().toISOString() };
function app() { const application = express(); application.use(express.json()); registerRenderWorkspaceRoutes(application, async () => {}); return application; }
function file(id: string, overrides = {}) {
  return { id, document_id: document.id, descriptor: { id, kind: "model", format: "glb", triangles: 6, texturePixels: 0, ...overrides },
    resources: { root: { path: "/private/model", mime: "model/gltf-binary", sha256: "a".repeat(64) } } };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockImplementation(async (_id: string, orgId: string) => orgId === "workspace-a" ? document : undefined);
  mocks.getProject.mockResolvedValue({ id: mocks.project, orgId: "workspace-a" });
  mocks.files.mockResolvedValue([file(renderIds.source)]);
  mocks.candidate.mockResolvedValue({ id: "new-candidate", status: "candidate" });
  mocks.revisions.mockResolvedValue([]); mocks.file.mockResolvedValue(undefined);
  mocks.createMoodboard.mockResolvedValue({ id: "saved-render" });
  mocks.saveObject.mockResolvedValue(undefined); mocks.addFile.mockResolvedValue(undefined);
});
describe("render workspace boundaries", () => {
  it("authorizes Drive import before downloading or allocating source storage", async () => {
    const endpoint = `/api/render-workspaces/${document.id}/drive-import`;
    expect((await supertest(app()).post(endpoint).send({ url: "https://drive.google.com/file/d/testfile12345/view", kind: "native" })).status).toBe(401);
    expect((await supertest(app()).post(endpoint).set("x-test-user", "yes").set("x-test-org", "workspace-b")
      .send({ url: "https://drive.google.com/file/d/testfile12345/view", kind: "native" })).status).toBe(404);
    expect(mocks.driveDownload).not.toHaveBeenCalled(); expect(mocks.saveObject).not.toHaveBeenCalled();
  });
  it("keeps an imported native original private and does not create or accept a render revision", async () => {
    const buffer = Buffer.concat([Buffer.from([255, 254, 255, 14]), Buffer.from("SketchUp Model", "utf16le"), Buffer.alloc(32)]);
    mocks.driveDownload.mockResolvedValue({ filename: "room.skp", buffer });
    const result = await supertest(app()).post(`/api/render-workspaces/${document.id}/drive-import`).set("x-test-user", "yes")
      .send({ url: "https://drive.google.com/file/d/testfile12345/view", kind: "native" });
    expect(result.status).toBe(201); expect(result.body.kind).toBe("native"); expect(result.body.format).toBe("skp");
    expect(result.body.url).toContain("/api/render-workspaces/files/");
    expect(mocks.saveObject.mock.calls[0][0].equals(buffer)).toBe(true);
    expect(mocks.addFile).toHaveBeenCalledOnce(); expect(mocks.candidate).not.toHaveBeenCalled(); expect(mocks.apply).not.toHaveBeenCalled();
  });
  it("protects the helper download with project access", async () => {
    const path = `/api/render-workspaces/sketchup-helper?projectId=${mocks.project}`;
    expect((await supertest(app()).get(path)).status).toBe(401);
    expect((await supertest(app()).get(path).set("x-test-user", "yes").set("x-test-access", "none")).status).toBe(403);
    const result = await supertest(app()).get(path).set("x-test-user", "yes");
    expect(result.status).toBe(200); expect(result.headers["content-disposition"]).toContain(".rbz");
  });
  it("blocks legacy raw-image publishing even for an admin", async () => {
    const result = await supertest(app()).post("/api/ai-renders/save").set("x-test-user", "yes").set("x-test-role", "admin")
      .send({ imageData: "unaccepted-candidate", projectId: mocks.project });
    expect(result.status).toBe(409); expect(mocks.createMoodboard).not.toHaveBeenCalled();
  });
  it("requires sign-in and active-workspace ownership", async () => {
    expect((await supertest(app()).get(`/api/render-workspaces/${document.id}`)).status).toBe(401);
    expect((await supertest(app()).get(`/api/render-workspaces/${document.id}`).set("x-test-user", "yes").set("x-test-org", "workspace-b")).status).toBe(404);
  });
  it("never allows the admin fast path to bypass project membership", async () => {
    const request = supertest(app()).post(`/api/render-workspaces/${document.id}/revisions`)
      .set("x-test-user", "yes").set("x-test-role", "admin").set("x-test-access", "none");
    const result = await request.send({ manifest: measuredScene(), label: "Candidate", expectedVersion: 0, parentId: null });
    expect(result.status).toBe(403); expect(mocks.candidate).not.toHaveBeenCalled();
  });
  it("blocks portal roles from workspace editing before consuming uploads", async () => {
    const result = await supertest(app()).post(`/api/render-workspaces/${document.id}/files`)
      .set("x-test-user", "yes").set("x-test-role", "client").attach("file", Buffer.from("foo"), "room.glb").field("kind", "model");
    expect(result.status).toBe(403); expect(mocks.files).not.toHaveBeenCalled();
  });
  it("persists a candidate, not an automatic accepted replacement", async () => {
    const result = await supertest(app()).post(`/api/render-workspaces/${document.id}/revisions`).set("x-test-user", "yes")
      .send({ manifest: measuredScene(), label: "Import room", expectedVersion: 0, parentId: null });
    expect(result.status).toBe(201); expect(result.body.status).toBe("candidate"); expect(mocks.apply).not.toHaveBeenCalled();
  });
  it("rejects references from other documents and mismatched composition types", async () => {
    mocks.files.mockResolvedValue([]);
    await expect(validateManifestFiles(document, measuredScene())).rejects.toThrow(/belong/);
    await expect(validateManifestFiles({ ...document, mode: "concept" }, measuredScene())).rejects.toThrow(/cannot be mixed/);
  });
  it("requires standard GLB coordinates and faithful artwork proportions", async () => {
    const scene = measuredScene(); scene.sourceUnits = "cm";
    await expect(validateManifestFiles(document, scene)).rejects.toThrow(/GLB uses metres/);
    scene.sourceUnits = "m";
    mocks.files.mockResolvedValue([file(renderIds.source), file(renderIds.image, { format: "image", kind: "image", imageAspect: 2 })]);
    scene.assets = [{ id: renderIds.image, fileId: renderIds.image, kind: "artwork", name: "Original art", units: "m",
      position: [0, 1, 0], rotation: [0, 0, 0], scale: 1, visible: true, widthMeters: 1, heightMeters: 1 }];
    await expect(validateManifestFiles(document, scene)).rejects.toThrow(/aspect ratio/);
    scene.assets[0].heightMeters = .5;
    await expect(validateManifestFiles(document, scene)).resolves.toBeUndefined();
  });
  it("rejects stale concurrent saves with an explicit conflict", async () => {
    mocks.apply.mockRejectedValue(Object.assign(new Error("Reload before saving"), { status: 409 }));
    const result = await supertest(app()).post(`/api/render-workspaces/${document.id}/revisions/${renderIds.image}/accept`)
      .set("x-test-user", "yes").send({ expectedVersion: 0 });
    expect(result.status).toBe(409); expect(result.body.error).toMatch(/Reload/);
  });
  it("does not publish unaccepted concept candidates", async () => {
    const revision = { id: renderIds.image, status: "candidate", manifest: { version: 1, mode: "concept", imageFileId: renderIds.image, styleId: "modern", styleName: "Modern" } };
    mocks.get.mockResolvedValue({ ...document, mode: "concept" });
    mocks.revisions.mockResolvedValue([revision]);
    mocks.file.mockResolvedValue(file(renderIds.image, { format: "image", kind: "image" }));
    const result = await supertest(app()).post(`/api/render-workspaces/${document.id}/exports`).set("x-test-user", "yes")
      .send({ revisionId: revision.id, fileId: renderIds.image });
    expect(result.status).toBe(400); expect(mocks.createMoodboard).not.toHaveBeenCalled();
  });
  it("binds concept publication to the current accepted revision and its saved image", async () => {
    const revisionId = "55555555-5555-4555-8555-555555555555";
    const revision = { id: revisionId, documentId: document.id, status: "accepted", label: "Accepted concept", manifest: { version: 1, mode: "concept", imageFileId: renderIds.image, styleId: "modern", styleName: "Modern" } };
    mocks.get.mockResolvedValue({ ...document, mode: "concept", headId: revisionId });
    mocks.revisions.mockResolvedValue([revision]);
    const image = file(renderIds.image, { format: "image", kind: "image", url: "/saved-image", resources: { image: "/saved-image" }, byteSize: 100 });
    image.resources = { image: { path: "/private/image", mime: "image/png", sha256: "b".repeat(64) } };
    mocks.file.mockResolvedValue(image); mocks.files.mockResolvedValue([image]);
    const endpoint = `/api/render-workspaces/${document.id}/exports`;
    const accepted = await supertest(app()).post(endpoint).set("x-test-user", "yes").send({ revisionId, fileId: renderIds.image });
    expect(accepted.status).toBe(201);
    expect(mocks.createMoodboard).toHaveBeenCalledOnce();
    mocks.createMoodboard.mockClear();
    mocks.get.mockResolvedValue({ ...document, mode: "concept", headId: renderIds.source });
    const stale = await supertest(app()).post(endpoint).set("x-test-user", "yes").send({ revisionId, fileId: renderIds.image });
    expect(stale.status).toBe(409); expect(mocks.createMoodboard).not.toHaveBeenCalled();
    mocks.get.mockResolvedValue({ ...document, mode: "concept", headId: revisionId });
    mocks.file.mockResolvedValue({ ...image, id: renderIds.source });
    const substituted = await supertest(app()).post(endpoint).set("x-test-user", "yes").send({ revisionId, fileId: renderIds.source });
    expect(substituted.status).toBe(409); expect(mocks.createMoodboard).not.toHaveBeenCalled();
  });
  it("never certifies an unrelated client-uploaded image as verified scene geometry", async () => {
    const revision = { id: renderIds.source, documentId: document.id, status: "accepted", label: "Measured room", manifest: measuredScene() };
    mocks.revisions.mockResolvedValue([revision]);
    const image = file(renderIds.image, { kind: "output", format: "image", triangles: 0, texturePixels: 2048 * 2048,
      imageAspect: 1, byteSize: 100, url: "/unrelated-upload", resources: { image: "/unrelated-upload" } });
    image.resources = { image: { path: "/private/unrelated", mime: "image/png", sha256: "b".repeat(64) } };
    mocks.file.mockResolvedValue(image);
    const result = await supertest(app()).post(`/api/render-workspaces/${document.id}/exports`).set("x-test-user", "yes")
      .send({ revisionId: revision.id, fileId: image.id });
    expect(result.status).toBe(201);
    expect(result.body.provenance.verification.imageToSceneFidelity).toBe("not-server-verified");
    expect(result.body.provenance.verification.dimensionalCertification).toBe(false);
    expect(result.body.provenance.accuracy).toContain("not server-verified");
    expect(result.body.provenance.accuracy).not.toContain("Verified source-scene geometry");
    expect(result.body.provenance.manifest).toEqual(revision.manifest);
    expect(result.body.provenance.contentIdentity.inputs[0].resources.root).toBe("a".repeat(64));
    expect(result.body.provenance.contentIdentity.output.resources.image).toBe("b".repeat(64));
    expect(mocks.apply).not.toHaveBeenCalled();
  });
  it("refuses publication rather than silently omitting missing input hashes", async () => {
    const revision = { id: renderIds.source, documentId: document.id, status: "accepted", label: "Measured room", manifest: measuredScene() };
    mocks.revisions.mockResolvedValue([revision]);
    mocks.files.mockResolvedValue([file(renderIds.source, {})]);
    const source = await mocks.files();
    source[0].resources = {};
    mocks.files.mockResolvedValue(source);
    mocks.file.mockResolvedValue(file(renderIds.image, { kind: "output", format: "image", texturePixels: 2048 * 2048, imageAspect: 1 }));
    const result = await supertest(app()).post(`/api/render-workspaces/${document.id}/exports`).set("x-test-user", "yes")
      .send({ revisionId: revision.id, fileId: renderIds.image });
    expect(result.status).toBe(503);
    expect(result.body.error).toContain("Nothing was published");
    expect(mocks.createMoodboard).not.toHaveBeenCalled();
  });
});
