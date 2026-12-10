import express from "express";
import multer from "multer";
import supertest from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storage } from "../server/storage";
import { enforceExternalAgencyAccess } from "../server/externalAgencyAccess";
import { requireAdminOnly, requireProjectManagerOrAdmin } from "../server/localAuth";
import { checkProjectFeature, getEffectiveFeatureContext, hasFeatureOnProject } from "../server/projectFeatureAccess";
import { externalAgencyFeatures, isExternalAgencyUpload } from "../shared/externalAgency";
import { canReadFileScope } from "../server/privateObjectAccess";

beforeEach(() => {
  vi.spyOn(storage, "getUserRoleForOrg").mockImplementation(async (_user, org) =>
    org === "studio" ? {
      id: "agency-role", userId: "agency", orgId: "studio",
      role: "external_agency", isActive: true,
    } as any : undefined);
  vi.spyOn(storage, "getProjectsForUser").mockResolvedValue([{ id: "assigned", orgId: "studio" }] as any);
  vi.spyOn(storage, "getFeaturePermissionsForUser").mockResolvedValue([{
    projectId: "assigned", features: ["working_drawings", "progress_reports", "accounts", "vendors"],
  }] as any);
});
afterEach(() => vi.restoreAllMocks());

function app() {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.user = { id: "agency", orgId: "studio" };
    req.orgId = "studio";
    req.isAuthenticated = () => true;
    next();
  });
  app.use(enforceExternalAgencyAccess);
  // Exercise actual authentication + feature guards after multipart parsing.
  app.post("/api/working-drawings/upload-batch", requireProjectManagerOrAdmin,
    multer({ storage: multer.memoryStorage() }).single("file"), async (req, res) => {
      if (!await checkProjectFeature(req, res, req.body.projectId, "working_drawings")) return;
      res.status(201).json({ accepted: !!req.file });
    });
  app.get("/api/users", requireAdminOnly, (_req, res) => res.json([]));
  app.use((_req, res) => res.json({ ok: true }));
  return app;
}

describe("external agency authorization", () => {
  it("grants only selected supported document sections on assigned projects", async () => {
    const context = await getEffectiveFeatureContext({ user: { id: "agency" }, orgId: "studio" } as any);
    expect(context.staffFeatureChecksEnabled).toBe(true);
    expect(hasFeatureOnProject(context, "assigned", "working_drawings")).toBe(true);
    expect(hasFeatureOnProject(context, "assigned", "concept_drawings")).toBe(false);
    expect(hasFeatureOnProject(context, "assigned", "accounts")).toBe(false);
    expect(hasFeatureOnProject(context, "unassigned", "working_drawings")).toBe(false);
    expect(canReadFileScope(context, { orgId: "studio", projectId: "assigned", feature: "working_drawings" })).toBe(true);
    expect(canReadFileScope(context, { orgId: "other", projectId: "assigned", feature: "working_drawings" })).toBe(false);
    expect(canReadFileScope(context, { orgId: "studio", projectId: null, feature: "working_drawings" })).toBe(false);
  });
  it("fails closed without a saved feature checklist", async () => {
    vi.mocked(storage.getFeaturePermissionsForUser).mockResolvedValue([]);
    const context = await getEffectiveFeatureContext({ user: { id: "agency" }, orgId: "studio" } as any);
    expect(hasFeatureOnProject(context, "assigned", "working_drawings")).toBe(false);
  });
  it("accepts a multipart upload into an explicitly selected, assigned project", async () => {
    await supertest(app()).post("/api/working-drawings/upload-batch")
      .field("projectId", "assigned").attach("file", Buffer.from("test"), "drawing.pdf")
      .expect(201, { accepted: true });
  });
  it("rejects an upload to an unassigned project", async () => {
    await supertest(app()).post("/api/working-drawings/upload-batch")
      .field("projectId", "unassigned").attach("file", Buffer.from("test"), "drawing.pdf")
      .expect(403);
  });
  it("rejects an upload when its section is not selected", async () => {
    vi.mocked(storage.getFeaturePermissionsForUser).mockResolvedValue([]);
    await supertest(app()).post("/api/working-drawings/upload-batch")
      .field("projectId", "assigned").attach("file", Buffer.from("test"), "drawing.pdf")
      .expect(403);
  });
  it.each([
    ["post", "/api/auth/role"],
    ["post", "/api/invitations"],
    ["get", "/api/users"],
    ["get", "/api/projects/all"],
    ["get", "/api/organisations/other"],
    ["post", "/api/user-project-assignments"],
    ["post", "/api/vendors"],
    ["get", "/api/vendors"],
    ["get", "/api/accounts"],
    ["post", "/api/ai-renders/generate"],
    ["delete", "/api/moodboards/file"],
    ["put", "/api/meeting-minutes/file"],
    ["patch", "/api/working-drawings/drawing/revisions/revision/state"],
  ])("denies %s %s", async (method, path) => {
    await (supertest(app()) as any)[method](path).send({ role: "admin" }).expect(403);
  });
  it("allows already-logged-in external agency users to open public invitation token links", async () => {
    await supertest(app()).get("/api/invitations/token/some-token").expect(200);
    await supertest(app()).post("/api/invitations/token/some-token/accept").expect(200);
    await supertest(app()).get("/api/invitations").expect(403);
  });
  it("does not change the restrictions of other workspace roles", async () => {
    vi.mocked(storage.getUserRoleForOrg).mockResolvedValue({ role: "admin" } as any);
    await supertest(app()).get("/api/users").expect(200);
  });
  it("does not permit similarly named mutation URLs", () => {
    expect(isExternalAgencyUpload("POST", "/api/moodboards/file/delete")).toBe(false);
    expect(isExternalAgencyUpload("POST", "/api/progress-reports/delete")).toBe(false);
    expect(externalAgencyFeatures(["working_drawings", "accounts", "vendors"])).toEqual(["working_drawings"]);
  });
});
