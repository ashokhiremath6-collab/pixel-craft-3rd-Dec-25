/**
 * Tests for task #136:
 * - Client invitation with projectIds persisted as pending assignments
 * - GET /api/invitations includes projectIds per invitation
 * - PUT /api/invitations/:id/client-projects replaces pending selections
 * - GET /api/client-project-access returns org-scoped rows
 * - PUT /api/client-project-access/:userId replaces project_clients rows
 * - Accepting a client invitation converts pending selections to project_clients
 * - Role change from client revokes project_clients
 * - Removing a client user revokes project_clients
 * - Org isolation on all new endpoints
 */
import {
  afterAll,
  afterEach,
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
import { and, eq, inArray } from "drizzle-orm";
import supertest, { type SuperAgentTest } from "supertest";
import { db } from "../server/db";
import {
  invitations,
  organisations,
  pendingProjectInviteAssignments,
  projectClients,
  projects,
  userRoles,
  users,
} from "../shared/schema";
import { createTestApp } from "./helpers/createTestApp";

// ---------------------------------------------------------------------------
// Shared test data
// ---------------------------------------------------------------------------

const password = "ClientTest123!";

// Org A — primary org for most tests
const orgAId = randomUUID();
const adminAId = randomUUID();
const clientAId = randomUUID();
const designerAId = randomUUID();
const vendorAId = randomUUID();
const projectA1Id = randomUUID();
const projectA2Id = randomUUID();

// Org B — used for isolation tests
const orgBId = randomUUID();
const adminBId = randomUUID();
const projectB1Id = randomUUID();

const emailPrefix = `client-access-${Date.now()}`;
const adminAEmail = `${emailPrefix}-admin-a@example.com`;
const clientAEmail = `${emailPrefix}-client-a@example.com`;
const designerAEmail = `${emailPrefix}-designer-a@example.com`;
const vendorAEmail = `${emailPrefix}-vendor-a@example.com`;
const adminBEmail = `${emailPrefix}-admin-b@example.com`;

let app: Express;
let server: Server;

// ---------------------------------------------------------------------------
// Test setup / teardown
// ---------------------------------------------------------------------------

beforeAll(async () => {
  const testApp = await createTestApp();
  app = testApp.app;
  server = testApp.server;

  const passwordHash = await bcrypt.hash(password, 10);

  await db.insert(organisations).values([
    {
      id: orgAId,
      name: "Client Test Org A",
      slug: `client-test-a-${orgAId}`,
      plan: "trial",
      planStatus: "trialing",
    },
    {
      id: orgBId,
      name: "Client Test Org B",
      slug: `client-test-b-${orgBId}`,
      plan: "trial",
      planStatus: "trialing",
    },
  ]);

  await db.insert(users).values([
    {
      id: adminAId,
      email: adminAEmail,
      firstName: "Admin",
      lastName: "A",
      passwordHash,
      emailVerificationToken: null,
      orgId: orgAId,
      isSuperAdmin: true,
    },
    {
      id: clientAId,
      email: clientAEmail,
      firstName: "Client",
      lastName: "A",
      passwordHash,
      emailVerificationToken: null,
      orgId: orgAId,
    },
    {
      id: designerAId,
      email: designerAEmail,
      firstName: "Designer",
      lastName: "A",
      passwordHash,
      emailVerificationToken: null,
      orgId: orgAId,
    },
    {
      id: vendorAId,
      email: vendorAEmail,
      firstName: "Vendor",
      lastName: "A",
      passwordHash,
      emailVerificationToken: null,
      orgId: orgAId,
    },
    {
      id: adminBId,
      email: adminBEmail,
      firstName: "Admin",
      lastName: "B",
      passwordHash,
      emailVerificationToken: null,
      orgId: orgBId,
      isSuperAdmin: true,
    },
  ]);

  await db.insert(userRoles).values([
    {
      userId: adminAId,
      role: "admin",
      isActive: true,
      orgId: orgAId,
    },
    {
      userId: clientAId,
      role: "client",
      isActive: true,
      orgId: orgAId,
    },
    {
      userId: designerAId,
      role: "designer",
      isActive: true,
      orgId: orgAId,
    },
    {
      userId: vendorAId,
      role: "vendor",
      isActive: true,
      orgId: orgAId,
    },
    {
      userId: adminBId,
      role: "admin",
      isActive: true,
      orgId: orgBId,
    },
  ]);

  await db.insert(projects).values([
    {
      id: projectA1Id,
      projectName: "Client Test Project A1",
      clientName: "Client A",
      clientEmail: clientAEmail,
      startDate: "2026-01-01",
      orgId: orgAId,
    },
    {
      id: projectA2Id,
      projectName: "Client Test Project A2",
      clientName: "Client A",
      clientEmail: clientAEmail,
      startDate: "2026-01-01",
      orgId: orgAId,
    },
    {
      id: projectB1Id,
      projectName: "Client Test Project B1",
      clientName: "Client B",
      clientEmail: "client-b@example.com",
      startDate: "2026-01-01",
      orgId: orgBId,
    },
  ]);
}, 30_000);

afterAll(async () => {
  await db.delete(pendingProjectInviteAssignments).where(
    inArray(pendingProjectInviteAssignments.orgId, [orgAId, orgBId])
  );
  await db.delete(projectClients).where(
    inArray(projectClients.orgId, [orgAId, orgBId])
  );
  await db.delete(invitations).where(
    inArray(invitations.orgId, [orgAId, orgBId])
  );
  await db.delete(projects).where(
    inArray(projects.id, [projectA1Id, projectA2Id, projectB1Id])
  );
  await db.delete(userRoles).where(
    inArray(userRoles.userId, [adminAId, clientAId, designerAId, vendorAId, adminBId])
  );
  await db.delete(users).where(
    inArray(users.id, [adminAId, clientAId, designerAId, vendorAId, adminBId])
  );
  await db.delete(organisations).where(
    inArray(organisations.id, [orgAId, orgBId])
  );
  server.close();
}, 30_000);

// Helper: authenticate as admin A
async function loginAsAdminA(): Promise<SuperAgentTest> {
  const agent = supertest.agent(app);
  const res = await agent.post("/api/auth/login").send({ email: adminAEmail, password });
  expect(res.status, `Admin A login: ${JSON.stringify(res.body)}`).toBe(200);
  return agent;
}

// Helper: authenticate as admin B
async function loginAsAdminB(): Promise<SuperAgentTest> {
  const agent = supertest.agent(app);
  const res = await agent.post("/api/auth/login").send({ email: adminBEmail, password });
  expect(res.status, `Admin B login: ${JSON.stringify(res.body)}`).toBe(200);
  return agent;
}

async function loginAsDesignerA(): Promise<SuperAgentTest> {
  const agent = supertest.agent(app);
  const res = await agent.post("/api/auth/login").send({ email: designerAEmail, password });
  expect(res.status, `Designer A login: ${JSON.stringify(res.body)}`).toBe(200);
  return agent;
}

async function loginAsClientA(): Promise<SuperAgentTest> {
  const agent = supertest.agent(app);
  const res = await agent.post("/api/auth/login").send({ email: clientAEmail, password });
  expect(res.status, `Client A login: ${JSON.stringify(res.body)}`).toBe(200);
  return agent;
}

async function loginAsVendorA(): Promise<SuperAgentTest> {
  const agent = supertest.agent(app);
  const res = await agent.post("/api/auth/login").send({ email: vendorAEmail, password });
  expect(res.status, `Vendor A login: ${JSON.stringify(res.body)}`).toBe(200);
  return agent;
}

// ---------------------------------------------------------------------------
// POST /api/invitations — projectIds for client role
// ---------------------------------------------------------------------------

describe("POST /api/invitations — client projectIds", () => {
  it("does not allow a designer to invite a client", async () => {
    const agent = await loginAsDesignerA();
    const res = await agent.post("/api/invitations").send({
      email: `${emailPrefix}-designer-invite@example.com`,
      role: "client",
      projectIds: [projectA1Id],
    });

    expect(res.status).toBe(403);
  });

  it("rejects a client invitation with no project access", async () => {
    const agent = await loginAsAdminA();
    const res = await agent.post("/api/invitations").send({
      email: `${emailPrefix}-no-project-client@example.com`,
      role: "client",
      projectIds: [],
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/at least one project/i);
  });

  it("accepts projectIds for client role and persists pending assignments", async () => {
    const agent = await loginAsAdminA();
    const inviteEmail = `${emailPrefix}-invite-proj@example.com`;

    const res = await agent.post("/api/invitations").send({
      email: inviteEmail,
      role: "client",
      projectIds: [projectA1Id, projectA2Id],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.projectIds).toEqual(expect.arrayContaining([projectA1Id, projectA2Id]));
    expect(res.body.projectIds).toHaveLength(2);

    // Verify pending rows were persisted
    const pending = await db.select()
      .from(pendingProjectInviteAssignments)
      .where(eq(pendingProjectInviteAssignments.invitationId, res.body.id));
    expect(pending.map(p => p.projectId)).toEqual(expect.arrayContaining([projectA1Id, projectA2Id]));
    expect(pending.every(p => Array.isArray(p.features) && p.features.length === 0)).toBe(true);

    // Cleanup
    await db.delete(invitations).where(eq(invitations.id, res.body.id));
  });

  it("rejects projectIds that belong to another org", async () => {
    const agent = await loginAsAdminA();
    const inviteEmail = `${emailPrefix}-invite-cross@example.com`;

    const res = await agent.post("/api/invitations").send({
      email: inviteEmail,
      role: "client",
      projectIds: [projectB1Id], // belongs to org B
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/does not belong/i);
  });

  it("ignores projectIds for non-client roles", async () => {
    const agent = await loginAsAdminA();
    const inviteEmail = `${emailPrefix}-invite-designer@example.com`;

    const res = await agent.post("/api/invitations").send({
      email: inviteEmail,
      role: "designer",
      projectIds: [projectA1Id],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    // projectIds should be empty for non-client
    expect(res.body.projectIds).toEqual([]);

    // Cleanup
    await db.delete(invitations).where(eq(invitations.id, res.body.id));
  });
});

// ---------------------------------------------------------------------------
// GET /api/invitations — includes projectIds
// ---------------------------------------------------------------------------

describe("GET /api/invitations — includes projectIds", () => {
  let inviteId: string;

  beforeAll(async () => {
    const agent = await loginAsAdminA();
    const res = await agent.post("/api/invitations").send({
      email: `${emailPrefix}-get-test@example.com`,
      role: "client",
      projectIds: [projectA1Id],
    });
    expect(res.status).toBe(201);
    inviteId = res.body.id;
  });

  afterAll(async () => {
    await db.delete(invitations).where(eq(invitations.id, inviteId));
  });

  it("lists invitations with projectIds", async () => {
    const agent = await loginAsAdminA();
    const res = await agent.get("/api/invitations");
    expect(res.status).toBe(200);
    const found = res.body.find((i: any) => i.id === inviteId);
    expect(found).toBeDefined();
    expect(found.projectIds).toContain(projectA1Id);
  });
});

// ---------------------------------------------------------------------------
// PUT /api/invitations/:id/client-projects
// ---------------------------------------------------------------------------

describe("PUT /api/invitations/:id/client-projects", () => {
  let inviteId: string;

  beforeAll(async () => {
    const agent = await loginAsAdminA();
    const res = await agent.post("/api/invitations").send({
      email: `${emailPrefix}-put-test@example.com`,
      role: "client",
      projectIds: [projectA1Id],
    });
    expect(res.status).toBe(201);
    inviteId = res.body.id;
  });

  afterAll(async () => {
    await db.delete(invitations).where(eq(invitations.id, inviteId));
  });

  it("replaces pending project selections", async () => {
    const agent = await loginAsAdminA();
    const res = await agent.put(`/api/invitations/${inviteId}/client-projects`).send({
      projectIds: [projectA2Id],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.projectIds).toEqual([projectA2Id]);

    // Verify in DB
    const pending = await db.select()
      .from(pendingProjectInviteAssignments)
      .where(eq(pendingProjectInviteAssignments.invitationId, inviteId));
    expect(pending).toHaveLength(1);
    expect(pending[0].projectId).toBe(projectA2Id);
  });

  it("does not allow a pending client invitation to be left without a project", async () => {
    const agent = await loginAsAdminA();
    const res = await agent.put(`/api/invitations/${inviteId}/client-projects`).send({
      projectIds: [],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/at least one project/i);
  });

  it("rejects projects from another org", async () => {
    const agent = await loginAsAdminA();
    const res = await agent.put(`/api/invitations/${inviteId}/client-projects`).send({
      projectIds: [projectB1Id],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/does not belong/i);
  });

  it("returns 404 when invitation does not belong to admin's org", async () => {
    const agentB = await loginAsAdminB();
    const res = await agentB.put(`/api/invitations/${inviteId}/client-projects`).send({
      projectIds: [projectB1Id],
    });
    expect(res.status).toBe(404);
  });

  it("does not allow a designer to change pending client projects", async () => {
    const agent = await loginAsDesignerA();
    const res = await agent.put(`/api/invitations/${inviteId}/client-projects`).send({
      projectIds: [projectA2Id],
    });

    expect(res.status).toBe(403);
  });

  it("does not expose pending client invitations to designers", async () => {
    const agent = await loginAsDesignerA();
    const res = await agent.get("/api/invitations");

    expect(res.status).toBe(200);
    expect(res.body.some((invite: any) => invite.id === inviteId)).toBe(false);
  });

  it("does not allow a designer to revoke or resend a client invitation", async () => {
    const agent = await loginAsDesignerA();

    const revokeRes = await agent.delete(`/api/invitations/${inviteId}`);
    expect(revokeRes.status).toBe(403);

    const resendRes = await agent.post(`/api/invitations/${inviteId}/resend`);
    expect(resendRes.status).toBe(403);

    const [invite] = await db.select().from(invitations).where(eq(invitations.id, inviteId));
    expect(invite).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// GET /api/client-project-access
// ---------------------------------------------------------------------------

describe("GET /api/client-project-access", () => {
  beforeAll(async () => {
    // Seed a project_clients row for org A
    await db.insert(projectClients).values({
      projectId: projectA1Id,
      clientEmail: clientAEmail,
      orgId: orgAId,
    }).onConflictDoNothing();
  });

  afterAll(async () => {
    await db.delete(projectClients).where(
      and(eq(projectClients.orgId, orgAId), eq(projectClients.clientEmail, clientAEmail))
    );
  });

  it("returns clients for the active org only", async () => {
    const agent = await loginAsAdminA();
    const res = await agent.get("/api/client-project-access");
    expect(res.status).toBe(200);
    expect(res.body.clients).toBeDefined();
    const clientRows = res.body.clients as any[];
    // Should contain the seeded row
    expect(clientRows.some((c: any) => c.orgId === orgAId && c.projectId === projectA1Id)).toBe(true);
    // Should NOT contain rows from org B
    expect(clientRows.some((c: any) => c.orgId === orgBId)).toBe(false);
  });

  it("is not accessible without authentication", async () => {
    const res = await supertest(app).get("/api/client-project-access");
    expect([401, 403]).toContain(res.status);
  });

  it("is not accessible to designers", async () => {
    const agent = await loginAsDesignerA();
    const res = await agent.get("/api/client-project-access");
    expect(res.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// PUT /api/client-project-access/:userId
// ---------------------------------------------------------------------------

describe("PUT /api/client-project-access/:userId", () => {
  afterEach(async () => {
    await db.delete(projectClients).where(
      and(eq(projectClients.orgId, orgAId), eq(projectClients.clientEmail, clientAEmail))
    );
  });

  it("replaces project_clients rows for an accepted client", async () => {
    const agent = await loginAsAdminA();
    const res = await agent.put(`/api/client-project-access/${clientAId}`).send({
      projectIds: [projectA1Id, projectA2Id],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.projectIds).toEqual(expect.arrayContaining([projectA1Id, projectA2Id]));

    // Verify in DB
    const rows = await db.select().from(projectClients).where(
      and(eq(projectClients.clientEmail, clientAEmail), eq(projectClients.orgId, orgAId))
    );
    expect(rows).toHaveLength(2);
  });

  it("can clear all access by passing empty projectIds", async () => {
    // First seed some rows
    await db.insert(projectClients).values({
      projectId: projectA1Id,
      clientEmail: clientAEmail,
      orgId: orgAId,
    }).onConflictDoNothing();

    const agent = await loginAsAdminA();
    const res = await agent.put(`/api/client-project-access/${clientAId}`).send({
      projectIds: [],
    });
    expect(res.status).toBe(200);
    expect(res.body.projectIds).toEqual([]);

    const rows = await db.select().from(projectClients).where(
      and(eq(projectClients.clientEmail, clientAEmail), eq(projectClients.orgId, orgAId))
    );
    expect(rows).toHaveLength(0);

    // The legacy projects.clientEmail metadata must not restore revoked portal access.
    const clientAgent = await loginAsClientA();
    const portalRes = await clientAgent.get("/api/client-portal/projects");
    expect(portalRes.status).toBe(200);
    expect(portalRes.body).toEqual([]);

    // An unrelated project save must not recreate access from projects.clientEmail.
    const updateRes = await agent.patch(`/api/projects/${projectA1Id}`).send({
      clientName: "Updated client contact",
    });
    expect(updateRes.status, JSON.stringify(updateRes.body)).toBe(200);

    const portalAfterSave = await clientAgent.get("/api/client-portal/projects");
    expect(portalAfterSave.status).toBe(200);
    expect(portalAfterSave.body).toEqual([]);

    const paymentsAfterSave = await clientAgent.get(`/api/client-portal/${projectA1Id}/payment-requests`);
    expect(paymentsAfterSave.status).toBe(403);
  });

  it("rejects projects from another org", async () => {
    const agent = await loginAsAdminA();
    const res = await agent.put(`/api/client-project-access/${clientAId}`).send({
      projectIds: [projectB1Id],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/does not belong/i);
  });

  it("returns 400 when user does not have client role", async () => {
    // Admin A is not a client
    const agent = await loginAsAdminA();
    const res = await agent.put(`/api/client-project-access/${adminAId}`).send({
      projectIds: [projectA1Id],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/client role/i);
  });

  it("admin B cannot update client access in org A", async () => {
    const agentB = await loginAsAdminB();
    const res = await agentB.put(`/api/client-project-access/${clientAId}`).send({
      projectIds: [projectB1Id],
    });
    // clientAId is not in org B
    expect([400, 403, 404]).toContain(res.status);
  });

  it("does not allow a designer to update an accepted client's access", async () => {
    const agent = await loginAsDesignerA();
    const res = await agent.put(`/api/client-project-access/${clientAId}`).send({
      projectIds: [projectA1Id],
    });

    expect(res.status).toBe(403);
  });
});

describe("Client portal project authorization", () => {
  afterEach(async () => {
    await db.delete(projectClients).where(
      and(eq(projectClients.orgId, orgAId), eq(projectClients.projectId, projectA1Id))
    );
  });

  it("matches project-client email addresses case-insensitively", async () => {
    await db.insert(projectClients).values({
      projectId: projectA1Id,
      clientEmail: clientAEmail.toUpperCase(),
      orgId: orgAId,
    });

    const agent = await loginAsClientA();
    const res = await agent.get("/api/client-portal/projects");

    expect(res.status).toBe(200);
    expect(res.body.map((project: any) => project.id)).toEqual([projectA1Id]);

    const paymentsRes = await agent.get(`/api/client-portal/${projectA1Id}/payment-requests`);
    expect(paymentsRes.status, JSON.stringify(paymentsRes.body)).toBe(200);
    expect(paymentsRes.body).toEqual([]);
  });

  it("unlocks the normal client portal for an existing project with no in-app proposal", async () => {
    await db.insert(projectClients).values({
      projectId: projectA1Id,
      clientEmail: clientAEmail,
      orgId: orgAId,
    });

    const agent = await loginAsClientA();
    const res = await agent.get(`/api/client-portal/${projectA1Id}/brief-and-proposal`);

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.proposal).toBeNull();
    expect(res.body.isUnlocked).toBe(true);
  });

  it("does not treat a mapped Vendor account as a Client", async () => {
    await db.insert(projectClients).values({
      projectId: projectA1Id,
      clientEmail: vendorAEmail,
      orgId: orgAId,
    });

    const agent = await loginAsVendorA();
    const projectsRes = await agent.get("/api/client-portal/projects");
    expect(projectsRes.status).toBe(200);
    expect(projectsRes.body).toEqual([]);

    const paymentsRes = await agent.get(`/api/client-portal/${projectA1Id}/payment-requests`);
    expect(paymentsRes.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Client invitation acceptance → project_clients conversion
// ---------------------------------------------------------------------------

describe("Client invitation acceptance → project_clients", () => {
  const newClientEmail = `${emailPrefix}-new-client@example.com`;
  let inviteToken: string;
  let inviteId: string;

  beforeAll(async () => {
    const agent = await loginAsAdminA();
    const res = await agent.post("/api/invitations").send({
      email: newClientEmail,
      role: "client",
      projectIds: [projectA1Id],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    inviteToken = res.body.token;
    inviteId = res.body.id;
  });

  afterAll(async () => {
    // Cleanup: revoke project_clients, remove user
    const newUser = await db.select().from(users).where(eq(users.email, newClientEmail));
    if (newUser[0]) {
      await db.delete(projectClients).where(eq(projectClients.clientEmail, newClientEmail));
      await db.delete(userRoles).where(eq(userRoles.userId, newUser[0].id));
      await db.delete(users).where(eq(users.id, newUser[0].id));
    }
    await db.delete(invitations).where(eq(invitations.id, inviteId));
  });

  it("converts pending selections to project_clients on acceptance", async () => {
    const res = await supertest(app)
      .post(`/api/invitations/token/${inviteToken}/accept`)
      .send({
        firstName: "New",
        lastName: "Client",
        password: "NewClientPass123!",
      });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.success).toBe(true);

    // Verify project_clients row was created
    const rows = await db.select().from(projectClients).where(
      and(
        eq(projectClients.clientEmail, newClientEmail),
        eq(projectClients.orgId, orgAId),
        eq(projectClients.projectId, projectA1Id),
      )
    );
    expect(rows).toHaveLength(1);

    // Verify pending rows were deleted
    const pending = await db.select()
      .from(pendingProjectInviteAssignments)
      .where(eq(pendingProjectInviteAssignments.invitationId, inviteId));
    expect(pending).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Role change from client → revoke project_clients
// ---------------------------------------------------------------------------

describe("Role change from client → revoke project_clients", () => {
  const roleChangeClientId = randomUUID();
  const roleChangeClientEmail = `${emailPrefix}-rolechange@example.com`;

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash(password, 10);
    await db.insert(users).values({
      id: roleChangeClientId,
      email: roleChangeClientEmail,
      firstName: "RoleChange",
      lastName: "Client",
      passwordHash,
      emailVerificationToken: null,
      orgId: orgAId,
    });
    await db.insert(userRoles).values({
      userId: roleChangeClientId,
      role: "client",
      isActive: true,
      orgId: orgAId,
    });
    await db.insert(projectClients).values({
      projectId: projectA1Id,
      clientEmail: roleChangeClientEmail,
      orgId: orgAId,
    }).onConflictDoNothing();
  });

  afterAll(async () => {
    await db.delete(projectClients).where(eq(projectClients.clientEmail, roleChangeClientEmail));
    await db.delete(userRoles).where(eq(userRoles.userId, roleChangeClientId));
    await db.delete(users).where(eq(users.id, roleChangeClientId));
  });

  it("revokes project_clients when client role changes to designer", async () => {
    const agent = await loginAsAdminA();
    const res = await agent.post("/api/auth/role").send({
      userId: roleChangeClientId,
      role: "designer",
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    // project_clients rows should be gone
    const rows = await db.select().from(projectClients).where(
      and(
        eq(projectClients.clientEmail, roleChangeClientEmail),
        eq(projectClients.orgId, orgAId),
      )
    );
    expect(rows).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Remove client user → revoke project_clients
// ---------------------------------------------------------------------------

describe("Remove client user → revoke project_clients", () => {
  const removeClientId = randomUUID();
  const removeClientEmail = `${emailPrefix}-remove@example.com`;

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash(password, 10);
    await db.insert(users).values({
      id: removeClientId,
      email: removeClientEmail,
      firstName: "Remove",
      lastName: "Client",
      passwordHash,
      emailVerificationToken: null,
      orgId: orgAId,
    });
    await db.insert(userRoles).values({
      userId: removeClientId,
      role: "client",
      isActive: true,
      orgId: orgAId,
    });
    await db.insert(projectClients).values({
      projectId: projectA1Id,
      clientEmail: removeClientEmail,
      orgId: orgAId,
    }).onConflictDoNothing();
  });

  afterAll(async () => {
    await db.delete(projectClients).where(eq(projectClients.clientEmail, removeClientEmail));
    await db.delete(userRoles).where(eq(userRoles.userId, removeClientId));
    await db.delete(users).where(eq(users.id, removeClientId));
  });

  it("revokes project_clients when client user is removed from org", async () => {
    const agent = await loginAsAdminA();
    const res = await agent.delete(`/api/users/${removeClientId}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    // project_clients rows should be gone
    const rows = await db.select().from(projectClients).where(
      and(
        eq(projectClients.clientEmail, removeClientEmail),
        eq(projectClients.orgId, orgAId),
      )
    );
    expect(rows).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Org isolation on project-client GET/POST/DELETE
// ---------------------------------------------------------------------------

describe("Org isolation on existing project-client routes", () => {
  beforeAll(async () => {
    await db.insert(projectClients).values({
      projectId: projectA1Id,
      clientEmail: clientAEmail,
      orgId: orgAId,
    }).onConflictDoNothing();
  });

  afterAll(async () => {
    await db.delete(projectClients).where(
      and(eq(projectClients.orgId, orgAId), eq(projectClients.clientEmail, clientAEmail))
    );
  });

  it("admin B cannot GET project clients from org A's project", async () => {
    const agentB = await loginAsAdminB();
    const res = await agentB.get(`/api/projects/${projectA1Id}/clients`);
    expect([403, 404]).toContain(res.status);
  });

  it("admin B cannot POST a client to org A's project", async () => {
    const agentB = await loginAsAdminB();
    const res = await agentB.post(`/api/projects/${projectA1Id}/clients`).send({
      clientEmail: "attacker@example.com",
    });
    expect([403, 404]).toContain(res.status);
  });
});
