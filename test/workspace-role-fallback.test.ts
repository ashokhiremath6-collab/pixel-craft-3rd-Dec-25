import { describe, expect, it } from "vitest";
import { MemStorage } from "../server/storage";

async function createUser(storage: MemStorage, id: string, orgId: string) {
  return storage.upsertUser({
    id,
    email: `${id}@example.com`,
    orgId,
  });
}

describe("legacy home-workspace roles", () => {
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