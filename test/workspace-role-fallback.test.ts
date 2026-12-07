import { afterEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { MemStorage, DBStorage } from "../server/storage";
import { db } from "../server/db";

afterEach(() => vi.restoreAllMocks());

describe("database workspace role updates", () => {
  it("persists the effective legacy role with guarded workspace scope", async () => {
    const storage = new DBStorage();
    vi.spyOn(storage, "getUserRoleForOrg").mockResolvedValue({
      id: "legacy-role", userId: "member", role: "designer", orgId: null, isActive: true,
    } as any);
    const updated = { id: "legacy-role", userId: "member", role: "admin", orgId: "home-org" };
    const returning = vi.fn().mockResolvedValue([updated]);
    const where = vi.fn().mockReturnValue({ returning });
    const set = vi.fn().mockReturnValue({ where });
    vi.spyOn(db, "update").mockReturnValue({ set } as any);

    expect(await storage.updateUserRoleForOrg("member", "home-org", "admin")).toEqual(updated);
    expect(set).toHaveBeenCalledWith({ role: "admin", orgId: "home-org" });
    const query = new PgDialect().sqlToQuery(where.mock.calls[0][0]);
    expect(query.sql).toContain('"user_roles"."id" =');
    expect(query.sql).toContain('"user_roles"."org_id" is null');
    expect(query.sql).toContain('exists (select 1 from "users"');
    expect(query.sql).toContain('"users"."org_id" =');
    expect(query.params).toContain("legacy-role");
    expect(query.params).toContain("home-org");
  });

  it("does not write when no effective workspace membership exists", async () => {
    const storage = new DBStorage();
    vi.spyOn(storage, "getUserRoleForOrg").mockResolvedValue(undefined);
    const update = vi.spyOn(db, "update");
    expect(await storage.updateUserRoleForOrg("member", "other-org", "admin")).toBeUndefined();
    expect(update).not.toHaveBeenCalled();
  });

  it("reports a failed write when the membership changed before saving", async () => {
    const storage = new DBStorage();
    vi.spyOn(storage, "getUserRoleForOrg").mockResolvedValue({
      id: "role", userId: "member", role: "designer", orgId: "home-org", isActive: true,
    } as any);
    vi.spyOn(db, "update").mockReturnValue({
      set: () => ({ where: () => ({ returning: async () => [] }) }),
    } as any);
    expect(await storage.updateUserRoleForOrg("member", "home-org", "admin")).toBeUndefined();
  });
});

async function createUser(storage: MemStorage, id: string, orgId: string) {
  return storage.upsertUser({
    id,
    email: `${id}@example.com`,
    orgId,
  });
}

describe("legacy home-workspace roles", () => {
  it("saves a legacy home-workspace promotion and makes the workspace explicit", async () => {
    const storage = new MemStorage();
    await createUser(storage, "legacy-designer", "home-org");
    const original = await storage.createUserRole({
      userId: "legacy-designer", orgId: null, role: "designer",
      isActive: true, assignedBy: "admin",
    });
    const updated = await storage.updateUserRoleForOrg("legacy-designer", "home-org", "admin");
    expect(updated).toMatchObject({ id: original.id, role: "admin", orgId: "home-org" });
    expect((await storage.getUserRoleForOrg("legacy-designer", "home-org"))?.role).toBe("admin");
    expect(await storage.getUserRoleForOrg("legacy-designer", "other-org")).toBeUndefined();
  });

  it("cannot promote a legacy member through an unrelated workspace", async () => {
    const storage = new MemStorage();
    await createUser(storage, "legacy-designer", "home-org");
    await storage.createUserRole({
      userId: "legacy-designer", orgId: null, role: "designer",
      isActive: true, assignedBy: "admin",
    });
    expect(await storage.updateUserRoleForOrg("legacy-designer", "other-org", "admin")).toBeUndefined();
    expect((await storage.getUserRoleForOrg("legacy-designer", "home-org"))?.role).toBe("designer");
  });

  it("changes only the selected workspace when explicit and legacy roles coexist", async () => {
    const storage = new MemStorage();
    await createUser(storage, "multi-member", "home-org");
    const legacy = await storage.createUserRole({
      userId: "multi-member", orgId: null, role: "designer", isActive: true,
    });
    await storage.createUserRole({
      userId: "multi-member", orgId: "secondary-org", role: "project_manager", isActive: true,
    });
    const explicit = await storage.createUserRole({
      userId: "multi-member", orgId: "home-org", role: "designer", isActive: true,
    });
    expect(await storage.updateUserRoleForOrg("multi-member", "home-org", "admin"))
      .toMatchObject({ id: explicit.id, role: "admin" });
    expect(legacy.role).toBe("designer");
    expect((await storage.getUserRoleForOrg("multi-member", "secondary-org"))?.role).toBe("project_manager");
  });

  it("does not update an inactive membership", async () => {
    const storage = new MemStorage();
    await createUser(storage, "inactive-member", "home-org");
    await storage.createUserRole({
      userId: "inactive-member", orgId: "home-org", role: "designer", isActive: false,
    });
    expect(await storage.updateUserRoleForOrg("inactive-member", "home-org", "admin")).toBeUndefined();
  });

  it("recognizes active membership in a secondary workspace despite a different home org", async () => {
    const storage = new MemStorage();
    await createUser(storage, "designer-1", "home-org");
    await storage.createUserRole({
      userId: "designer-1", orgId: "secondary-org", role: "designer",
      isActive: true, assignedBy: "admin",
    });
    expect((await storage.getUserRoleForOrg("designer-1", "secondary-org"))?.role).toBe("designer");
    expect((await storage.getActiveWorkspaceUsers("secondary-org")).map(user => user.id)).toContain("designer-1");
    // This was the old project-assignment check, which incorrectly rejected it.
    expect(await storage.getUsersByOrg("secondary-org")).toEqual([]);
    expect(await storage.getUserRoleForOrg("designer-1", "unrelated-org")).toBeUndefined();
  });
  it("does not treat a home profile or an inactive workspace role as membership", async () => {
    const storage = new MemStorage();
    await createUser(storage, "former-member", "home-org");
    expect(await storage.getUserRoleForOrg("former-member", "home-org")).toBeUndefined();
    await storage.createUserRole({
      userId: "former-member", orgId: "secondary-org", role: "project_manager",
      isActive: false, assignedBy: "admin",
    });
    expect(await storage.getUserRoleForOrg("former-member", "secondary-org")).toBeUndefined();
    expect(await storage.getActiveWorkspaceUsers("secondary-org")).toEqual([]);
  });
  it("uses a legacy unscoped role in the user's home workspace", async () => {
    const storage = new MemStorage();
    await createUser(storage, "user-1", "home-org");
    await storage.createUserRole({
      userId: "user-1",
      orgId: null,
      role: "admin",
      isActive: true,
      assignedBy: "user-1",
    });

    const role = await storage.getUserRoleForOrg("user-1", "home-org");

    expect(role?.role).toBe("admin");
  });

  it("does not inherit a legacy role into another workspace", async () => {
    const storage = new MemStorage();
    await createUser(storage, "user-1", "home-org");
    await storage.createUserRole({
      userId: "user-1",
      orgId: null,
      role: "admin",
      isActive: true,
      assignedBy: "user-1",
    });

    const role = await storage.getUserRoleForOrg("user-1", "other-org");

    expect(role).toBeUndefined();
  });

  it("prefers an explicit workspace role over a legacy role", async () => {
    const storage = new MemStorage();
    await createUser(storage, "user-1", "home-org");
    await storage.createUserRole({
      userId: "user-1",
      orgId: null,
      role: "admin",
      isActive: true,
      assignedBy: "user-1",
    });
    await storage.createUserRole({
      userId: "user-1",
      orgId: "home-org",
      role: "designer",
      isActive: true,
      assignedBy: "user-1",
    });

    const role = await storage.getUserRoleForOrg("user-1", "home-org");

    expect(role?.role).toBe("designer");
  });

  it("lists legacy non-vendor members in their home workspace", async () => {
    const storage = new MemStorage();
    await createUser(storage, "designer-1", "home-org");
    await createUser(storage, "vendor-1", "home-org");
    await storage.createUserRole({
      userId: "designer-1",
      orgId: null,
      role: "designer",
      isActive: true,
      assignedBy: "designer-1",
    });
    await storage.createUserRole({
      userId: "vendor-1",
      orgId: null,
      role: "vendor",
      isActive: true,
      assignedBy: "vendor-1",
    });

    const members = await storage.getActiveWorkspaceUsers("home-org");

    expect(members.map(member => member.id)).toEqual(["designer-1"]);
  });
});