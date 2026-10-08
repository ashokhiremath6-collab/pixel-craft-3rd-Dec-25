import { afterAll, beforeAll, describe, expect, it } from "vitest";
import bcrypt from "bcrypt";
import { randomUUID } from "crypto";
import { and, eq, inArray } from "drizzle-orm";
import supertest from "supertest";
import { db } from "../server/db";
import {
  organisations, projectClients, projects, projectVendors, userRoles, users,
  userProjectAssignments, userProjectFeaturePermissions,
  vendorCategories, vendorInvoices, vendorPayments, vendors,
} from "../shared/schema";
import { createTestApp } from "./helpers/createTestApp";

const ids = {
  org: randomUUID(), otherOrg: randomUUID(), user: randomUUID(), category: randomUUID(),
  project: randomUUID(), otherProject: randomUUID(), foreignProject: randomUUID(),
  shared: randomUUID(), sole: randomUUID(), unrelated: randomUUID(),
  foreign: randomUUID(), unowned: randomUUID(), unlinked: randomUUID(),
};
const vendorIds = [ids.shared, ids.sole, ids.unrelated, ids.foreign, ids.unowned, ids.unlinked];
const email = `portal-payments-${randomUUID()}@example.com`;
const password = "PortalPayments123!";
let testApp: Awaited<ReturnType<typeof createTestApp>>;
let agent: ReturnType<typeof supertest.agent>;
let originalPayments: typeof vendorPayments.$inferSelect[];

beforeAll(async () => {
  testApp = await createTestApp();
  await db.insert(organisations).values([
    { id: ids.org, name: "Portal Payment Scope", slug: `portal-${ids.org}` },
    { id: ids.otherOrg, name: "Other Payment Scope", slug: `portal-${ids.otherOrg}` },
  ]);
  await db.insert(users).values({
    id: ids.user, email, orgId: ids.org,
    passwordHash: await bcrypt.hash(password, 10), emailVerificationToken: null,
  });
  await db.insert(userRoles).values({ userId: ids.user, orgId: ids.org, role: "client", isActive: true });
  await db.insert(projects).values([
    { id: ids.project, orgId: ids.org, projectName: "Selected", clientName: "Client", clientEmail: email, startDate: "2026-01-01" },
    // Contact email deliberately matches: it must not authorize this project.
    { id: ids.otherProject, orgId: ids.org, projectName: "Private", clientName: "Client", clientEmail: email, startDate: "2026-01-01" },
    { id: ids.foreignProject, orgId: ids.otherOrg, projectName: "Foreign", clientName: "Client", clientEmail: email, startDate: "2026-01-01" },
  ]);
  await db.insert(projectClients).values({
    projectId: ids.project, orgId: ids.org, clientEmail: email.toUpperCase(),
  });
  await db.insert(userProjectAssignments).values({ userId: ids.user, projectId: ids.project, orgId: ids.org, assignedBy: ids.user });
  await db.insert(userProjectFeaturePermissions).values({ userId: ids.user, projectId: ids.project, orgId: ids.org, features: ["accounts"] });
  await db.insert(vendorCategories).values({ id: ids.category, orgId: ids.org, name: "Test category" });
  await db.insert(vendors).values(vendorIds.map((id) => ({
    id, orgId: id === ids.foreign ? ids.otherOrg : id === ids.unowned ? null : ids.org,
    categoryId: ids.category, name: id, contactPerson: "Test", phone: "000", email,
  })));
  await db.insert(projectVendors).values([
    { vendorId: ids.shared, projectId: ids.project, orgId: ids.org },
    { vendorId: ids.shared, projectId: ids.otherProject, orgId: ids.org },
    { vendorId: ids.sole, projectId: ids.project, orgId: ids.org },
    { vendorId: ids.sole, projectId: ids.project, orgId: ids.org, quotationName: "Second quote" },
    { vendorId: ids.unrelated, projectId: ids.otherProject, orgId: ids.org },
    // Even malformed links must not grant access to another workspace's vendor.
    { vendorId: ids.foreign, projectId: ids.project, orgId: ids.org },
    { vendorId: ids.unowned, projectId: ids.project, orgId: ids.org },
  ]);
  const rows = [
    { vendorId: ids.shared, projectId: ids.project, orgId: ids.org, paymentReference: "selected", amount: "100" },
    { vendorId: ids.shared, projectId: ids.otherProject, orgId: ids.org, paymentReference: "private", amount: "900" },
    { vendorId: ids.shared, projectId: null, orgId: ids.org, paymentReference: "ambiguous", amount: "800" },
    { vendorId: ids.sole, projectId: null, orgId: ids.org, paymentReference: "sole-legacy", amount: "50" },
    { vendorId: ids.unrelated, projectId: ids.otherProject, orgId: ids.org, paymentReference: "unrelated", amount: "700" },
    { vendorId: ids.foreign, projectId: ids.project, orgId: ids.org, paymentReference: "foreign-vendor", amount: "600" },
    { vendorId: ids.unowned, projectId: ids.project, orgId: ids.org, paymentReference: "unowned-vendor", amount: "500" },
    { vendorId: ids.shared, projectId: ids.project, orgId: ids.otherOrg, paymentReference: "foreign-payment", amount: "400" },
    { vendorId: ids.shared, projectId: ids.project, orgId: null, paymentReference: "unowned-payment", amount: "300" },
    { vendorId: ids.unlinked, projectId: null, orgId: ids.org, paymentReference: "unlinked-legacy", amount: "200" },
    { vendorId: ids.unlinked, projectId: ids.project, orgId: ids.org, paymentReference: "explicit-unlinked", amount: "25" },
  ];
  await db.insert(vendorPayments).values(rows.map(row => ({
    ...row, paymentDate: "2026-01-01", paymentMethod: "bank_transfer", createdBy: ids.user,
  })));
  await db.insert(vendorInvoices).values([
    { vendorId: ids.shared, projectId: ids.project, orgId: ids.org, invoiceNumber: "selected" },
    { vendorId: ids.shared, projectId: ids.otherProject, orgId: ids.org, invoiceNumber: "private" },
    { vendorId: ids.shared, projectId: null, orgId: ids.org, invoiceNumber: "general" },
    { vendorId: ids.shared, projectId: ids.project, orgId: ids.otherOrg, invoiceNumber: "foreign" },
    { vendorId: ids.shared, projectId: ids.project, orgId: null, invoiceNumber: "unowned" },
  ].map(row => ({
    ...row, invoiceDate: "2026-01-01", description: "Test", amount: "250", createdBy: ids.user,
  })));
  originalPayments = await db.select().from(vendorPayments).where(inArray(vendorPayments.vendorId, vendorIds));
  agent = supertest.agent(testApp.app);
  const login = await agent.post("/api/auth/login").send({ email, password });
  expect(login.status, JSON.stringify(login.body)).toBe(200);
}, 30_000);

afterAll(async () => {
  // Delete only this suite's generated records, in foreign-key order.
  await db.delete(vendorInvoices).where(inArray(vendorInvoices.vendorId, vendorIds));
  await db.delete(vendorPayments).where(inArray(vendorPayments.vendorId, vendorIds));
  await db.delete(projectVendors).where(inArray(projectVendors.vendorId, vendorIds));
  await db.delete(vendors).where(inArray(vendors.id, vendorIds));
  await db.delete(vendorCategories).where(eq(vendorCategories.id, ids.category));
  await db.delete(userProjectFeaturePermissions).where(eq(userProjectFeaturePermissions.userId, ids.user));
  await db.delete(userProjectAssignments).where(eq(userProjectAssignments.userId, ids.user));
  await db.delete(projects).where(inArray(projects.id, [ids.project, ids.otherProject, ids.foreignProject]));
  await db.delete(userRoles).where(eq(userRoles.userId, ids.user));
  await db.delete(users).where(eq(users.id, ids.user));
  await db.delete(organisations).where(inArray(organisations.id, [ids.org, ids.otherOrg]));
  testApp?.server.close();
}, 30_000);

describe("Client portal selected-project payment isolation", () => {
  it("shows only explicit selected-project and safely owned legacy payments in the summary", async () => {
    const res = await agent.get(`/api/client-portal/${ids.project}/payments-summary`);
    expect(res.status).toBe(200);
    expect(res.body.map((p: any) => p.paymentReference).sort()).toEqual(["explicit-unlinked", "selected", "sole-legacy"]);
    expect(res.body.reduce((sum: number, p: any) => sum + Number(p.amount), 0)).toBe(175);
  });

  it("keeps a shared vendor's ledger and running balance limited to the selected project", async () => {
    const res = await agent.get(`/api/client-portal/${ids.project}/vendor-ledger/${ids.shared}`);
    expect(res.status).toBe(200);
    expect(res.body.payments.map((p: any) => p.paymentReference)).toEqual(["selected"]);
    expect(res.body.invoices.map((i: any) => i.invoiceNumber)).toEqual(["selected"]);
    const balance = res.body.invoices.reduce((s: number, i: any) => s + Number(i.amount), 0)
      - res.body.payments.reduce((s: number, p: any) => s + Number(p.amount), 0);
    expect(balance).toBe(150);
  });

  it("includes a legacy payment with duplicate links to the same sole project", async () => {
    const res = await agent.get(`/api/client-portal/${ids.project}/vendor-ledger/${ids.sole}`);
    expect(res.status).toBe(200);
    expect(res.body.payments.map((p: any) => p.paymentReference)).toEqual(["sole-legacy"]);
  });

  it("does not list vendors that belong only to other projects or workspaces", async () => {
    const res = await agent.get(`/api/client-portal/${ids.project}/vendors-for-ledger`);
    expect(res.status).toBe(200);
    expect(res.body.map((v: any) => v.id).sort()).toEqual([ids.shared, ids.sole, ids.unlinked].sort());
    for (const vendorId of [ids.unrelated, ids.foreign, ids.unowned]) {
      expect((await agent.get(`/api/client-portal/${ids.project}/vendor-ledger/${vendorId}`)).status).toBe(403);
    }
  });

  it("denies all three routes for an unassigned project, even with a matching contact email", async () => {
    for (const projectId of [ids.otherProject, ids.foreignProject, randomUUID()]) {
      for (const route of ["payments-summary", "vendors-for-ledger", `vendor-ledger/${ids.shared}`]) {
        expect((await agent.get(`/api/client-portal/${projectId}/${route}`)).status).toBe(403);
      }
    }
  });

  it("denies unauthenticated access", async () => {
    for (const route of ["payments-summary", "vendors-for-ledger", `vendor-ledger/${ids.shared}`]) {
      expect((await supertest(testApp.app).get(`/api/client-portal/${ids.project}/${route}`)).status).toBe(401);
    }
  });

  it("keeps the summary and ledger isolated when the client can access both shared-vendor projects", async () => {
    await db.insert(projectClients).values({ orgId: ids.org, projectId: ids.otherProject, clientEmail: email });
    try {
      const res = await agent.get(`/api/client-portal/${ids.otherProject}/payments-summary`);
      expect(res.status).toBe(200);
      expect(res.body.map((p: any) => p.paymentReference).sort()).toEqual(["private", "unrelated"]);
      const ledger = await agent.get(`/api/client-portal/${ids.otherProject}/vendor-ledger/${ids.shared}`);
      expect(ledger.status).toBe(200);
      expect(ledger.body.payments.map((p: any) => p.paymentReference)).toEqual(["private"]);
      expect(ledger.body.invoices.map((p: any) => p.invoiceNumber)).toEqual(["private"]);
    } finally {
      await db.delete(projectClients).where(eq(projectClients.projectId, ids.otherProject));
    }
  });

  it("does not use a project-client mapping from another workspace", async () => {
    await db.update(projectClients).set({ orgId: ids.otherOrg }).where(eq(projectClients.projectId, ids.project));
    try {
      for (const route of ["payments-summary", "vendors-for-ledger", `vendor-ledger/${ids.shared}`]) {
        expect((await agent.get(`/api/client-portal/${ids.project}/${route}`)).status).toBe(403);
      }
    } finally {
      await db.update(projectClients).set({ orgId: ids.org }).where(eq(projectClients.projectId, ids.project));
    }
  });

  it("denies a vendor role even if a matching project-client mapping exists", async () => {
    await db.update(userRoles).set({ role: "vendor" }).where(and(eq(userRoles.userId, ids.user), eq(userRoles.orgId, ids.org)));
    try {
      for (const route of ["payments-summary", "vendors-for-ledger", `vendor-ledger/${ids.shared}`]) {
        expect((await agent.get(`/api/client-portal/${ids.project}/${route}`)).status).toBe(403);
      }
    } finally {
      await db.update(userRoles).set({ role: "client" }).where(eq(userRoles.userId, ids.user));
    }
  });

  it("preserves staff preview access without broadening project payment attribution", async () => {
    for (const role of ["admin", "designer", "project_manager"]) {
      await db.update(userRoles).set({ role }).where(eq(userRoles.userId, ids.user));
      try {
        const summary = await agent.get(`/api/client-portal/${ids.project}/payments-summary`);
        expect(summary.status).toBe(200);
        expect(summary.body.map((p: any) => p.paymentReference).sort()).toEqual(["explicit-unlinked", "selected", "sole-legacy"]);
        const ledger = await agent.get(`/api/client-portal/${ids.project}/vendor-ledger/${ids.shared}`);
        expect(ledger.status).toBe(200);
        expect(ledger.body.payments.map((p: any) => p.paymentReference)).toEqual(["selected"]);
      } finally {
        await db.update(userRoles).set({ role: "client" }).where(eq(userRoles.userId, ids.user));
      }
    }
  });

  it("uses the session-selected workspace rather than the user's home workspace", async () => {
    await db.insert(userRoles).values({ userId: ids.user, orgId: ids.otherOrg, role: "client", isActive: true });
    await db.insert(projectClients).values({ orgId: ids.otherOrg, projectId: ids.foreignProject, clientEmail: email });
    try {
      expect((await agent.post("/api/user/switch-org").send({ orgId: ids.otherOrg })).status).toBe(200);
      for (const route of ["payments-summary", "vendors-for-ledger", `vendor-ledger/${ids.shared}`]) {
        expect((await agent.get(`/api/client-portal/${ids.project}/${route}`)).status).toBe(403);
      }
      const summary = await agent.get(`/api/client-portal/${ids.foreignProject}/payments-summary`);
      expect(summary.status).toBe(200);
      expect(summary.body).toEqual([]);
    } finally {
      await agent.post("/api/user/switch-org").send({ orgId: ids.org });
      await db.delete(projectClients).where(eq(projectClients.projectId, ids.foreignProject));
      await db.delete(userRoles).where(and(eq(userRoles.userId, ids.user), eq(userRoles.orgId, ids.otherOrg)));
    }
  });

  it("leaves genuine payments unchanged", async () => {
    const after = await db.select().from(vendorPayments).where(inArray(vendorPayments.vendorId, vendorIds));
    expect(after.sort((a, b) => a.id.localeCompare(b.id)))
      .toEqual(originalPayments.sort((a, b) => a.id.localeCompare(b.id)));
  });
});
