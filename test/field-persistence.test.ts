/**
 * Round-trip integration tests: verify that fields sent by the client are
 * actually stored in the DB and not silently dropped by the route handler.
 *
 * Covers the three flows that have burned us:
 *   1. Upload render with roomType → room_type stored in moodboards table
 *   2. Create task with orgId → org_id stored in tasks table
 *   3. Create vendor with orgId → org_id stored in vendors table
 *
 * Tests call the real Express API (not mocked storage) and query the real
 * dev DB to verify persistence.
 */

import { describe, it, beforeAll, afterAll, expect } from "vitest";
import supertest from "supertest";
import { randomUUID } from "crypto";
import bcrypt from "bcrypt";
import { eq, inArray } from "drizzle-orm";

import { createTestApp } from "./helpers/createTestApp";
import { db } from "../server/db";
import {
  organisations,
  users,
  userRoles,
  vendorCategories,
  vendors,
  tasks,
  moodboards,
  projects,
  activityLog,
  floorPlans,
  quoteFiles,
  boq,
  projectVendors,
  worksOrders,
  worksOrderFiles,
} from "../shared/schema";

// ---------------------------------------------------------------------------
// Shared test state
// ---------------------------------------------------------------------------

let server: ReturnType<typeof import("http").createServer>;
let app: import("express").Express;

// IDs of rows we create — used for cleanup in afterAll
const createdOrgIds: string[] = [];
const createdUserIds: string[] = [];
const createdVendorCategoryIds: string[] = [];
const createdVendorIds: string[] = [];
const createdTaskIds: string[] = [];
const createdMoodboardIds: string[] = [];
const createdProjectIds: string[] = [];
const createdFloorPlanIds: string[] = [];
const createdQuoteFileIds: string[] = [];
const createdBoqIds: string[] = [];
const createdProjectVendorIds: string[] = [];
const createdWorksOrderIds: string[] = [];

const TEST_PASSWORD = "TestPass123!";
const TEST_EMAIL_PREFIX = `test-persist-${Date.now()}`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function seedAdminUser(orgId: string) {
  const userId = randomUUID();
  const email = `${TEST_EMAIL_PREFIX}-${userId.slice(0, 8)}@example.com`;
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);

  await db.insert(users).values({
    id: userId,
    email,
    firstName: "Test",
    lastName: "Admin",
    passwordHash,
    // emailVerificationToken must be NULL so localAuth lets the user sign in
    emailVerificationToken: null,
    orgId,
  });

  await db.insert(userRoles).values({
    userId,
    role: "admin",
    isActive: true,
    orgId,
  });

  createdUserIds.push(userId);
  return { userId, email };
}

async function seedOrg(suffix: string) {
  const id = randomUUID();
  const slug = `test-org-${Date.now()}-${suffix}`;
  await db.insert(organisations).values({
    id,
    name: `Test Org ${suffix}`,
    slug,
    plan: "trial",
    planStatus: "trialing",
  });
  createdOrgIds.push(id);
  return id;
}

async function seedVendorCategory(orgId: string) {
  const id = randomUUID();
  await db.insert(vendorCategories).values({
    id,
    name: `Test Category ${id.slice(0, 6)}`,
    orgId,
  });
  createdVendorCategoryIds.push(id);
  return id;
}

async function seedVendor(orgId: string, categoryId: string) {
  const id = randomUUID();
  await db.insert(vendors).values({
    id,
    name: `Test Vendor ${id.slice(0, 6)}`,
    categoryId,
    contactPerson: "Test Contact",
    phone: "1234567890",
    email: `vendor-${id.slice(0, 8)}@example.com`,
    orgId,
  });
  createdVendorIds.push(id);
  return id;
}

async function seedProject(orgId: string) {
  const id = randomUUID();
  await db.insert(projects).values({
    id,
    projectName: `Test Project ${id.slice(0, 6)}`,
    clientName: "Test Client",
    clientEmail: "client@example.com",
    startDate: new Date().toISOString().slice(0, 10),
    orgId,
  } as any);
  createdProjectIds.push(id);
  return id;
}

/** Returns a supertest agent with an active session for the given user. */
async function loginAgent(email: string) {
  const agent = supertest.agent(app);
  const res = await agent.post("/api/auth/login").send({ email, password: TEST_PASSWORD });
  expect(res.status, `Login failed for ${email}: ${JSON.stringify(res.body)}`).toBe(200);
  return agent;
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

beforeAll(async () => {
  const result = await createTestApp();
  app = result.app;
  server = result.server;
}, 30_000);

afterAll(async () => {
  // Clean up in reverse dependency order.
  // activity_log has FK references to projects, tasks, vendors, and users, so
  // it must be cleared first before we delete those parent rows.
  if (createdProjectIds.length) {
    await db.delete(activityLog).where(inArray(activityLog.projectId, createdProjectIds));
  }
  if (createdUserIds.length) {
    await db.delete(activityLog).where(inArray(activityLog.userId, createdUserIds));
  }

  if (createdQuoteFileIds.length) {
    await db.delete(quoteFiles).where(inArray(quoteFiles.id, createdQuoteFileIds));
  }
  // works_order_files cascade-delete when works_order is deleted, but delete explicitly first
  // to avoid FK constraint issues with any partial cleanup ordering.
  if (createdWorksOrderIds.length) {
    await db.delete(worksOrderFiles).where(inArray(worksOrderFiles.worksOrderId, createdWorksOrderIds));
    await db.delete(worksOrders).where(inArray(worksOrders.id, createdWorksOrderIds));
  }
  // boq rows must be deleted before projectVendors (FK: boq.project_vendor_id → project_vendors.id)
  if (createdProjectVendorIds.length) {
    await db.delete(boq).where(inArray(boq.projectVendorId, createdProjectVendorIds));
    await db.delete(projectVendors).where(inArray(projectVendors.id, createdProjectVendorIds));
  }
  if (createdFloorPlanIds.length) {
    await db.delete(floorPlans).where(inArray(floorPlans.id, createdFloorPlanIds));
  }
  if (createdMoodboardIds.length) {
    await db.delete(moodboards).where(inArray(moodboards.id, createdMoodboardIds));
  }
  if (createdTaskIds.length) {
    await db.delete(tasks).where(inArray(tasks.id, createdTaskIds));
  }
  if (createdVendorIds.length) {
    await db.delete(vendors).where(inArray(vendors.id, createdVendorIds));
  }
  if (createdProjectIds.length) {
    await db.delete(projects).where(inArray(projects.id, createdProjectIds));
  }
  if (createdVendorCategoryIds.length) {
    await db.delete(vendorCategories).where(inArray(vendorCategories.id, createdVendorCategoryIds));
  }
  // userRoles are keyed by userId
  for (const uid of createdUserIds) {
    await db.delete(userRoles).where(eq(userRoles.userId, uid));
  }
  if (createdUserIds.length) {
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  if (createdOrgIds.length) {
    await db.delete(organisations).where(inArray(organisations.id, createdOrgIds));
  }

  server.close();
}, 30_000);

// ---------------------------------------------------------------------------
// Test 1: roomType is persisted when registering a render upload
// ---------------------------------------------------------------------------

describe("Render upload — roomType persistence", () => {
  it("stores room_type in the DB from the register endpoint", async () => {
    const orgId = await seedOrg("render");
    const { email } = await seedAdminUser(orgId);
    const agent = await loginAgent(email);

    const roomType = "Living Room";
    const fakeObjectPath = `/objects/uploads/${randomUUID()}`;

    const res = await agent.post("/api/moodboards/register").send({
      objectPath: fakeObjectPath,
      fileName: "test-render.jpg",
      fileSize: 1024,
      assetType: "render",
      roomType,
      // No projectId — general render
    });

    // The route may fail trying to set ACL on a non-existent object, but should
    // still return 201 (ACL errors are non-fatal: "continue even if ACL fails").
    // If it returns 500 for another reason, the assertion below will explain why.
    expect(
      res.status,
      `POST /api/moodboards/register returned ${res.status}: ${JSON.stringify(res.body)}`,
    ).toBe(201);

    const moodboardId: string = res.body.id;
    createdMoodboardIds.push(moodboardId);

    // Verify the DB row has room_type set
    const [row] = await db
      .select({ roomType: moodboards.roomType })
      .from(moodboards)
      .where(eq(moodboards.id, moodboardId));

    expect(row, "Moodboard row not found in DB").toBeDefined();
    expect(row.roomType).toBe(roomType);
  });
});

// ---------------------------------------------------------------------------
// Test 2: orgId is persisted when creating a task
// ---------------------------------------------------------------------------

describe("Task creation — orgId persistence", () => {
  it("stores org_id in the DB from POST /api/tasks", async () => {
    const orgId = await seedOrg("task");
    const { email } = await seedAdminUser(orgId);
    const projectId = await seedProject(orgId);
    const agent = await loginAgent(email);

    const today = new Date().toISOString().slice(0, 10);
    const res = await agent.post("/api/tasks").send({
      projectId,
      name: "Test Task Field Persistence",
      startDate: today,
      endDate: today,
      status: "not_started",
      priority: "medium",
      // orgId is intentionally NOT sent by the client — the route stamps it from
      // the session. This test verifies that stamp actually happens.
    });

    expect(
      res.status,
      `POST /api/tasks returned ${res.status}: ${JSON.stringify(res.body)}`,
    ).toBe(201);

    const taskId: string = res.body.id;
    createdTaskIds.push(taskId);

    const [row] = await db
      .select({ orgId: tasks.orgId })
      .from(tasks)
      .where(eq(tasks.id, taskId));

    expect(row, "Task row not found in DB").toBeDefined();
    expect(row.orgId).toBe(orgId);
  });
});

// ---------------------------------------------------------------------------
// Test 3: orgId is persisted when creating a vendor
// ---------------------------------------------------------------------------

describe("Vendor creation — orgId persistence", () => {
  it("stores org_id in the DB from POST /api/vendors", async () => {
    const orgId = await seedOrg("vendor");
    const { email } = await seedAdminUser(orgId);
    const categoryId = await seedVendorCategory(orgId);
    const agent = await loginAgent(email);

    const res = await agent.post("/api/vendors").send({
      name: "Test Vendor Field Persistence",
      categoryId,
      contactPerson: "Jane Smith",
      phone: "9876543210",
      email: `vendor-${randomUUID().slice(0, 8)}@example.com`,
      // orgId is NOT sent — the route stamps it from req.user.orgId (session).
      // This test verifies that stamp actually writes to the DB.
    });

    expect(
      res.status,
      `POST /api/vendors returned ${res.status}: ${JSON.stringify(res.body)}`,
    ).toBe(201);

    const vendorId: string = res.body.id;
    createdVendorIds.push(vendorId);

    const [row] = await db
      .select({ orgId: vendors.orgId })
      .from(vendors)
      .where(eq(vendors.id, vendorId));

    expect(row, "Vendor row not found in DB").toBeDefined();
    expect(row.orgId).toBe(orgId);
  });
});

// ---------------------------------------------------------------------------
// Test 4: orgId is persisted when uploading a floor plan
// ---------------------------------------------------------------------------

describe("Floor plan upload — orgId persistence", () => {
  it("stores org_id in the DB from POST /api/floor-plans", async () => {
    const orgId = await seedOrg("floorplan");
    const { email } = await seedAdminUser(orgId);
    const projectId = await seedProject(orgId);
    const agent = await loginAgent(email);

    // A minimal 1×1 pixel PNG — small enough to keep storage usage negligible.
    // prettier-ignore
    const TINY_PNG = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // PNG signature
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, // IHDR chunk length + type
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, // 1×1
      0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, // bit depth, color, crc
      0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, // IDAT chunk
      0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, // compressed data
      0x00, 0x00, 0x02, 0x00, 0x01, 0xe2, 0x21, 0xbc, // crc
      0x33, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, // IEND chunk
      0x44, 0xae, 0x42, 0x60, 0x82,                   // IEND crc
    ]);

    const res = await agent
      .post("/api/floor-plans")
      .attach("file", TINY_PNG, { filename: "test-plan.png", contentType: "image/png" })
      .field("projectId", projectId)
      .field("name", "Test Floor Plan Field Persistence");

    // orgId is stamped from the session — the route must not silently drop it.
    // A 500 here most likely means object storage is unavailable in this
    // environment; treat that as a fatal test failure so CI catches it.
    expect(
      res.status,
      `POST /api/floor-plans returned ${res.status}: ${JSON.stringify(res.body)}`,
    ).toBe(201);

    const floorPlanId: string = res.body.id;
    createdFloorPlanIds.push(floorPlanId);

    // Query the DB directly to verify org_id was stamped from the session.
    const [row] = await db
      .select({ orgId: floorPlans.orgId })
      .from(floorPlans)
      .where(eq(floorPlans.id, floorPlanId));

    expect(row, "Floor plan row not found in DB").toBeDefined();
    expect(row.orgId).toBe(orgId);
  });
});

// ---------------------------------------------------------------------------
// Test 5: orgId is persisted when importing a quote file
// ---------------------------------------------------------------------------

describe("Quote file import — orgId persistence", () => {
  it("stores org_id in the DB from POST /api/quotes/import", async () => {
    const orgId = await seedOrg("quoteimport");
    const { email } = await seedAdminUser(orgId);
    const projectId = await seedProject(orgId);
    const categoryId = await seedVendorCategory(orgId);
    const vendorId = await seedVendor(orgId, categoryId);
    const agent = await loginAgent(email);

    // Minimal CSV that the parser will accept (any non-empty rows are collected)
    const csvContent = [
      "description,quantity,unit,unit rate,category",
      "Test Item,1,nos,1000,General",
    ].join("\n");
    const csvBuffer = Buffer.from(csvContent, "utf8");

    const res = await agent
      .post("/api/quotes/import")
      .attach("quoteFile", csvBuffer, { filename: "test-quote.csv", contentType: "text/csv" })
      .field("projectId", projectId)
      .field("vendorId", vendorId);

    // orgId is stamped from the session — the route must not silently drop it.
    expect(
      res.status,
      `POST /api/quotes/import returned ${res.status}: ${JSON.stringify(res.body)}`,
    ).toBe(201);

    // The response contains the projectVendor and quote file info; record IDs for cleanup.
    const projectVendorId: string | undefined = res.body?.projectVendor?.id;
    if (projectVendorId) {
      createdProjectVendorIds.push(projectVendorId);
    }

    // Locate the quote_files row created for this import.
    const rows = await db
      .select({ id: quoteFiles.id, orgId: quoteFiles.orgId })
      .from(quoteFiles)
      .where(projectVendorId ? eq(quoteFiles.projectVendorId, projectVendorId) : eq(quoteFiles.orgId, orgId));

    expect(rows.length, "No quote_files row found in DB after import").toBeGreaterThan(0);

    const row = rows[0];
    createdQuoteFileIds.push(row.id);

    // Core assertion: org_id must be stamped from the session, not dropped.
    expect(row.orgId).toBe(orgId);
  });
});

// ---------------------------------------------------------------------------
// Test 6: orgId is persisted through the quote-import conflict-resolution path
// ---------------------------------------------------------------------------

describe("Quote import resolve — orgId persistence", () => {
  it("stores org_id in quote_files when conflict is resolved via POST /api/quotes/import/resolve", async () => {
    const orgId = await seedOrg("quoteresolve");
    const { email } = await seedAdminUser(orgId);
    const projectId = await seedProject(orgId);
    const categoryId = await seedVendorCategory(orgId);
    const vendorId = await seedVendor(orgId, categoryId);
    const agent = await loginAgent(email);

    // Minimal CSV accepted by the parser
    const csvContent = [
      "description,quantity,unit,unit rate,category",
      "Resolve Test Item,2,nos,500,General",
    ].join("\n");
    const csvBuffer = Buffer.from(csvContent, "utf8");

    // --- Step 1: Import the first quote (no conflict yet) → 201 ---
    const firstRes = await agent
      .post("/api/quotes/import")
      .attach("quoteFile", csvBuffer, { filename: "quote-first.csv", contentType: "text/csv" })
      .field("projectId", projectId)
      .field("vendorId", vendorId);

    expect(
      firstRes.status,
      `First POST /api/quotes/import returned ${firstRes.status}: ${JSON.stringify(firstRes.body)}`,
    ).toBe(201);

    const firstPvId: string | undefined = firstRes.body?.projectVendor?.id;
    if (firstPvId) {
      createdProjectVendorIds.push(firstPvId);
      // Track the quote file created by the first import so afterAll can delete
      // it before the project_vendor (FK: quote_files.project_vendor_id → project_vendors.id).
      const firstQFs = await db
        .select({ id: quoteFiles.id })
        .from(quoteFiles)
        .where(eq(quoteFiles.projectVendorId, firstPvId));
      for (const qf of firstQFs) createdQuoteFileIds.push(qf.id);
    }

    // --- Step 2: Import a second quote for the same project + vendor → 409 conflict ---
    const conflictRes = await agent
      .post("/api/quotes/import")
      .attach("quoteFile", csvBuffer, { filename: "quote-second.csv", contentType: "text/csv" })
      .field("projectId", projectId)
      .field("vendorId", vendorId);

    expect(
      conflictRes.status,
      `Second POST /api/quotes/import should return 409: ${JSON.stringify(conflictRes.body)}`,
    ).toBe(409);

    const tempFileId: string = conflictRes.body?.tempFileId;
    expect(tempFileId, "409 response must include tempFileId").toBeDefined();

    // --- Step 3: Snapshot quote_files before resolve so we can isolate the new row ---
    // The resolve operation creates a brand-new projectVendor (resolutionType='new_item'),
    // so its ID is unknown until after the call. We capture all existing quote_file IDs
    // scoped to this org now; any ID we see afterward that isn't in this set was produced
    // by the resolve path.
    const preResolveIds = new Set(
      (
        await db
          .select({ id: quoteFiles.id })
          .from(quoteFiles)
          .where(eq(quoteFiles.orgId, orgId))
      ).map((r) => r.id),
    );

    // --- Step 4: Resolve the conflict as a new item category ---
    const resolveRes = await agent.post("/api/quotes/import/resolve").send({
      tempFileId,
      projectId,
      vendorId,
      resolutionType: "new_item",
      quotationName: "Resolve Test Quote",
      itemCategory: "Extra Works",
    });

    expect(
      resolveRes.status,
      `POST /api/quotes/import/resolve returned ${resolveRes.status}: ${JSON.stringify(resolveRes.body)}`,
    ).toBe(201);

    // resolvedPvId must be present — a missing ID means the route failed silently.
    const resolvedPvId: string = resolveRes.body?.projectVendor?.id;
    expect(resolvedPvId, "resolve response must include projectVendor.id").toBeDefined();
    createdProjectVendorIds.push(resolvedPvId);

    // --- Step 5: Find the quote_files row created by the resolve operation ---
    // Query strictly by the resolved projectVendorId (no org-wide fallback).
    const resolvedRows = await db
      .select({ id: quoteFiles.id, orgId: quoteFiles.orgId })
      .from(quoteFiles)
      .where(eq(quoteFiles.projectVendorId, resolvedPvId));

    expect(resolvedRows.length, "No quote_files row found for resolved projectVendor").toBeGreaterThan(0);

    // Prove this row is new — its ID must not have existed before the resolve call.
    const resolvedRow = resolvedRows[0];
    expect(
      preResolveIds.has(resolvedRow.id),
      "quote_files row for resolved projectVendor must be newly created, not pre-existing",
    ).toBe(false);

    createdQuoteFileIds.push(resolvedRow.id);

    // Core assertion: org_id must survive the conflict-resolve path unchanged.
    expect(resolvedRow.orgId).toBe(orgId);
  });
});

// ---------------------------------------------------------------------------
// Test 7: orgId is persisted when importing a works-order file
// ---------------------------------------------------------------------------

describe("Works-order file import — orgId persistence", () => {
  it("stores org_id in works_order_files from POST /api/works-orders/import", async () => {
    const orgId = await seedOrg("woimport");
    const { email } = await seedAdminUser(orgId);
    const projectId = await seedProject(orgId);
    const categoryId = await seedVendorCategory(orgId);
    const vendorId = await seedVendor(orgId, categoryId);
    const agent = await loginAgent(email);

    // A minimal PDF-like buffer (the route only needs a non-empty file buffer;
    // it uploads to object storage and records metadata — no PDF parsing here).
    const fileBuffer = Buffer.from("%PDF-1.4 minimal test file for org-isolation test", "utf8");

    const res = await agent
      .post("/api/works-orders/import")
      .attach("files", fileBuffer, { filename: "test-works-order.pdf", contentType: "application/pdf" })
      .field("projectId", projectId)
      .field("categoryId", categoryId)
      .field("categoryName", "Test Category")
      .field("vendorId", vendorId);

    // orgId is stamped from the session — the route must not silently drop it.
    expect(
      res.status,
      `POST /api/works-orders/import returned ${res.status}: ${JSON.stringify(res.body)}`,
    ).toBe(201);

    const worksOrderId: string = res.body?.worksOrder?.id;
    expect(worksOrderId, "Response missing worksOrder.id").toBeDefined();
    createdWorksOrderIds.push(worksOrderId);

    // Track the projectVendor that was created so afterAll can clean it up.
    const pvId: string | undefined = res.body?.worksOrder?.projectVendorId;
    if (pvId) {
      createdProjectVendorIds.push(pvId);
    }

    // Query the DB directly to verify org_id was stamped on the works_order_files row.
    const rows = await db
      .select({ id: worksOrderFiles.id, orgId: worksOrderFiles.orgId })
      .from(worksOrderFiles)
      .where(eq(worksOrderFiles.worksOrderId, worksOrderId));

    expect(rows.length, "No works_order_files row found in DB after import").toBeGreaterThan(0);

    // Core assertion: org_id must be stamped from the session, not null or wrong.
    expect(rows[0].orgId).toBe(orgId);
  });
});
