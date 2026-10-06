import { beforeEach, describe, it, expect, vi } from "vitest";
import express from "express";
import supertest from "supertest";
import { measuredScene, renderIds } from "./fixtures/renderFixtures";
import type { RenderDocument } from "../shared/renderWorkspace";
const mocks = vi.hoisted(() => ({
  get: vi.fn(), files: vi.fn(), getProject: vi.fn(), candidate: vi.fn(), apply: vi.fn(), discard: vi.fn(),
  project: "44444444-4444-4444-8444-444444444444",
}));
vi.mock("../server/db", () => ({ pool: { query: vi.fn(async () => ({ rows: [], rowCount: 0 })) } }));
vi.mock("../server/renderWorkspaceStore", () => ({ renderStore: {
  get: mocks.get, files: mocks.files, candidate: mocks.candidate, apply: mocks.apply, discard: mocks.discard,
  revisions: vi.fn(async () => []), file: vi.fn(async () => undefined),
} }));
vi.mock("../server/storage", () => ({ storage: { getProject: mocks.getProject } }));
vi.mock("../server/objectStorage", () => ({ ObjectStorageService: class {}, objectStorageClient: {}, parseObjectPath: vi.fn() }));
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
  return { id, document_id: document.id, descriptor: { id, kind: "model", format: "glb", triangles: 6, texturePixels: 0, ...overrides }, resources: {} };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockImplementation(async (_id: string, orgId: string) => orgId === "workspace-a" ? document : undefined);
  mocks.getProject.mockResolvedValue({ id: mocks.project, orgId: "workspace-a" });
  mocks.files.mockResolvedValue([file(renderIds.source)]);
  mocks.candidate.mockResolvedValue({ id: "new-candidate", status: "candidate" });
});
describe("render workspace boundaries", () => {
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
});
