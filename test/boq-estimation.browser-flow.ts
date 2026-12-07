// Explicit development-only browser check: RUN_BOQ_INTEGRATION=1 npx tsx test/boq-estimation.browser-flow.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import bcrypt from "bcrypt";
import { chromium } from "playwright-core";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, pool } from "../server/db";
import { organisations, users, userRoles, projects, vendors, vendorCategories, projectVendors, boq,
  projectBoqDocuments, projectBoqRevisions, projectBoqSettings, projectBoqSnapshots } from "../shared/schema";
import { objectStorageClient, ObjectStorageService, parseObjectPath } from "../server/objectStorage";

if (process.env.RUN_BOQ_INTEGRATION !== "1") throw new Error("Set RUN_BOQ_INTEGRATION=1 against development only.");
const id = { org: randomUUID(), user: randomUUID(), project: randomUUID(), category: randomUUID(),
  vendor: randomUUID(), quote: randomUUID(), quoteItem: randomUUID() };
const password = randomUUID() + randomUUID();
const email = `boq-browser-${id.user}@example.invalid`;
const baseURL = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const api = `/api/boq-estimation/projects/${id.project}`;
const rfqPaths: string[] = [];
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let page: Awaited<ReturnType<NonNullable<typeof browser>["newPage"]>> | undefined;
await mkdir("generated-artifacts/boq-verification", { recursive: true });
try {
  await db.insert(organisations).values({ id: id.org, name: "BOQ verification studio",
    slug: `boq-browser-${id.org}`, plan: "pro", planStatus: "active" });
  await db.insert(users).values({ id: id.user, email, passwordHash: await bcrypt.hash(password, 10),
    firstName: "BOQ", lastName: "Verification", orgId: id.org,
    emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() });
  await db.insert(userRoles).values({ userId: id.user, orgId: id.org, role: "admin" });
  await db.insert(projects).values({ id: id.project, orgId: id.org, projectName: "BOQ verification project",
    clientName: "Verification fixture", startDate: "2026-12-07" });
  await db.insert(vendorCategories).values({ id: id.category, orgId: id.org, name: "Carpentry" });
  await db.insert(vendors).values({ id: id.vendor, orgId: id.org, categoryId: id.category,
    name: "Verification joinery", contactPerson: "Fixture contact", email: "vendor@example.invalid", phone: "0000000000" });
  await db.insert(projectVendors).values({ id: id.quote, orgId: id.org, projectId: id.project,
    vendorId: id.vendor, quotationName: "Cabinet quotation", quotationValue: "400", gstPercent: "18" });
  await db.insert(boq).values({ id: id.quoteItem, orgId: id.org, projectVendorId: id.quote,
    itemCode: "1", itemDescription: "Oak cabinet", specifications: "Oak 18mm",
    quantity: "5", unit: "each", unitRate: "80", totalAmount: "400" });
  browser = await chromium.launch({ executablePath: "/repl/tools/bin/chromium", headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  page.setDefaultTimeout(15000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const login = await page.request.post("/api/auth/login", { data: { email, password } });
  assert.equal(login.status(), 200, "Normal password sign-in must succeed");
  await page.goto(`/boq-estimation?projectId=${id.project}`);
  await page.getByRole("heading", { name: /BOQ & cost estimation/i }).waitFor();
  await page.getByText("Project BOQ library", { exact: true }).waitFor();
  const uploadResponse = page.waitForResponse(response => response.url().endsWith(`${api}/upload`) &&
    response.request().method() === "POST", { timeout: 150000 });
  await page.locator('input[type="file"]').setInputFiles({
    name: "Cabinets.csv", mimeType: "text/csv",
    buffer: Buffer.from("Item,Description,Specifications,Quantity,Unit,Designer Rate,GST Percent\n1,Oak cabinet,Oak 18mm,10,each,100,18\n"),
  });
  const uploaded = await uploadResponse;
  assert.equal(uploaded.status(), 200, await uploaded.text());
  const extracted = await uploaded.json();
  assert.equal(extracted.items[0].quantity, 10);
  await page.getByLabel("Title", { exact: true }).fill("Reviewed cabinet BOQ");
  await page.getByLabel("Room / location", { exact: true }).fill("Living room");
  async function save() {
    const response = page!.waitForResponse(response => response.url().endsWith(`${api}/documents`) &&
      response.request().method() === "POST");
    await page!.getByRole("button", { name: "Save revision", exact: true }).click();
    const result = await response;
    assert.equal(result.status(), 201, await result.text());
    return result.json();
  }
  const first = await save();
  let workspace = await (await page.request.get(api)).json();
  assert.equal(workspace.summary.total, 1180);
  assert.equal(workspace.summary.itemCount, 1);
  assert.equal(workspace.suggestedMatches[0].quoteId, id.quote);
  await page.getByRole("button", { name: /Match.*(quote|offer)/i }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(/Quantity differs/).first().waitFor();
  await dialog.getByRole("checkbox").nth(0).check();
  await dialog.getByRole("checkbox").nth(1).check();
  await dialog.getByRole("button", { name: /^(Done|Close|Finish review)$/ }).first().click();
  await page.getByLabel("Rate source", { exact: true }).click();
  await page.getByRole("option", { name: "Lowest comparable offer", exact: true }).click();
  await save();
  workspace = await (await page.request.get(api)).json();
  assert.equal(workspace.summary.total, 944);
  assert.equal(workspace.documents[0].current.payload.items[0].quantity, 10);
  assert.equal(workspace.summary.designerEstimate, 1180);
  await page.getByText("Side-by-side vendor comparison", { exact: true }).click();
  await page.getByRole("region", { name: "BOQ lines and vendor offer comparison", exact: true }).waitFor();
  const snapshotResponse = page.waitForResponse(response => response.url().endsWith(`${api}/snapshots`) &&
    response.request().method() === "POST");
  page.once("dialog", dialog => dialog.accept("Browser approved estimate"));
  await page.getByRole("button", { name: "Save snapshot", exact: true }).click();
  const snapshot = await snapshotResponse;
  assert.equal(snapshot.status(), 201, await snapshot.text());
  assert.equal((await snapshot.json()).payload.summary.total, 944);
  await page.getByRole("button", { name: "Estimate settings", exact: true }).click();
  await page.getByLabel("Original budget (INR)", { exact: true }).fill("1500");
  await page.getByLabel("Contingency (%)", { exact: true }).fill("10");
  const settingsResponse = page.waitForResponse(response => response.url().endsWith(`${api}/settings`) &&
    response.request().method() === "PUT");
  await page.getByRole("button", { name: "Save settings", exact: true }).click();
  assert.equal((await settingsResponse).status(), 200);
  workspace = await (await page.request.get(api)).json();
  assert.equal(workspace.summary.total, 1038.4);
  assert.equal(workspace.summary.variance, -461.6);
  await page.getByRole("combobox", { name: "Snapshot", exact: true }).click();
  await page.getByRole("option", { name: /Browser approved estimate/ }).click();
  await page.getByText(/Saved by BOQ Verification/).waitFor();
  const exportResponse = await page.request.get(`${api}/export?format=xlsx&mode=unpriced&snapshotId=${workspace.snapshots[0].id}`);
  assert.equal(exportResponse.status(), 200);
  assert.equal((await exportResponse.body()).subarray(0, 2).toString(), "PK");
  const pdf = await page.request.get(`${api}/export?format=pdf&mode=consolidated`);
  assert.equal((await pdf.body()).subarray(0, 5).toString(), "%PDF-");
  // Unsaved local quantities must survive a concurrent update and must not
  // overwrite the newer revision when the old form is saved.
  await page.getByLabel("Quantity", { exact: true }).fill("11");
  assert.equal(await page.getByRole("button", { name: "Save snapshot", exact: true }).isDisabled(), true);
  const current = workspace.documents[0];
  const concurrent = await page.request.post(`${api}/documents`, { data: {
    ...current.current.payload, id: current.id, expectedRevision: current.currentRevision,
    items: current.current.payload.items.map((item: any) => ({ ...item, quantity: 12 })),
  } });
  assert.equal(concurrent.status(), 201);
  await page.evaluate(() => { window.dispatchEvent(new Event("blur")); window.dispatchEvent(new Event("focus")); });
  const staleSave = page.waitForResponse(response => response.url().endsWith(`${api}/documents`) &&
    response.request().method() === "POST");
  await page.getByRole("button", { name: "Save revision", exact: true }).click();
  assert.equal((await staleSave).status(), 409);
  assert.equal(await page.getByLabel("Quantity", { exact: true }).inputValue(), "11");
  await page.reload();
  await page.getByText("Project BOQ library", { exact: true }).waitFor();
  await page.getByRole("button", { name: /Reviewed cabinet BOQ/ }).click();
  await page.getByLabel("Quantity", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Quantity", { exact: true }).inputValue(), "12");
  await page.getByRole("checkbox", { name: "Include in RFQ", exact: true }).check();
  const rfqResponse = page.waitForResponse(response => response.url().endsWith(`${api}/documents/${first.id}/rfq`));
  await page.getByRole("button", { name: /RFQ selected/i }).click();
  const rfqResult = await rfqResponse;
  assert.equal(rfqResult.status(), 200, await rfqResult.text());
  const rfq = await rfqResult.json(); rfqPaths.push(rfq.path);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download RFQ", exact: true }).click();
  assert.match((await download).suggestedFilename(), /RFQ.xlsx$/);
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.getByRole("heading", { name: "Revision history", exact: true }).waitFor();
  await page.getByRole("dialog").getByText("Financial impact", { exact: true }).waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).first().click();
  await page.getByRole("heading", { name: /BOQ & cost estimation/i }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "generated-artifacts/boq-verification/desktop.png" });
  await page.setViewportSize({ width: 402, height: 874 });
  await page.getByRole("heading", { name: /BOQ & cost estimation/i }).scrollIntoViewIfNeeded();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
    "Mobile page must not overflow horizontally");
  await page.screenshot({ path: "generated-artifacts/boq-verification/mobile.png" });
  assert.deepEqual(errors, []);
  console.log("BOQ browser check passed: normal sign-in, real AI CSV upload, review/save, quote matching, quantity authority, snapshots, budget/contingency, stale-edit protection, exports, RFQ download, revision comparison, desktop and mobile.");
} catch (error) {
  if (page) {
    await page.screenshot({ path: "generated-artifacts/boq-verification/failure.png" }).catch(() => {});
    console.error("Browser URL at failure:", new URL(page.url()).pathname);
  }
  throw error;
} finally {
  await browser?.close();
  const docs = await db.select().from(projectBoqDocuments).where(eq(projectBoqDocuments.orgId, id.org));
  for (const doc of docs) {
    if (!doc.sourcePath) continue;
    const location = parseObjectPath(doc.sourcePath);
    await objectStorageClient.bucket(location.bucketName).file(location.objectName).delete({ ignoreNotFound: true });
  }
  for (const objectPath of rfqPaths) {
    const file = await new ObjectStorageService().getObjectEntityFile(objectPath);
    await file.delete({ ignoreNotFound: true });
  }
  if (docs.length) await db.delete(projectBoqRevisions).where(inArray(projectBoqRevisions.documentId, docs.map(doc => doc.id)));
  await db.delete(projectBoqSnapshots).where(eq(projectBoqSnapshots.orgId, id.org));
  await db.delete(projectBoqSettings).where(eq(projectBoqSettings.orgId, id.org));
  await db.delete(projectBoqDocuments).where(eq(projectBoqDocuments.orgId, id.org));
  await db.delete(boq).where(eq(boq.id, id.quoteItem));
  await db.delete(projectVendors).where(eq(projectVendors.id, id.quote));
  await db.delete(vendors).where(eq(vendors.id, id.vendor));
  await db.delete(vendorCategories).where(eq(vendorCategories.id, id.category));
  await db.delete(projects).where(eq(projects.id, id.project));
  await db.delete(userRoles).where(eq(userRoles.userId, id.user));
  await db.execute(sql`DELETE FROM sessions WHERE sess->'passport'->>'user' = ${id.user}`);
  await db.delete(users).where(eq(users.id, id.user));
  await db.delete(organisations).where(eq(organisations.id, id.org));
  await pool.end();
}
