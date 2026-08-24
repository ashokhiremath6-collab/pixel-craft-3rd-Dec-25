import { afterAll, beforeAll, describe, expect, it } from "vitest";
import bcrypt from "bcrypt";
import { randomUUID } from "crypto";
import { inArray, eq } from "drizzle-orm";
import supertest, { type SuperAgentTest } from "supertest";
import * as XLSX from "xlsx";
import type { Express } from "express";
import type { Server } from "http";
import { db } from "../server/db";
import { parseVendorPaymentSpreadsheet } from "../server/vendorPaymentImport";
import {
  backfillConfirmedPaymentRequestPayments,
  backfillVendorPaymentProjectIds,
} from "../server/vendorPaymentBackfill";
import { dateOnlyInIndia, indianFinancialYearFor, isDateInIndianFinancialYear } from "../shared/financialYear";
import { defaultProjectFeaturesForRole } from "../shared/projectFeatures";
import {
  activityLog,
  organisations,
  paymentRequests,
  projects,
  userProjectAssignments,
  userProjectFeaturePermissions,
  userRoles,
  users,
  vendorCategories,
  vendorPayments,
  vendors,
} from "../shared/schema";
import { createTestApp } from "./helpers/createTestApp";

function spreadsheetBuffer(rows: unknown[][]): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "Payments");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
}

describe("vendor payment spreadsheet parsing", () => {
  it("recognises common headings, Indian dates, methods, and invalid rows", () => {
    const parsed = parseVendorPaymentSpreadsheet(spreadsheetBuffer([
      ["Vendor statement"],
      ["Transaction Date", "Paid Amount", "UTR Number", "Mode", "Project Name", "Narration"],
      ["12/05/2026", "₹1,250.50", "UTR-1001", "NEFT", "Coonoor", "First instalment"],
      ["31-03-2026", 400, "UPI-1002", "Google Pay", "", ""],
      ["not a date", -50, "", "card", "", ""],
    ]));

    expect(parsed.fileErrors).toEqual([]);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toMatchObject({
      paymentDate: "2026-05-12",
      amount: "1250.50",
      paymentReference: "UTR-1001",
      paymentMethod: "bank_transfer",
      projectValue: "Coonoor",
      notes: "First instalment",
      errors: [],
    });
    expect(parsed.rows[1]).toMatchObject({
      paymentDate: "2026-03-31",
      paymentMethod: "upi",
    });
    expect(parsed.rows[2].errors).toEqual(expect.arrayContaining([
      "Enter a valid payment date.",
      "Enter a positive payment amount.",
      "Enter a payment reference or UTR.",
      "Use Cash, Cheque, UPI, or Bank Transfer as the payment method.",
    ]));
  });

  it("reports missing required columns before import", () => {
    const parsed = parseVendorPaymentSpreadsheet(spreadsheetBuffer([
      ["Date", "Amount", "Notes"],
      ["2026-05-12", 100, "Missing reference"],
    ]));
    expect(parsed.rows).toEqual([]);
    expect(parsed.fileErrors[0]).toMatch(/Reference \/ UTR/);
  });
});

describe("Indian financial year filtering", () => {
  const fy = indianFinancialYearFor(new Date(2026, 7, 24));

  it("uses 1 April through 31 March inclusively", () => {
    expect(fy).toEqual({
      startDate: "2026-04-01",
      endDate: "2027-03-31",
      label: "FY 2026-27",
    });
    expect(isDateInIndianFinancialYear("2026-03-31", fy)).toBe(false);
    expect(isDateInIndianFinancialYear("2026-04-01", fy)).toBe(true);
    expect(isDateInIndianFinancialYear("2027-03-31", fy)).toBe(true);
    expect(isDateInIndianFinancialYear("2027-04-01", fy)).toBe(false);
  });

  it("changes financial years at midnight in Asia/Kolkata", () => {
    expect(indianFinancialYearFor(new Date("2026-03-31T18:29:59.000Z")).label).toBe("FY 2025-26");
    expect(indianFinancialYearFor(new Date("2026-03-31T18:30:00.000Z")).label).toBe("FY 2026-27");
    expect(dateOnlyInIndia(new Date("2026-03-31T18:29:59.000Z"))).toBe("2026-03-31");
    expect(dateOnlyInIndia(new Date("2026-03-31T18:30:00.000Z"))).toBe("2026-04-01");
  });
});

describe("Project Manager payment request defaults", () => {
  it("includes Accounts without granting all project features", () => {
    const defaults = defaultProjectFeaturesForRole("project_manager");
    expect(defaults).toContain("accounts");
    expect(defaults).not.toContain("ai_renders");
  });
});

describe("vendor payment import API", () => {
  const password = "PaymentImport123!";
  const orgAId = randomUUID();
  const orgBId = randomUUID();
  const adminId = randomUUID();
  const projectManagerId = randomUUID();
  const projectId = randomUUID();
  const inaccessibleProjectId = randomUUID();
  const inaccessibleRequestId = randomUUID();
  const categoryAId = randomUUID();
  const categoryBId = randomUUID();
  const vendorAId = randomUUID();
  const vendorBId = randomUUID();
  const vendorCId = randomUUID();
  const emailPrefix = `payment-import-${Date.now()}`;
  const adminEmail = `${emailPrefix}-admin@example.com`;
  const projectManagerEmail = `${emailPrefix}-pm@example.com`;
  const projectName = `Import Project ${projectId.slice(0, 6)}`;
  let app: Express;
  let server: Server;

  beforeAll(async () => {
    const testApp = await createTestApp();
    app = testApp.app;
    server = testApp.server;
    const passwordHash = await bcrypt.hash(password, 10);

    await db.insert(organisations).values([
      { id: orgAId, name: "Payment Import Org A", slug: `payment-import-a-${orgAId}`, plan: "trial", planStatus: "trialing" },
      { id: orgBId, name: "Payment Import Org B", slug: `payment-import-b-${orgBId}`, plan: "trial", planStatus: "trialing" },
    ]);
    await db.insert(users).values([
      {
        id: adminId,
        email: adminEmail,
        firstName: "Import",
        lastName: "Admin",
        passwordHash,
        emailVerificationToken: null,
        orgId: orgAId,
      },
      {
        id: projectManagerId,
        email: projectManagerEmail,
        firstName: "Import",
        lastName: "Manager",
        passwordHash,
        emailVerificationToken: null,
        orgId: orgAId,
      },
    ]);
    await db.insert(userRoles).values([
      { userId: adminId, role: "admin", isActive: true, orgId: orgAId },
      { userId: projectManagerId, role: "project_manager", isActive: true, orgId: orgAId },
    ]);
    await db.insert(projects).values({
      id: projectId,
      projectName,
      clientName: "Import Client",
      clientEmail: "import-client@example.com",
      startDate: "2026-01-01",
      orgId: orgAId,
    });
    await db.insert(projects).values({
      id: inaccessibleProjectId,
      projectName: "Import Project Without PM Access",
      clientName: "Private Client",
      clientEmail: "private-client@example.com",
      startDate: "2026-01-01",
      orgId: orgAId,
    });
    await db.insert(userProjectAssignments).values({
      userId: projectManagerId,
      projectId,
      assignedBy: adminId,
      orgId: orgAId,
    });
    await db.insert(userProjectFeaturePermissions).values({
      userId: projectManagerId,
      projectId,
      orgId: orgAId,
      features: ["accounts"],
    });
    await db.insert(vendorCategories).values([
      { id: categoryAId, name: "Import Category A", orgId: orgAId },
      { id: categoryBId, name: "Import Category B", orgId: orgBId },
    ]);
    await db.insert(vendors).values([
      {
        id: vendorAId,
        name: "Import Vendor A",
        categoryId: categoryAId,
        contactPerson: "Vendor A",
        phone: "1111111111",
        email: `${emailPrefix}-vendor-a@example.com`,
        orgId: orgAId,
      },
      {
        id: vendorBId,
        name: "Import Vendor B",
        categoryId: categoryBId,
        contactPerson: "Vendor B",
        phone: "2222222222",
        email: `${emailPrefix}-vendor-b@example.com`,
        orgId: orgBId,
      },
      {
        id: vendorCId,
        name: "Import Vendor C",
        categoryId: categoryAId,
        contactPerson: "Vendor C",
        phone: "3333333333",
        email: `${emailPrefix}-vendor-c@example.com`,
        orgId: orgAId,
      },
    ]);
    await db.insert(paymentRequests).values({
      id: inaccessibleRequestId,
      orgId: orgAId,
      vendorId: vendorAId,
      projectId: inaccessibleProjectId,
      amount: "300.00",
      description: "Request outside the Project Manager's project access",
      status: "confirmed",
      requestedBy: adminId,
    });
  }, 30_000);

  afterAll(async () => {
    await db.delete(activityLog).where(inArray(activityLog.userId, [adminId, projectManagerId]));
    await db.delete(paymentRequests).where(inArray(paymentRequests.projectId, [projectId, inaccessibleProjectId]));
    await db.delete(vendorPayments).where(inArray(vendorPayments.vendorId, [vendorAId, vendorBId, vendorCId]));
    await db.delete(userProjectFeaturePermissions).where(eq(userProjectFeaturePermissions.userId, projectManagerId));
    await db.delete(userProjectAssignments).where(eq(userProjectAssignments.userId, projectManagerId));
    await db.delete(vendors).where(inArray(vendors.id, [vendorAId, vendorBId, vendorCId]));
    await db.delete(vendorCategories).where(inArray(vendorCategories.id, [categoryAId, categoryBId]));
    await db.delete(projects).where(inArray(projects.id, [projectId, inaccessibleProjectId]));
    await db.delete(userRoles).where(inArray(userRoles.userId, [adminId, projectManagerId]));
    await db.delete(users).where(inArray(users.id, [adminId, projectManagerId]));
    await db.delete(organisations).where(inArray(organisations.id, [orgAId, orgBId]));
    server.close();
  }, 30_000);

  async function login(email: string): Promise<SuperAgentTest> {
    const agent = supertest.agent(app);
    const response = await agent.post("/api/auth/login").send({ email, password });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return agent;
  }

  const importFile = () => spreadsheetBuffer([
    ["Payment Date", "Amount", "Reference", "Payment Method", "Project", "Notes"],
    ["2026-05-12", 1250, "IMPORT-UTR-1", "NEFT", projectName, "First instalment"],
    ["2026-05-13", 500, "IMPORT-UTR-1", "UPI", projectName, "Repeated reference"],
    ["not a date", "zero", "IMPORT-UTR-2", "Cash", projectName, "Invalid row"],
  ]);

  it("previews valid, duplicate, and invalid rows without writing", async () => {
    const agent = await login(adminEmail);
    const response = await agent.post(`/api/vendors/${vendorAId}/payments/import`)
      .field("mode", "preview")
      .attach("file", importFile(), "vendor-payments.xlsx");

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body).toMatchObject({
      totalRows: 3,
      validCount: 1,
      duplicateCount: 1,
      invalidCount: 1,
    });
    expect(response.body.rows[0]).toMatchObject({ projectName, status: "valid" });
    expect(response.body.rows[1]).toMatchObject({ status: "duplicate" });
    expect(await db.select().from(vendorPayments).where(eq(vendorPayments.vendorId, vendorAId))).toHaveLength(0);
  });

  it("imports only eligible rows and skips them on a repeated import", async () => {
    const agent = await login(adminEmail);
    const first = await agent.post(`/api/vendors/${vendorAId}/payments/import`)
      .field("mode", "confirm")
      .attach("file", importFile(), "vendor-payments.xlsx");

    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.importedCount).toBe(1);
    const imported = await db.select().from(vendorPayments).where(eq(vendorPayments.vendorId, vendorAId));
    expect(imported).toHaveLength(1);
    expect(imported[0]).toMatchObject({
      orgId: orgAId,
      projectId,
      paymentDate: "2026-05-12",
      paymentReference: "IMPORT-UTR-1",
      amount: "1250.00",
    });

    const repeated = await agent.post(`/api/vendors/${vendorAId}/payments/import`)
      .field("mode", "confirm")
      .attach("file", importFile(), "vendor-payments.xlsx");
    expect(repeated.status).toBe(400);
    expect(repeated.body.validCount).toBe(0);
    expect(await db.select().from(vendorPayments).where(eq(vendorPayments.vendorId, vendorAId))).toHaveLength(1);
  });

  it("serialises simultaneous imports so only one payment is written", async () => {
    const agent = await login(adminEmail);
    const concurrentFile = spreadsheetBuffer([
      ["Date", "Amount", "UTR"],
      ["2026-06-01", 750, "CONCURRENT-IMPORT-UTR"],
    ]);
    const submit = () => agent.post(`/api/vendors/${vendorAId}/payments/import`)
      .field("mode", "confirm")
      .attach("file", concurrentFile, "concurrent-payments.xlsx");

    const responses = await Promise.all([submit(), submit()]);
    expect(responses.some((response) => response.status === 201)).toBe(true);
    expect(responses.every((response) => [200, 201, 400].includes(response.status))).toBe(true);
    const rows = await db.select().from(vendorPayments)
      .where(eq(vendorPayments.paymentReference, "CONCURRENT-IMPORT-UTR"));
    expect(rows).toHaveLength(1);
  });

  it("does not allow an import into another workspace's vendor", async () => {
    const agent = await login(adminEmail);
    const response = await agent.post(`/api/vendors/${vendorBId}/payments/import`)
      .field("mode", "preview")
      .attach("file", importFile(), "vendor-payments.xlsx");
    expect(response.status).toBe(404);
  });

  it("allows a Project Manager with Accounts access to list payment requests", async () => {
    const agent = await login(projectManagerEmail);
    const response = await agent.get("/api/payment-requests");
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body).toEqual([]);
  });

  it("allows a Project Manager with Accounts access to add a ledger payment", async () => {
    const agent = await login(projectManagerEmail);
    const response = await agent.post(`/api/vendors/${vendorAId}/payments`).send({
      projectId,
      paymentDate: "2026-06-15",
      paymentReference: "PM-LEDGER-UTR",
      amount: "999.00",
      paymentMethod: "bank_transfer",
      notes: "Added from payment request workflow",
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    expect(response.body).toMatchObject({
      vendorId: vendorAId,
      projectId,
      orgId: orgAId,
      paymentReference: "PM-LEDGER-UTR",
    });
  });

  it("blocks a Project Manager from linking a payment request for an inaccessible project", async () => {
    const agent = await login(projectManagerEmail);
    const response = await agent.post(`/api/vendors/${vendorAId}/payments`).send({
      paymentRequestId: inaccessibleRequestId,
      paymentDate: "2026-06-16",
      paymentReference: "INACCESSIBLE-REQUEST-UTR",
      amount: "300.00",
      paymentMethod: "bank_transfer",
    });
    expect(response.status).toBe(403);
    const rows = await db.select().from(vendorPayments)
      .where(eq(vendorPayments.paymentReference, "INACCESSIBLE-REQUEST-UTR"));
    expect(rows).toHaveLength(0);
  });

  it("rolls back confirmation when its ledger reference is already present", async () => {
    const requestId = randomUUID();
    await db.insert(paymentRequests).values({
      id: requestId,
      orgId: orgAId,
      vendorId: vendorAId,
      projectId,
      amount: "999.00",
      description: "Duplicate ledger rollback test",
      status: "client_paid",
      clientUtr: "PM-LEDGER-UTR",
      clientPaidAt: new Date("2026-06-15T00:00:00.000Z"),
      requestedBy: adminId,
    });

    const agent = await login(projectManagerEmail);
    const response = await agent.patch(`/api/payment-requests/${requestId}/confirm`).send({
      paymentDate: "2026-06-15",
    });
    expect(response.status).toBe(409);
    const [request] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, requestId));
    expect(request.status).toBe("client_paid");
  });

  it("backfills the same reference once per vendor even when reconciliation runs concurrently", async () => {
    const requestAId = randomUUID();
    const requestCId = randomUUID();
    const sharedReference = "SHARED-BACKFILL-UTR";
    await db.insert(paymentRequests).values([
      {
        id: requestAId,
        orgId: orgAId,
        vendorId: vendorAId,
        projectId,
        amount: "410.00",
        description: "Vendor A backfill",
        status: "confirmed",
        clientUtr: sharedReference,
        clientPaidAt: new Date("2026-06-20T00:00:00.000Z"),
        confirmedAt: new Date("2026-06-20T00:00:00.000Z"),
        confirmedBy: adminId,
        requestedBy: adminId,
      },
      {
        id: requestCId,
        orgId: orgAId,
        vendorId: vendorCId,
        projectId: inaccessibleProjectId,
        amount: "420.00",
        description: "Vendor C backfill",
        status: "confirmed",
        clientUtr: sharedReference,
        confirmedAt: new Date("2026-03-31T18:30:00.000Z"),
        confirmedBy: adminId,
        requestedBy: adminId,
      },
    ]);

    await Promise.all([
      backfillConfirmedPaymentRequestPayments([requestAId, requestCId]),
      backfillConfirmedPaymentRequestPayments([requestAId, requestCId]),
    ]);

    const rows = await db.select().from(vendorPayments)
      .where(eq(vendorPayments.paymentReference, sharedReference));
    const vendorARows = rows.filter((row) => row.vendorId === vendorAId);
    expect(vendorARows).toHaveLength(1);
    expect(vendorARows[0].projectId).toBe(projectId);
    const vendorCRows = rows.filter((row) => row.vendorId === vendorCId);
    expect(vendorCRows).toHaveLength(1);
    expect(vendorCRows[0].paymentDate).toBe("2026-04-01");
    expect(vendorCRows[0].projectId).toBe(inaccessibleProjectId);

    await db.update(vendorPayments)
      .set({ projectId: null })
      .where(eq(vendorPayments.paymentReference, sharedReference));
    await backfillVendorPaymentProjectIds();
    const repairedRows = await db.select().from(vendorPayments)
      .where(eq(vendorPayments.paymentReference, sharedReference));
    expect(repairedRows.find((row) => row.vendorId === vendorAId)?.projectId).toBe(projectId);
    expect(repairedRows.find((row) => row.vendorId === vendorCId)?.projectId).toBe(inaccessibleProjectId);
  });

  it("leaves an ambiguous legacy payment unassigned instead of guessing a project", async () => {
    const reference = "AMBIGUOUS-LEGACY-UTR";
    await db.insert(paymentRequests).values([
      {
        id: randomUUID(),
        orgId: orgAId,
        vendorId: vendorAId,
        projectId,
        amount: "510.00",
        description: "Ambiguous request one",
        status: "confirmed",
        clientUtr: reference,
        confirmedAt: new Date("2026-06-21T00:00:00.000Z"),
        confirmedBy: adminId,
        requestedBy: adminId,
      },
      {
        id: randomUUID(),
        orgId: orgAId,
        vendorId: vendorAId,
        projectId: inaccessibleProjectId,
        amount: "510.00",
        description: "Ambiguous request two",
        status: "confirmed",
        clientUtr: reference,
        confirmedAt: new Date("2026-06-21T00:00:00.000Z"),
        confirmedBy: adminId,
        requestedBy: adminId,
      },
    ]);
    const [legacyPayment] = await db.insert(vendorPayments).values({
      vendorId: vendorAId,
      paymentDate: "2026-06-21",
      paymentReference: reference,
      amount: "510.00",
      paymentMethod: "bank_transfer",
      createdBy: adminId,
      orgId: orgAId,
      projectId: null,
    }).returning();

    await backfillVendorPaymentProjectIds();
    const [repaired] = await db.select().from(vendorPayments)
      .where(eq(vendorPayments.id, legacyPayment.id));
    expect(repaired.projectId).toBeNull();
  });
});