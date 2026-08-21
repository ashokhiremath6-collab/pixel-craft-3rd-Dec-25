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