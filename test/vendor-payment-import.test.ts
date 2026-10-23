import { afterAll, beforeAll, describe, expect, it } from "vitest";
import bcrypt from "bcrypt";
import { randomUUID } from "crypto";
import { inArray, eq } from "drizzle-orm";
import supertest, { type SuperAgentTest } from "supertest";
import * as XLSX from "xlsx";
import PDFDocument from "pdfkit";
import type { Express } from "express";
import type { Server } from "http";
import { db } from "../server/db";
import { parseVendorPaymentPdf, parseVendorPaymentSpreadsheet } from "../server/vendorPaymentImport";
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
  projectVendors,
  userProjectAssignments,
  userProjectFeaturePermissions,
  userRoles,
  users,
  vendorCategories,
  vendorInvoices,
  vendorPayments,
  vendors,
} from "../shared/schema";
import { createTestApp } from "./helpers/createTestApp";

function spreadsheetBuffer(rows: unknown[][]): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "Payments");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
}

function paymentPdfBuffer(lines: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({ size: "A4", layout: "landscape", margin: 36 });
    const chunks: Buffer[] = [];
    document.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
    document.font("Courier").fontSize(8);
    if (lines.length > 0) {
      document.text(lines.join("\n"), { width: 760 });
    } else {
      document.rect(36, 36, 200, 100).stroke();
    }
    document.end();
  });
}

function positionedPaymentPdfBuffer(pages: string[][][]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({ size: "A4", layout: "landscape", margin: 36 });
    const chunks: Buffer[] = [];
    const columnX = [36, 145, 250, 385, 475, 610];
    const columnWidths = [100, 95, 125, 80, 125, 190];
    document.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
    document.font("Courier").fontSize(8);
    pages.forEach((rows, pageIndex) => {
      if (pageIndex > 0) document.addPage({ size: "A4", layout: "landscape", margin: 36 });
      let y = 50;
      for (const row of rows) {
        row.forEach((cell, columnIndex) => {
          if (!cell) return;
          document.text(cell, columnX[columnIndex], y, {
            width: columnWidths[columnIndex],
            lineBreak: false,
          });
        });
        y += 18;
      }
    });
    document.end();
  });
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
      "Use Cash, Cheque, UPI, or Bank Transfer as the payment method.",
    ]));
  });

  it("accepts historical spreadsheets with only date and payment columns", () => {
    const parsed = parseVendorPaymentSpreadsheet(spreadsheetBuffer([
      ["Date", "Payment"],
      ["FY 2025-2026"],
      ["2026-05-12", 100],
      ["A", "(I)"],
      ["Total Paid", 100],
    ]));
    expect(parsed.fileErrors).toEqual([]);
    expect(parsed.rows).toEqual([expect.objectContaining({
      paymentDate: "2026-05-12",
      amount: "100.00",
      paymentReference: undefined,
      paymentMethod: "bank_transfer",
      errors: [],
    })]);
  });
});

describe("vendor payment PDF parsing", () => {
  it("extracts visually positioned columns across pages and ignores balances", async () => {
    const header = ["Payment Date", "Paid Amount", "UTR Number", "Mode", "Project Name", "Narration"];
    const parsed = await parseVendorPaymentPdf(await positionedPaymentPdfBuffer([
      [
        ["Vendor payment statement", "", "", "", "", ""],
        header,
        ["Opening Balance", "5000.00", "", "", "", ""],
        ["12/05/2026", "1,250.50", "PDF-UTR-1001", "NEFT", "Coonoor", "First instalment"],
        ["", "", "", "", "", "continued narration"],
        ["", "", "", "", "", "Page 1 of 2"],
      ],
      [
        ["Vendor payment statement", "", "", "", "", ""],
        header,
        ["31-03-2026", "400", "PDF-UPI-1002", "Google Pay", "", "Final payment"],
        ["Closing Balance", "3350.00", "", "", "", ""],
      ],
    ]));

    expect(parsed.fileErrors).toEqual([]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({
      paymentDate: "2026-05-12",
      amount: "1250.50",
      paymentReference: "PDF-UTR-1001",
      paymentMethod: "bank_transfer",
      projectValue: "Coonoor",
      notes: "First instalment continued narration",
      errors: [],
    });
    expect(parsed.rows[1]).toMatchObject({
      paymentDate: "2026-03-31",
      amount: "400.00",
      paymentReference: "PDF-UPI-1002",
      paymentMethod: "upi",
      notes: "Final payment",
      errors: [],
    });
  });

  it("blocks an interrupted PDF with a second payment table", async () => {
    const header = ["Date", "Amount", "Reference", "Method", "Project", "Notes"];
    const parsed = await parseVendorPaymentPdf(await positionedPaymentPdfBuffer([[
      header,
      ["2026-05-12", "100", "TABLE-ONE-UTR", "NEFT", "", ""],
      ["Other payment section", "", "", "", "", ""],
      header,
      ["2026-05-13", "200", "TABLE-TWO-UTR", "UPI", "", ""],
    ]]));

    expect(parsed.rows).toEqual([]);
    expect(parsed.fileErrors[0]).toMatch(/multiple or interrupted payment tables/i);
  });

  it("blocks a differently titled payment table on a later page", async () => {
    const header = ["Date", "Amount", "Reference", "Method", "Project", "Notes"];
    const parsed = await parseVendorPaymentPdf(await positionedPaymentPdfBuffer([
      [
        ["Vendor payment statement", "", "", "", "", ""],
        header,
        ["2026-05-12", "100", "FIRST-PAGE-UTR", "NEFT", "", ""],
        ["", "", "", "", "", "Page 1 of 2"],
      ],
      [
        ["Refunds and reversals", "", "", "", "", ""],
        header,
        ["2026-05-13", "200", "SECOND-PAGE-UTR", "UPI", "", ""],
      ],
    ]));

    expect(parsed.rows).toEqual([]);
    expect(parsed.fileErrors[0]).toMatch(/multiple or interrupted payment tables/i);
  });

  it("reports image-only and invalid PDF files without guessing rows", async () => {
    const imageOnly = await parseVendorPaymentPdf(await paymentPdfBuffer([]));
    expect(imageOnly.rows).toEqual([]);
    expect(imageOnly.fileErrors[0]).toMatch(/No readable text/i);

    const malformed = await parseVendorPaymentPdf(Buffer.from("%PDF-not-a-document"));
    expect(malformed.rows).toEqual([]);
    expect(malformed.fileErrors[0]).toMatch(/damaged|could not be read/i);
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
    await db.delete(vendorInvoices).where(inArray(vendorInvoices.vendorId, [vendorAId, vendorBId, vendorCId]));
    await db.delete(userProjectFeaturePermissions).where(eq(userProjectFeaturePermissions.userId, projectManagerId));
    await db.delete(userProjectAssignments).where(eq(userProjectAssignments.userId, projectManagerId));
    await db.delete(projectVendors).where(inArray(projectVendors.vendorId, [vendorAId, vendorBId, vendorCId]));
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

  const pdfImportFile = () => positionedPaymentPdfBuffer([[
    ["Date", "Amount", "Reference", "Payment Method", "Project", "Notes"],
    ["2026-07-01", "825.50", "PDF-IMPORT-UTR", "NEFT", projectName, "PDF payment"],
    ["2026-07-02", "900.00", "PDF-IMPORT-UTR", "UPI", projectName, "Repeated reference"],
  ]]);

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

  it("generates stable internal references for historical date-and-payment imports", async () => {
    const agent = await login(adminEmail);
    const historicalFile = spreadsheetBuffer([
      ["Date", "Payment"],
      ["28-02-2022", 150000],
      ["9/3/22", 100000],
    ]);
    const preview = await agent.post(`/api/vendors/${vendorCId}/payments/import`)
      .field("mode", "preview")
      .field("projectId", projectId)
      .attach("file", historicalFile, "historical-payments.xlsx");

    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body).toMatchObject({
      validCount: 2,
      duplicateCount: 0,
      invalidCount: 0,
    });
    expect(preview.body.rows[0]).toMatchObject({
      notes: "Historical import — no bank reference provided.",
    });
    expect(preview.body.rows[0].paymentReference).toBeUndefined();

    const confirmed = await agent.post(`/api/vendors/${vendorCId}/payments/import`)
      .field("mode", "confirm")
      .field("projectId", projectId)
      .attach("file", historicalFile, "historical-payments.xlsx");
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(201);
    expect(confirmed.body.importedCount).toBe(2);
    expect(await db.select().from(vendorPayments)
      .where(eq(vendorPayments.vendorId, vendorCId))).toEqual(expect.arrayContaining([
        expect.objectContaining({ paymentReference: "HIST-20220228-15000000-1", projectId }),
      ]));

    const repeated = await agent.post(`/api/vendors/${vendorCId}/payments/import`)
      .field("mode", "confirm")
      .field("projectId", projectId)
      .attach("file", historicalFile, "historical-payments.xlsx");
    expect(repeated.status).toBe(400);
    expect(repeated.body.validCount).toBe(0);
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

  it("previews and confirms a text-based PDF through the existing safeguards", async () => {
    const agent = await login(adminEmail);
    const preview = await agent.post(`/api/vendors/${vendorAId}/payments/import`)
      .field("mode", "preview")
      .attach("file", await pdfImportFile(), "vendor-payments.pdf");

    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body).toMatchObject({
      totalRows: 2,
      validCount: 1,
      duplicateCount: 1,
      invalidCount: 0,
    });
    expect(preview.body.rows[0]).toMatchObject({
      projectName,
      paymentReference: "PDF-IMPORT-UTR",
      status: "valid",
    });
    expect(await db.select().from(vendorPayments)
      .where(eq(vendorPayments.paymentReference, "PDF-IMPORT-UTR"))).toHaveLength(0);

    const confirmed = await agent.post(`/api/vendors/${vendorAId}/payments/import`)
      .field("mode", "confirm")
      .attach("file", await pdfImportFile(), "vendor-payments.pdf");
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(201);
    expect(confirmed.body.importedCount).toBe(1);

    const repeated = await agent.post(`/api/vendors/${vendorAId}/payments/import`)
      .field("mode", "confirm")
      .attach("file", await pdfImportFile(), "vendor-payments.pdf");
    expect(repeated.status).toBe(400);
    expect(repeated.body.validCount).toBe(0);
    expect(await db.select().from(vendorPayments)
      .where(eq(vendorPayments.paymentReference, "PDF-IMPORT-UTR"))).toHaveLength(1);
  });

  it("reports an image-only PDF during preview and writes no payments", async () => {
    const agent = await login(adminEmail);
    const response = await agent.post(`/api/vendors/${vendorAId}/payments/import`)
      .field("mode", "preview")
      .attach("file", await paymentPdfBuffer([]), "scanned-statement.pdf");

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.validCount).toBe(0);
    expect(response.body.fileErrors[0]).toMatch(/No readable text/i);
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

  it("allows project managers to add vendors only with Vendors feature access", async () => {
    const agent = await login(projectManagerEmail);
    const payload = {
      name: "Project manager created vendor",
      email: `${emailPrefix}-pm-created@example.com`,
      categoryId: categoryAId,
      contactPerson: "Test contact",
      phone: "1234567890",
      orgId: orgBId,
    };
    const denied = await agent.post("/api/vendors").send(payload);
    expect(denied.status).toBe(403);

    let createdId: string | undefined;
    try {
      await db.update(userProjectFeaturePermissions).set({ features: ["accounts", "vendors"] })
        .where(eq(userProjectFeaturePermissions.userId, projectManagerId));
      const response = await agent.post("/api/vendors").send(payload);
      createdId = response.body.id;
      expect(response.status, JSON.stringify(response.body)).toBe(201);
      expect(response.body).toMatchObject({ name: payload.name, orgId: orgAId });
    } finally {
      if (createdId) await db.delete(vendors).where(eq(vendors.id, createdId));
      await db.update(userProjectFeaturePermissions).set({ features: ["accounts"] })
        .where(eq(userProjectFeaturePermissions.userId, projectManagerId));
    }
  });

  it("limits project-manager payment detail edits to accessible vendors and payment fields", async () => {
    const agent = await login(projectManagerEmail);
    const url = `/api/vendors/${vendorAId}/payment-details`;
    expect((await agent.patch(url).send({ bankName: "Test bank" })).status).toBe(403);
    const [link] = await db.insert(projectVendors).values({
      projectId, vendorId: vendorAId,
    }).returning();
    try {
      const saved = await agent.patch(url).send({ bankName: "Test bank", accountHolderName: "Test vendor" });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect(saved.body.bankName).toBe("Test bank");
      expect((await agent.patch(url).send({ name: "Not allowed" })).status).toBe(400);
      expect((await agent.patch(`/api/vendors/${vendorBId}/payment-details`).send({ bankName: "Test" })).status).toBe(404);
      await db.update(userProjectFeaturePermissions).set({ features: [] })
        .where(eq(userProjectFeaturePermissions.userId, projectManagerId));
      expect((await agent.patch(url).send({ bankName: "Denied" })).status).toBe(403);
    } finally {
      await db.delete(projectVendors).where(eq(projectVendors.id, link.id));
      await db.update(userProjectFeaturePermissions).set({ features: ["accounts"] })
        .where(eq(userProjectFeaturePermissions.userId, projectManagerId));
    }
  });

  it("scopes summary totals by payment project even when the vendor serves both projects", async () => {
    const agent = await login(adminEmail);
    const paymentId = randomUUID();
    const reference = `SUMMARY-${paymentId}`;
    await db.insert(projectVendors).values({
      projectId: inaccessibleProjectId,
      vendorId: vendorAId,
      orgId: orgAId,
    });
    await db.insert(vendorPayments).values({
      id: paymentId,
      vendorId: vendorAId,
      orgId: orgAId,
      projectId: inaccessibleProjectId,
      paymentDate: "2026-09-10",
      paymentReference: reference,
      amount: "21800000.00",
      paymentMethod: "bank_transfer",
      createdBy: adminId,
    });

    const otherProject = await agent.get("/api/payments/all").query({ projectId });
    expect(otherProject.status, JSON.stringify(otherProject.body)).toBe(200);
    expect(otherProject.body.some((payment: any) => payment.id === paymentId)).toBe(false);

    const owningProject = await agent.get("/api/payments/all").query({ projectId: inaccessibleProjectId });
    expect(owningProject.status, JSON.stringify(owningProject.body)).toBe(200);
    expect(owningProject.body.find((payment: any) => payment.id === paymentId)).toMatchObject({
      projectId: inaccessibleProjectId,
      amount: "21800000.00",
    });
    const manager = await login(projectManagerEmail);
    const blocked = await manager.get("/api/payments/all").query({ projectId: inaccessibleProjectId });
    expect(blocked.status).toBe(403);
  });

  it("includes unquoted payments in project cost and clears reminders only after full invoice coverage", async () => {
    const agent = await login(adminEmail);
    const reference = `COST-${randomUUID()}`;
    await db.insert(vendorPayments).values({
      vendorId: vendorCId, projectId, orgId: orgAId,
      paymentDate: "2026-09-10", paymentReference: reference,
      amount: "100000.00", paymentMethod: "bank_transfer", createdBy: adminId,
    });
    const accounting = () => agent.get(`/api/project-cost/${projectId}/accounting`);
    const initial = await accounting();
    expect(initial.status, JSON.stringify(initial.body)).toBe(200);
    const reminder = initial.body.paymentsByCategory.flatMap((row: any) => row.missingInvoiceVendors)
      .find((vendor: any) => vendor.vendorId === vendorCId);
    expect(reminder.paidAmount).toBeGreaterThanOrEqual(100000);
    expect(reminder.invoicedAmount).toBe(0);
    expect(reminder.uncoveredAmount).toBe(reminder.paidAmount);
    const rowBefore = initial.body.paymentsByCategory.find((row: any) => row.vendorNames.includes("Import Vendor C"));
    expect(rowBefore).toBeTruthy();

    for (const fraction of [0.4, 0.6]) {
      const amount = (reminder.paidAmount * fraction).toFixed(2);
      const created = await agent.post(`/api/vendors/${vendorCId}/invoices`).send({
        projectId, invoiceNumber: `COST-INV-${randomUUID()}`, invoiceDate: "2026-09-10",
        description: "Invoice covering recorded project payment", amount,
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const refreshed = await accounting();
      expect(refreshed.status).toBe(200);
      const remaining = refreshed.body.paymentsByCategory.flatMap((row: any) => row.missingInvoiceVendors)
        .find((vendor: any) => vendor.vendorId === vendorCId);
      if (fraction === 0.4) expect(remaining.uncoveredAmount).toBe(reminder.paidAmount * 0.6);
      else expect(remaining).toBeUndefined();
      const rowAfter = refreshed.body.paymentsByCategory.find((row: any) => row.categoryName === rowBefore.categoryName);
      expect(rowAfter.totalAccountedCost).toBe(rowBefore.totalAccountedCost);
    }
    const manager = await login(projectManagerEmail);
    const forbidden = await manager.get(`/api/project-cost/${inaccessibleProjectId}/accounting`);
    expect(forbidden.status).toBe(403);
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

  it.each([null, ""])("repairs a legacy project assignment using its generated reference when UTR is %s", async (clientUtr) => {
    const requestId = randomUUID();
    await db.insert(paymentRequests).values({
      id: requestId, orgId: orgAId, vendorId: vendorAId, projectId,
      amount: "152220.00", description: "Legacy payment without bank reference",
      status: "confirmed", clientUtr, requestedBy: adminId,
      confirmedBy: adminId, confirmedAt: new Date("2026-06-21T00:00:00.000Z"),
    });
    const [payment] = await db.insert(vendorPayments).values({
      vendorId: vendorAId, projectId: null, orgId: orgAId,
      amount: "152220.00", paymentDate: "2026-06-21",
      paymentReference: `PR-${requestId.substring(0, 8).toUpperCase()}`,
      paymentMethod: "bank_transfer", createdBy: adminId,
    }).returning();
    await backfillVendorPaymentProjectIds();
    await backfillVendorPaymentProjectIds();
    const [repaired] = await db.select().from(vendorPayments).where(eq(vendorPayments.id, payment.id));
    expect(repaired.projectId).toBe(projectId);
    expect(repaired.amount).toBe("152220.00");
    const matching = await db.select().from(vendorPayments)
      .where(eq(vendorPayments.paymentReference, payment.paymentReference!));
    expect(matching).toHaveLength(1);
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