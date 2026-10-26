import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { drawingPdfName } from "../shared/drawingShare";

const mocks = vi.hoisted(() => ({
  rows: [] as any[], role: "project_manager", allowed: true,
  send: vi.fn(), download: vi.fn(), metadata: vi.fn(), project: vi.fn(),
}));
vi.mock("../server/db", () => ({
  db: { select: () => ({ from: () => ({ innerJoin: () => ({
    where: () => ({ limit: async () => mocks.rows }),
  }) }) }) },
}));
vi.mock("../server/storage", () => ({ storage: {
  getProject: (...args: any[]) => mocks.project(...args),
  getOrganisation: async () => ({ name: "Test Studio" }),
} }));
vi.mock("../server/localAuth", () => ({
  requireAuth: (req: any, res: any, next: any) => req.user ? next() : res.status(401).json({ error: "Sign in" }),
}));
vi.mock("../server/projectFeatureAccess", () => ({
  getEffectiveFeatureContext: async () => ({ role: mocks.role, userId: "staff-1" }),
  hasFeatureOnProject: () => mocks.allowed,
}));
vi.mock("../server/objectStorage", () => ({
  ObjectStorageService: class {
    async getObjectEntityFile() { return { getMetadata: mocks.metadata, download: mocks.download }; }
  },
}));
vi.mock("../server/email", () => ({ sendDrawingPdfEmail: (...args: any[]) => mocks.send(...args) }));

import { registerDrawingEmailRoutes } from "../server/drawingEmailRoutes";

function app(signedIn = true) {
  const instance = express();
  instance.use(express.json());
  instance.use((req: any, _res, next) => {
    if (signedIn) req.user = { firstName: "Designer", lastName: "One", email: "designer@example.com" };
    req.orgId = "workspace";
    next();
  });
  registerDrawingEmailRoutes(instance);
  return instance;
}
const path = "/api/working-drawings/drawing-1/revisions/revision-A/email";
const send = (instance = app()) => request(instance).post(path).send({ to: "recipient@example.com", message: "For review." });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = "project_manager";
  mocks.allowed = true;
  mocks.rows = [{
    drawing: { projectId: "project-1", title: "Reception Plan", drawingType: "concept" },
    revision: { revisionLetter: "A", fileName: "storage-id.pdf", fileMimeType: "application/pdf", filePath: "/private/file" },
  }];
  mocks.metadata.mockResolvedValue([{ size: 25 }]);
  mocks.download.mockResolvedValue([Buffer.from("%PDF-1.7\nreal pdf bytes")]);
  mocks.project.mockResolvedValue({ orgId: "workspace", projectName: "Project North" });
  mocks.send.mockResolvedValue(undefined);
});

describe("sending drawing PDFs", () => {
  it("sends the selected revision with a descriptive attachment name", async () => {
    expect((await send()).status).toBe(200);
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
      to: "recipient@example.com", filename: "Project North - Reception Plan - Rev A.pdf",
      content: Buffer.from("%PDF-1.7\nreal pdf bytes"), message: "For review.",
    }));
  });
  it("requires sign-in", async () => {
    expect((await send(app(false))).status).toBe(401);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("rejects client accounts even when a feature is available", async () => {
    mocks.role = "client";
    expect((await send()).status).toBe(403);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("requires the selected project's drawing-section access", async () => {
    mocks.allowed = false;
    expect((await send()).status).toBe(403);
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("rejects revisions not found in this workspace and drawing", async () => {
    mocks.rows = [];
    expect((await send()).status).toBe(404);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("rejects a project outside the active workspace", async () => {
    mocks.project.mockResolvedValue({ orgId: "other", projectName: "Private" });
    expect((await send()).status).toBe(404);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("validates recipients and message length before reading files", async () => {
    const instance = app();
    expect((await request(instance).post(path).send({ to: "a@example.com,b@example.com" })).status).toBe(400);
    expect((await request(instance).post(path).send({ to: "a@example.com", message: "a".repeat(2001) })).status).toBe(400);
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("rejects oversized files before downloading them", async () => {
    mocks.metadata.mockResolvedValue([{ size: 16 * 1024 * 1024 }]);
    expect((await send()).status).toBe(400);
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("does not forward a mislabeled non-PDF", async () => {
    mocks.download.mockResolvedValue([Buffer.from("<html>not a pdf</html>")]);
    expect((await send()).status).toBe(400);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("does not claim success if the mail provider fails", async () => {
    mocks.send.mockRejectedValueOnce(new Error("Provider unavailable"));
    expect((await send()).status).toBe(502);
  });
  it("limits repeated email attempts", async () => {
    const instance = app();
    for (let index = 0; index < 10; index++) expect((await send(instance)).status).toBe(200);
    expect((await send(instance)).status).toBe(429);
    expect(mocks.send).toHaveBeenCalledTimes(10);
  });
  it("removes path and header characters from attachment filenames", () => {
    expect(drawingPdfName("Project/West", "Plan\r\n*.pdf", "A")).toBe("Project West - Plan - Rev A.pdf");
  });
});
