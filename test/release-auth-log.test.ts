import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { requestLogPath } from "../server/requestLog";
import { setupAuth } from "../server/localAuth";

const writes = vi.hoisted(() => ({ upsertUser: vi.fn(), createUserRole: vi.fn() }));
vi.mock("../server/storage", () => ({ storage: writes }));
vi.mock("../server/email", () => ({
  sendPasswordResetEmail: vi.fn(), sendVerificationEmail: vi.fn(), sendInvitationEmail: vi.fn(),
}));
vi.mock("connect-pg-simple", async () => {
  const session = await import("express-session");
  return { default: () => session.default.MemoryStore };
});
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("SESSION_SECRET", "test-only-not-a-production-secret"); });
describe("release authentication safeguards", () => {
  it("retires the legacy unverified signup route without creating any user or role", async () => {
    const app = express();
    app.use(express.json());
    await setupAuth(app);
    const result = await request(app).post("/api/auth/register").send({
      email: "manager@example.com", password: "ExamplePass123!",
    });
    expect(result.status).toBe(410);
    expect(writes.upsertUser).not.toHaveBeenCalled();
    expect(writes.createUserRole).not.toHaveBeenCalled();
  });
  it.each([
    "/api/auth/verify-email/secret-value",
    "/api/invite/secret-value/rfq-document",
    "/api/invitations/token/secret-value",
    "/api/works-orders/sign/secret-value",
    "/api/payment-requests/public/secret-value/gpay-qr",
  ])("redacts bearer credentials from %s", path => {
    expect(requestLogPath(path)).not.toContain("secret-value");
    expect(requestLogPath(path)).toContain("[redacted]");
  });
  it("preserves ordinary API paths", () => {
    expect(requestLogPath("/api/projects")).toBe("/api/projects");
  });
  it("does not log email bearer links or API response bodies", () => {
    const email = fs.readFileSync("server/email.ts", "utf8");
    expect(email).not.toMatch(/console\.(?:log|info|warn|error)\([^\n]*(?:resetUrl|verifyUrl|inviteUrl)/);
    const server = fs.readFileSync("server/index.ts", "utf8");
    expect(server).not.toContain("capturedJsonResponse");
  });
});
