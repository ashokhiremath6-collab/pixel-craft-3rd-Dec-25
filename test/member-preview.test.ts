import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import bcrypt from "bcrypt";
import { randomUUID } from "crypto";
import type { Express } from "express";
import type { Server } from "http";
import { eq, inArray } from "drizzle-orm";
import supertest, { type SuperAgentTest } from "supertest";
import {
  isEligibleMemberPreviewRole,
  shouldBlockMemberPreviewMutation,
} from "../server/localAuth";
import { db } from "../server/db";
import {
  organisations,
  projects,
  userProjectAssignments,
  userProjectFeaturePermissions,
  userRoles,
  users,
} from "../shared/schema";
import { createTestApp } from "./helpers/createTestApp";

describe("team member preview access", () => {
  it("only allows accepted project staff roles to be selected", () => {
    expect(isEligibleMemberPreviewRole("designer")).toBe(true);
    expect(isEligibleMemberPreviewRole("project_manager")).toBe(true);
    expect(isEligibleMemberPreviewRole("PROJECT_MANAGER")).toBe(true);
    expect(isEligibleMemberPreviewRole("admin")).toBe(false);
    expect(isEligibleMemberPreviewRole("client")).toBe(false);
    expect(isEligibleMemberPreviewRole("vendor")).toBe(false);
    expect(isEligibleMemberPreviewRole(undefined)).toBe(false);
  });

  it("allows reads and the exit action but blocks every other mutation", () => {
    const previewUserId = "member-1";

    expect(shouldBlockMemberPreviewMutation(previewUserId, "GET", "/api/projects")).toBe(false);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "HEAD", "/api/projects")).toBe(false);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "OPTIONS", "/api/projects")).toBe(false);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "POST", "/api/member-preview/exit")).toBe(false);

    expect(shouldBlockMemberPreviewMutation(previewUserId, "POST", "/api/projects")).toBe(true);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "PUT", "/api/projects/1")).toBe(true);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "PATCH", "/api/projects/1")).toBe(true);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "DELETE", "/api/projects/1")).toBe(true);
  });

  it("does not restrict normal sessions", () => {
    expect(shouldBlockMemberPreviewMutation(undefined, "POST", "/api/projects")).toBe(false);
  });
});


describe("authenticated team member preview flow", () => {
  const password = "PreviewTest123!";
  const orgId = randomUUID();
  const adminId = randomUUID();
  const memberId = randomUUID();
  const assignedProjectId = randomUUID();
  const adminOnlyProjectId = randomUUID();
  const emailPrefix = `member-preview-${Date.now()}`;
  const adminEmail = `${emailPrefix}-admin@example.com`;
  const memberEmail = `${emailPrefix}-member@example.com`;
  const explicitFeatures = ["projects", "chat"];

  let app: Express;
  let server: Server;
  let agent: SuperAgentTest;

  beforeAll(async () => {
    const testApp = await createTestApp();
    app = testApp.app;
    server = testApp.server;

    const passwordHash = await bcrypt.hash(password, 10);
    await db.insert(organisations).values({
      id: orgId,
      name: "Member Preview Test Workspace",
      slug: `member-preview-${orgId}`,
      plan: "trial",
      planStatus: "trialing",
    });
    await db.insert(users).values([
      {
        id: adminId,
        email: adminEmail,
        firstName: "Preview",
        lastName: "Admin",
        passwordHash,
        emailVerificationToken: null,
        orgId,
        isSuperAdmin: true,
      },
      {
        id: memberId,
        email: memberEmail,
        firstName: "Project",
        lastName: "Manager",
        passwordHash,
        emailVerificationToken: null,
        orgId,
      },
    ]);
    await db.insert(userRoles).values([
      {
        userId: adminId,
        role: "admin",
        isActive: true,
        orgId,
      },
      {
        userId: memberId,
        role: "project_manager",
        isActive: true,
        assignedBy: adminId,
        orgId,
      },
    ]);
    await db.insert(projects).values([
      {
        id: assignedProjectId,
        projectName: "Assigned Preview Project",
        clientName: "Assigned Client",
        clientEmail: "assigned@example.com",
        startDate: "2026-01-01",
        orgId,
      },
      {
        id: adminOnlyProjectId,
        projectName: "Admin Only Project",
        clientName: "Admin Client",
        clientEmail: "admin-only@example.com",
        startDate: "2026-01-01",
        orgId,
      },
    ]);
    await db.insert(userProjectAssignments).values({
      userId: memberId,
      projectId: assignedProjectId,
      assignedBy: adminId,
      orgId,
    });
    await db.insert(userProjectFeaturePermissions).values({
      userId: memberId,
      projectId: assignedProjectId,
      orgId,
      features: explicitFeatures,
    });
  }, 30_000);

  beforeEach(async () => {
    agent = supertest.agent(app);
    const login = await agent
      .post("/api/auth/login")
      .send({ email: adminEmail, password });
    expect(login.status, JSON.stringify(login.body)).toBe(200);

    const start = await agent
      .post("/api/member-preview/start")
      .send({ userId: memberId });
    expect(start.status, JSON.stringify(start.body)).toBe(200);
  });

  afterAll(async () => {
    await db
      .delete(userProjectFeaturePermissions)
      .where(eq(userProjectFeaturePermissions.userId, memberId));
    await db
      .delete(userProjectAssignments)
      .where(eq(userProjectAssignments.userId, memberId));
    await db.delete(projects).where(
      inArray(projects.id, [assignedProjectId, adminOnlyProjectId]),
    );
    await db.delete(userRoles).where(inArray(userRoles.userId, [adminId, memberId]));
    await db.delete(users).where(inArray(users.id, [adminId, memberId]));
    await db.delete(organisations).where(eq(organisations.id, orgId));
    server.close();
  }, 30_000);

  it("serves the selected member's identity, assigned projects, and explicit features", async () => {
    const [authUser, projectList, featureAccess] = await Promise.all([
      agent.get("/api/auth/user"),
      agent.get("/api/projects"),
      agent.get("/api/project-feature-access/me"),
    ]);

    expect(authUser.status).toBe(200);
    expect(authUser.body).toMatchObject({
      id: memberId,
      email: memberEmail,
      role: "project_manager",
      orgId,
      isSuperAdmin: false,
      _memberPreview: true,
    });

    expect(projectList.status).toBe(200);
    expect(projectList.body.map((project: { id: string }) => project.id)).toEqual([
      assignedProjectId,
    ]);

    expect(featureAccess.status).toBe(200);
    expect(featureAccess.body).toEqual({
      role: "project_manager",
      projectFeatures: {
        [assignedProjectId]: explicitFeatures,
      },
      allowedFeatures: explicitFeatures,
    });
  });

  it("blocks every mutating method while allowing the exit action", async () => {
    const blockedRequests = [
      agent.post("/api/projects").send({}),
      agent.put(`/api/projects/${assignedProjectId}`).send({}),
      agent.patch(`/api/projects/${assignedProjectId}`).send({}),
      agent.delete(`/api/projects/${assignedProjectId}`),
    ];

    const blockedResponses = await Promise.all(blockedRequests);
    for (const response of blockedResponses) {
      expect(response.status).toBe(403);
      expect(response.body).toEqual({
        error:
          "This team member preview is read-only. Exit the preview to make changes.",
      });
    }

    const exit = await agent.post("/api/member-preview/exit");
    expect(exit.status).toBe(200);
    expect(exit.body).toEqual({ success: true });

    const restoredUser = await agent.get("/api/auth/user");
    expect(restoredUser.status).toBe(200);
    expect(restoredUser.body).toMatchObject({
      id: adminId,
      role: "admin",
      _memberPreview: false,
    });
  });
});