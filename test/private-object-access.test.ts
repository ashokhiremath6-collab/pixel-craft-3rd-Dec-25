import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { EffectiveFeatureContext } from "../server/projectFeatureAccess";
import { canReadFileScope, canReadPrivateObject } from "../server/privateObjectAccess";

const mocks = vi.hoisted(() => ({ execute: vi.fn(), context: vi.fn(), vendorRole: vi.fn() }));
vi.mock("../server/db", () => ({ db: { execute: (...args: any[]) => mocks.execute(...args) } }));
vi.mock("../server/storage", () => ({ storage: { getUserRoleForOrg: (...args: any[]) => mocks.vendorRole(...args) } }));
vi.mock("../server/projectFeatureAccess", async importOriginal => ({
  ...await importOriginal<any>(),
  getEffectiveFeatureContext: (...args: any[]) => mocks.context(...args),
}));

function context(role = "designer"): EffectiveFeatureContext {
  return {
    userId: "member", orgId: "studio", role,
    projectFeatures: role === "admin" ? null : new Map([["assigned", ["working_drawings"]]]),
    accessibleProjectIds: new Set(["assigned"]),
    staffFeatureChecksEnabled: ["designer", "project_manager"].includes(role),
  };
}
const file = { orgId: "studio", projectId: "assigned", feature: "working_drawings" as const };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue(context());
  mocks.execute.mockResolvedValue({ rows: [] });
});
describe("private file record authorization", () => {
  it.each(["admin", "designer", "project_manager", "client", "vendor"])("denies another studio even for %s", role => {
    expect(canReadFileScope(context(role), { ...file, orgId: "other" })).toBe(false);
  });
  it("permits assigned staff with the drawing feature", () => {
    expect(canReadFileScope(context(), file)).toBe(true);
    expect(canReadFileScope(context("project_manager"), file)).toBe(true);
  });
  it("does not borrow permission from another project or drawing section", () => {
    expect(canReadFileScope(context(), { ...file, projectId: "unassigned" })).toBe(false);
    expect(canReadFileScope(context(), { ...file, feature: "permission_drawings" })).toBe(false);
    expect(canReadFileScope(context(), { ...file, feature: "concept_drawings" })).toBe(false);
  });
  it("checks the feature for studio-wide staff resources while retaining SOP access", () => {
    expect(canReadFileScope(context(), { ...file, projectId: null, feature: "catalogues" })).toBe(false);
    expect(canReadFileScope(context(), { ...file, projectId: null, feature: "sops" })).toBe(true);
    expect(canReadFileScope(context("admin"), { ...file, projectId: null, feature: "catalogues" })).toBe(true);
  });
  it("checks admin project membership rather than only the admin flag", () => {
    expect(canReadFileScope(context("admin"), { ...file, projectId: "unassigned" })).toBe(false);
    expect(canReadFileScope(context("admin"), file)).toBe(true);
  });
  it("does not treat a missing workspace or legacy null org as public", () => {
    expect(canReadFileScope({ ...context(), orgId: null }, file)).toBe(false);
    expect(canReadFileScope(context(), { ...file, orgId: null })).toBe(false);
  });
  it("retains client project files but rejects general studio assets", () => {
    expect(canReadFileScope(context("client"), file)).toBe(true);
    expect(canReadFileScope(context("client"), { ...file, projectId: null })).toBe(false);
    expect(canReadFileScope(context("client"), { ...file, projectId: null, feature: "specifications" })).toBe(true);
  });
  it("limits vendor files to the active workspace's linked vendor", () => {
    const quote = { ...file, feature: "comparative_quotes" as const, vendorId: "vendor-a" };
    expect(canReadFileScope(context("vendor"), quote, "vendor-a")).toBe(true);
    expect(canReadFileScope(context("vendor"), quote, "vendor-b")).toBe(false);
    expect(canReadFileScope(context("vendor"), file, "vendor-a")).toBe(false);
  });
  it.each(["/objects/render-workspaces/file", "/objects/../private", "/objects/a?path=b", "https://example.com/file", "/objects/a\\b"])("rejects unsafe or dedicated paths: %s", async path => {
    expect(await canReadPrivateObject({} as any, path)).toBe(false);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
  it("denies unknown files instead of falling back to uploader or authenticated access", async () => {
    expect(await canReadPrivateObject({} as any, "/objects/uploads/file.pdf")).toBe(false);
  });
  it("authorizes through exact stored references using bound path/workspace parameters", async () => {
    mocks.execute.mockResolvedValue({ rows: [file] });
    expect(await canReadPrivateObject({} as any, "/objects/uploads/file.pdf")).toBe(true);
    const query = new PgDialect().sqlToQuery(mocks.execute.mock.calls[0][0]);
    expect(query.params).toContain("/objects/uploads/file.pdf");
    expect(query.params).toContain("studio");
    expect(query.sql).not.toContain("/objects/uploads/file.pdf");
    expect(query.sql).toContain("JOIN drawings parent");
    expect(query.sql).not.toContain("activity_log");
  });
  it("never authorizes a matching reference from another workspace", async () => {
    mocks.execute.mockResolvedValue({ rows: [{ ...file, orgId: "other" }] });
    expect(await canReadPrivateObject({} as any, "/objects/uploads/file.pdf")).toBe(false);
  });
  it("does not launder a foreign or inaccessible file through a second attachment reference", async () => {
    for (const foreign of [{ ...file, orgId: "other" }, { ...file, projectId: "unassigned" }]) {
      mocks.execute.mockResolvedValue({ rows: [file, foreign] });
      expect(await canReadPrivateObject({} as any, "/objects/uploads/file.pdf")).toBe(false);
    }
  });
  it.skipIf(process.env.VERIFY_FILE_SQL !== "1")("validates the complete reference query against the database without reading records or writing", async () => {
    const actual = await vi.importActual<typeof import("../server/db")>("../server/db");
    try {
      mocks.execute.mockImplementationOnce(query =>
        actual.db.execute(sql`SELECT * FROM (${query}) file_scopes LIMIT 0`));
      expect(await canReadPrivateObject({} as any, "/objects/uploads/release-query-check")).toBe(false);
    } finally {
      await actual.pool.end();
    }
  });
});
