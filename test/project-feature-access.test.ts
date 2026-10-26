import { afterEach, describe, expect, it, vi } from "vitest";
import { storage } from "../server/storage";
import {
  buildMeResponse,
  canViewDashboardActivity,
  getEffectiveFeatureContext,
  hasFeatureOnProject,
} from "../server/projectFeatureAccess";

const reqFor = (userId: string, orgId: string) =>
  ({ user: { id: userId }, orgId } as any);

function mockStaffAccess(
  role: "designer" | "project_manager",
  savedFeatures?: string[],
) {
  vi.spyOn(storage, "getUserRoleForOrg").mockResolvedValue({
    id: "role-1",
    userId: "user-1",
    orgId: "org-1",
    role,
    assignedBy: null,
    assignedAt: new Date(),
    isActive: true,
  } as any);
  vi.spyOn(storage, "getProjectsForUser").mockResolvedValue([
    { id: "project-1" },
  ] as any);
  vi.spyOn(storage, "getFeaturePermissionsForUser").mockResolvedValue(
    savedFeatures === undefined
      ? []
      : [{
          id: "permission-1",
          userId: "user-1",
          projectId: "project-1",
          orgId: "org-1",
          features: savedFeatures,
          updatedAt: new Date(),
        }] as any,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("saved project feature access", () => {
  it("lets a project manager view concept drawings only for projects with saved access", async () => {
    mockStaffAccess("project_manager", ["concept_drawings"]);
    const context = await getEffectiveFeatureContext(reqFor("user-1", "org-1"));
    expect(hasFeatureOnProject(context, "project-1", "concept_drawings")).toBe(true);
    expect(hasFeatureOnProject(context, "another-project", "concept_drawings")).toBe(false);
    expect(hasFeatureOnProject(context, "project-1", "working_drawings")).toBe(false);
  });

  it("grants exactly the saved selections", async () => {
    mockStaffAccess("project_manager", ["projects", "chat"]);

    const payload = await buildMeResponse(reqFor("user-1", "org-1"));

    expect(payload.role).toBe("project_manager");
    expect(payload.projectFeatures).toEqual({
      "project-1": ["projects", "chat"],
    });
    expect(payload.allowedFeatures).toEqual(["projects", "chat"]);
  });

  it("grants no features when no checklist was saved", async () => {
    mockStaffAccess("designer");

    const context = await getEffectiveFeatureContext(reqFor("user-1", "org-1"));

    expect(context.accessibleProjectIds).toEqual(new Set(["project-1"]));
    expect(context.projectFeatures?.get("project-1")).toEqual([]);
  });

  it("keeps admins unrestricted", async () => {
    vi.spyOn(storage, "getUserRoleForOrg").mockResolvedValue({
      role: "admin",
      isActive: true,
    } as any);
    vi.spyOn(storage, "getProjectsForUser").mockResolvedValue([
      { id: "project-1" },
      { id: "project-2" },
    ] as any);

    const context = await getEffectiveFeatureContext(reqFor("admin-1", "org-1"));

    expect(context.projectFeatures).toBeNull();
    expect(context.accessibleProjectIds).toEqual(new Set(["project-1", "project-2"]));
    expect(canViewDashboardActivity(context, null)).toBe(true);
    expect(canViewDashboardActivity(context, "project-2")).toBe(true);
  });

  it("shows staff activity only for explicitly accessible dashboard projects", async () => {
    mockStaffAccess("designer", ["dashboard"]);

    const context = await getEffectiveFeatureContext(reqFor("user-1", "org-1"));

    expect(canViewDashboardActivity(context, "project-1")).toBe(true);
    expect(canViewDashboardActivity(context, "project-2")).toBe(false);
    expect(canViewDashboardActivity(context, null)).toBe(false);
  });
});