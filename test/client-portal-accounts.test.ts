import { afterAll, beforeAll, describe, expect, it } from "vitest";
import bcrypt from "bcrypt";
import { randomUUID } from "crypto";
import { eq, inArray } from "drizzle-orm";
import supertest from "supertest";
import type { Express } from "express";
import type { Server } from "http";
import { db } from "../server/db";
import {
  activityLog, organisations, projectClients, projects, projectVendors,
  userProjectAssignments, userProjectFeaturePermissions, userRoles, users,
  vendorCategories, vendorInvoices, vendorPayments, vendors,
} from "../shared/schema";
import { createTestApp } from "./helpers/createTestApp";

describe("Client portal financial project isolation", () => {
  const ids = {
    orgA: randomUUID(), orgB: randomUUID(), client: randomUUID(), outsider: randomUUID(),
    staff: randomUUID(), projectA: randomUUID(), projectB: randomUUID(), projectOtherOrg: randomUUID(),
    sharedVendor: randomUUID(), soleVendor: randomUUID(), unlinkedVendor: randomUUID(),
    foreignVendor: randomUUID(), categoryA: randomUUID(), categoryB: randomUUID(),
  };
  const tag = randomUUID();
  const email = `portal-finance-${tag}@example.com`;
  const outsiderEmail = `portal-finance-outsider-${tag}@example.com`;
  const staffEmail = `portal-finance-staff-${tag}@example.com`;
  const password = "PortalFinanceTest123!";
  const orgIds = [ids.orgA, ids.orgB];
  const projectIds = [ids.projectA, ids.projectB, ids.projectOtherOrg];
  const vendorIds = [ids.sharedVendor, ids.soleVendor, ids.unlinkedVendor, ids.foreignVendor];
  const userIds = [ids.client, ids.outsider, ids.staff];
  let app: Express;
  let server: Server;

  beforeAll(async () => {
    ({ app, server } = await createTestApp());
    await db.insert(organisations).values(orgIds.map((id, i) => ({
      id, name: `Portal finance test ${i}`, slug: `portal-finance-${id}`,
      plan: "trial", planStatus: "trialing",
    })));
    const passwordHash = await bcrypt.hash(password, 10);
    await db.insert(users).values([
      { id: ids.client, email, passwordHash, orgId: ids.orgA, emailVerificationToken: null },
      { id: ids.outsider, email: outsiderEmail, passwordHash, orgId: ids.orgA, emailVerificationToken: null },
      { id: ids.staff, email: staffEmail, passwordHash, orgId: ids.orgA, emailVerificationToken: null },
    ]);
    await db.insert(userRoles).values([
      { userId: ids.client, role: "client", orgId: ids.orgA, isActive: true },
      { userId: ids.client, role: "client", orgId: ids.orgB, isActive: true },
      { userId: ids.outsider, role: "client", orgId: ids.orgA, isActive: true },
      { userId: ids.staff, role: "project_manager", orgId: ids.orgA, isActive: true },
    ]);
    await db.insert(projects).values(projectIds.map((id, i) => ({
      id, projectName: `Finance project ${i}`, clientName: "Test client",
      // Contact metadata deliberately matches an unassigned user.
      clientEmail: outsiderEmail, startDate: "2026-01-01",
      orgId: i === 2 ? ids.orgB : ids.orgA,
    })));
    await db.insert(projectClients).values([
      { projectId: ids.projectA, orgId: ids.orgA, clientEmail: email },
      { projectId: ids.projectOtherOrg, orgId: ids.orgB, clientEmail: email },
    ]);
    await db.insert(userProjectAssignments).values({
      userId: ids.staff, projectId: ids.projectA, assignedBy: ids.client, orgId: ids.orgA,
    });
    await db.insert(userProjectFeaturePermissions).values({
      userId: ids.staff, projectId: ids.projectA, orgId: ids.orgA, features: ["accounts"],
    });
    await db.insert(vendorCategories).values([
      { id: ids.categoryA, name: "Finance category A", orgId: ids.orgA },
      { id: ids.categoryB, name: "Finance category B", orgId: ids.orgB },
    ]);
    await db.insert(vendors).values(vendorIds.map((id, i) => ({
      id, name: ["Shared Vendor", "Sole Vendor", "Unlinked Vendor", "Foreign Vendor"][i],
      categoryId: i === 3 ? ids.categoryB : ids.categoryA,
      orgId: i === 3 ? ids.orgB : ids.orgA,
      contactPerson: "Test", phone: "1111111111", email: `vendor-${id}@example.com`,
    })));
    await db.insert(projectVendors).values([
      { vendorId: ids.sharedVendor, projectId: ids.projectA, orgId: ids.orgA },
      { vendorId: ids.sharedVendor, projectId: ids.projectB, orgId: ids.orgA },
      { vendorId: ids.soleVendor, projectId: ids.projectA, orgId: ids.orgA },
    ]);
    await db.insert(vendorPayments).values([
      { vendorId: ids.sharedVendor, projectId: ids.projectA, amount: "100.00", paymentReference: "PROJECT-A" },
      { vendorId: ids.sharedVendor, projectId: ids.projectA, amount: "100.00", paymentReference: "PROJECT-A-SECOND" },
      { vendorId: ids.sharedVendor, projectId: ids.projectB, amount: "21800000.00", paymentReference: "PROJECT-B" },
      { vendorId: ids.sharedVendor, projectId: null, amount: "999.00", paymentReference: "AMBIGUOUS" },
      { vendorId: ids.soleVendor, projectId: null, amount: "50.00", paymentReference: "SOLE-LEGACY" },
      { vendorId: ids.unlinkedVendor, projectId: null, amount: "777.00", paymentReference: "UNLINKED" },
      { vendorId: ids.foreignVendor, projectId: ids.projectOtherOrg, amount: "9000.00", paymentReference: "FOREIGN" },
    ].map(row => ({
      ...row, orgId: row.vendorId === ids.foreignVendor ? ids.orgB : ids.orgA,
      createdBy: ids.client, paymentDate: "2026-09-10", paymentMethod: "bank_transfer",
    })));
    await db.insert(vendorInvoices).values([
      { vendorId: ids.sharedVendor, projectId: ids.projectA, amount: "200.00", invoiceNumber: "INV-A" },
      { vendorId: ids.sharedVendor, projectId: ids.projectB, amount: "21800000.00", invoiceNumber: "INV-B" },
      { vendorId: ids.sharedVendor, projectId: null, amount: "999.00", invoiceNumber: "AMBIGUOUS-INV" },
      { vendorId: ids.soleVendor, projectId: null, amount: "50.00", invoiceNumber: "SOLE-INV" },
    ].map(row => ({
      ...row, orgId: ids.orgA, createdBy: ids.client,
      invoiceDate: "2026-09-10", description: "Finance test invoice",
    })));
  }, 30000);

  afterAll(async () => {
    await db.delete(activityLog).where(inArray(activityLog.userId, userIds));
    await db.delete(vendorInvoices).where(inArray(vendorInvoices.vendorId, vendorIds));
    await db.delete(vendorPayments).where(inArray(vendorPayments.vendorId, vendorIds));
    await db.delete(projectVendors).where(inArray(projectVendors.vendorId, vendorIds));
    await db.delete(vendors).where(inArray(vendors.id, vendorIds));
    await db.delete(vendorCategories).where(inArray(vendorCategories.id, [ids.categoryA, ids.categoryB]));
    await db.delete(projectClients).where(inArray(projectClients.projectId, projectIds));
    await db.delete(userProjectFeaturePermissions).where(inArray(userProjectFeaturePermissions.userId, userIds));
    await db.delete(userProjectAssignments).where(inArray(userProjectAssignments.userId, userIds));
    await db.delete(projects).where(inArray(projects.id, projectIds));
    await db.delete(userRoles).where(inArray(userRoles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
    await db.delete(organisations).where(inArray(organisations.id, orgIds));
    server?.close();
  }, 30000);

  async function login(userEmail = email) {
    const agent = supertest.agent(app);
    const response = await agent.post("/api/auth/login").send({ email: userEmail, password });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return agent;
  }
  const paths = (projectId: string) => [
    `/api/client-portal/${projectId}/vendors-for-ledger`,
    `/api/client-portal/${projectId}/vendor-ledger/${ids.sharedVendor}`,
    `/api/client-portal/${projectId}/payments-summary`,
  ];

  it("shows only the selected project's payments, including safe sole-project legacy rows", async () => {
    const agent = await login();
    const response = await agent.get(paths(ids.projectA)[2]);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.map((row: any) => row.paymentReference).sort()).toEqual(["PROJECT-A", "PROJECT-A-SECOND", "SOLE-LEGACY"]);
    expect(response.body.reduce((sum: number, row: any) => sum + Number(row.amount), 0)).toBe(250);
  });

  it("limits invoices and running-balance inputs to the selected project", async () => {
    const agent = await login();
    const response = await agent.get(paths(ids.projectA)[1]);
    expect(response.status).toBe(200);
    expect(response.body.invoices.map((row: any) => row.invoiceNumber)).toEqual(["INV-A"]);
    expect(response.body.payments.map((row: any) => row.paymentReference).sort()).toEqual(["PROJECT-A", "PROJECT-A-SECOND"]);
    const sole = await agent.get(`/api/client-portal/${ids.projectA}/vendor-ledger/${ids.soleVendor}`);
    expect(sole.body.invoices[0].invoiceNumber).toBe("SOLE-INV");
    expect(sole.body.payments[0].paymentReference).toBe("SOLE-LEGACY");
  });

  it("exposes only vendors with attributable project transactions", async () => {
    const response = await (await login()).get(paths(ids.projectA)[0]);
    expect(response.status).toBe(200);
    expect(response.body.map((row: any) => row.name).sort()).toEqual(["Shared Vendor", "Sole Vendor"]);
  });

  it("denies unassigned projects, foreign workspaces, and contact-email-only access", async () => {
    const agent = await login();
    for (const projectId of [ids.projectB, ids.projectOtherOrg]) {
      for (const path of paths(projectId)) expect((await agent.get(path)).status).toBe(403);
    }
    const outsider = await login(outsiderEmail);
    for (const path of paths(ids.projectA)) expect((await outsider.get(path)).status).toBe(403);
    expect((await agent.get(`/api/client-portal/${ids.projectA}/vendor-ledger/${ids.foreignVendor}`)).status).toBe(403);
  });

  it("uses the active workspace after switching rather than the user's home workspace", async () => {
    const agent = await login();
    const switched = await agent.post("/api/user/switch-org").send({ orgId: ids.orgB });
    expect(switched.status, JSON.stringify(switched.body)).toBe(200);
    const response = await agent.get(paths(ids.projectOtherOrg)[2]);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.map((row: any) => row.paymentReference)).toEqual(["FOREIGN"]);
    for (const path of paths(ids.projectA)) expect((await agent.get(path)).status).toBe(403);
    const [home] = await db.select({ orgId: users.orgId }).from(users).where(eq(users.id, ids.client));
    expect(home.orgId).toBe(ids.orgA);
  });

  it("requires authentication and enforces staff project feature access", async () => {
    for (const path of paths(ids.projectA)) expect((await supertest(app).get(path)).status).toBe(401);
    const staff = await login(staffEmail);
    for (const path of paths(ids.projectA)) expect((await staff.get(path)).status).toBe(200);
    for (const path of paths(ids.projectB)) expect((await staff.get(path)).status).toBe(403);
  });

  it("keeps project separation even when the same client is authorized for both projects", async () => {
    await db.insert(projectClients).values({ projectId: ids.projectB, orgId: ids.orgA, clientEmail: email });
    const agent = await login();
    const response = await agent.get(paths(ids.projectB)[2]);
    expect(response.status).toBe(200);
    expect(response.body.map((row: any) => row.paymentReference)).toEqual(["PROJECT-B"]);
    const original = await agent.get(paths(ids.projectA)[2]);
    expect(original.body.some((row: any) => row.paymentReference === "PROJECT-B")).toBe(false);
  });

  it("shows missing legacy access settings and exposes the project after an admin explicitly saves them", async () => {
    await db.update(userRoles).set({ role: "admin" }).where(eq(userRoles.userId, ids.outsider));
    await db.insert(userProjectAssignments).values({
      userId: ids.staff, projectId: ids.projectB, orgId: null, assignedBy: ids.outsider,
    });
    try {
      const admin = await login(outsiderEmail);
      const staff = await login(staffEmail);
      const assignments = await admin.get(`/api/user-project-assignments/${ids.staff}`);
      expect(assignments.status).toBe(200);
      const legacy = assignments.body.find((row: any) => row.projectId === ids.projectB);
      expect(legacy.featuresExplicit).toBe(false);
      expect(legacy.features).toEqual([]);
      const before = await staff.get("/api/projects");
      expect(before.status).toBe(200);
      expect(before.body.some((row: any) => row.id === ids.projectB)).toBe(false);

      const save = await admin.patch(`/api/user-project-assignments/${ids.staff}/${ids.projectB}/features`)
        .send({ features: ["projects", "accounts"] });
      expect(save.status, JSON.stringify(save.body)).toBe(200);
      const after = await staff.get("/api/projects");
      expect(after.body.map((row: any) => row.id)).toEqual([ids.projectB]);
      const configured = await admin.get("/api/user-project-assignments");
      expect(configured.body.find((row: any) => row.userId === ids.staff && row.projectId === ids.projectB).featuresExplicit).toBe(true);

      // Exercise the actual Settings "Edit access" endpoint too.
      const revoke = await admin.patch(`/api/projects/${ids.projectB}/members/${ids.staff}/features`)
        .send({ features: [] });
      expect(revoke.status).toBe(200);
      const empty = await admin.get(`/api/user-project-assignments/${ids.staff}`);
      const revoked = empty.body.find((row: any) => row.projectId === ids.projectB);
      expect(revoked.featuresExplicit).toBe(true);
      expect(revoked.features).toEqual([]);
      expect((await staff.get("/api/projects")).body.some((row: any) => row.id === ids.projectB)).toBe(false);

      expect((await admin.patch(`/api/user-project-assignments/${ids.staff}/${ids.projectOtherOrg}/features`)
        .send({ features: ["projects"] })).status).toBe(404);
    } finally {
      await db.update(userRoles).set({ role: "client" }).where(eq(userRoles.userId, ids.outsider));
    }
  });
});
