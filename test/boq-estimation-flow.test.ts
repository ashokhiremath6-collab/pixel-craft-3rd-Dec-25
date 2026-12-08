import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import ExcelJS from "exceljs";

const fixture = vi.hoisted(() => ({
  orgs: [] as string[], projectIds: [] as string[], files: new Map<string, Buffer>(),
}));
vi.mock("../server/localAuth", () => ({
  requireAuth(req: any, res: any, next: any) {
    if (!req.headers["x-test-org"]) return res.status(401).end();
    req.orgId = req.headers["x-test-org"];
    req.user = { id: "boq-test-author", firstName: "BOQ", lastName: "Tester" };
    req.session = session;
    next();
  },
}));
const session: any = {};
vi.mock("../server/projectFeatureAccess", () => ({
  getEffectiveFeatureContext: async (req: any) => ({
    role: req.headers["x-test-role"] ?? "admin",
    enabled: req.headers["x-test-feature"] !== "denied",
    accessibleProjectIds: new Set([fixture.projectIds[fixture.orgs.indexOf(req.orgId)]]),
  }),
  hasFeatureOnProject: (context: any, _projectId: any, _feature: any) => context.enabled,
}));
vi.mock("../server/boqEstimation/extraction", async () => {
  const { boqLineSchema } = await import("../shared/boqEstimation");
  return { extractBoqDocument: async () => ({
    warnings: ["Review extracted quantities."],
    items: [boqLineSchema.parse({
      id: "line-one", itemNumber: "1", description: "Oak cabinet", specifications: "Oak 18mm",
      quantity: 10, unit: "each", designerRate: 100, gstPercent: 18, rateSource: "designer",
    })],
  }) };
});
vi.mock("../server/objectStorage", async () => {
  const { Readable } = await import("node:stream");
  return {
    ObjectStorageService: class { getPrivateObjectDir() { return "/test-bucket/private"; } },
    parseObjectPath: (value: string) => {
      const [bucketName, ...rest] = value.replace(/^\//, "").split("/");
      return { bucketName, objectName: rest.join("/") };
    },
    objectStorageClient: {
      bucket: (bucket: string) => ({
        file: (key: string) => ({
          save: async (bytes: Buffer) => { fixture.files.set(`${bucket}/${key}`, bytes); },
          delete: async () => { fixture.files.delete(`${bucket}/${key}`); },
          createReadStream: () => Readable.from(fixture.files.get(`${bucket}/${key}`) ?? Buffer.alloc(0)),
        }),
      }),
    },
  };
});

import { db, pool } from "../server/db";
import { registerBoqEstimationRoutes } from "../server/boqEstimation/routes";
import { projects, vendors, vendorCategories, projectVendors, quoteFiles, activityLog, boq,
  projectBoqDocuments, projectBoqRevisions, projectBoqSettings, projectBoqSnapshots } from "../shared/schema";

const integration = process.env.RUN_BOQ_INTEGRATION === "1" ? describe : describe.skip;
integration("BOQ upload-to-estimate workflow with a real development database", () => {
  const app = express();
  app.use(express.json());
  registerBoqEstimationRoutes(app, async (bytes, name) => {
    fixture.files.set(`rfq/${name}`, bytes); return `/test-bucket/rfq/${name}`;
  }, async () => {});
  const ids = { category: randomUUID(), vendor: randomUUID(), quote: randomUUID(), quoteItem: randomUUID() };
  const headers = () => ({ "x-test-org": fixture.orgs[0] });
  const base = () => `/api/boq-estimation/projects/${fixture.projectIds[0]}`;
  beforeAll(async () => {
    fixture.orgs.push(`boq-test-${randomUUID()}`, `boq-test-${randomUUID()}`);
    fixture.projectIds.push(randomUUID(), randomUUID());
    await db.insert(projects).values(fixture.orgs.map((orgId, index) => ({
      id: fixture.projectIds[index], orgId, projectName: "BOQ test project", clientName: "Test fixture", startDate: "2026-12-07",
    })));
    await db.insert(vendorCategories).values({ id: ids.category, orgId: fixture.orgs[0], name: "BOQ test category" });
    await db.insert(vendors).values({
      id: ids.vendor, orgId: fixture.orgs[0], name: "BOQ fixture vendor", categoryId: ids.category,
      contactPerson: "Test contact", phone: "0000000000", email: "boq-fixture@example.invalid",
    });
    await db.insert(projectVendors).values({
      id: ids.quote, orgId: fixture.orgs[0], projectId: fixture.projectIds[0], vendorId: ids.vendor,
      quotationName: "Fixture quote", quotationValue: "400", gstPercent: "18",
    });
    await db.insert(boq).values({
      id: ids.quoteItem, orgId: fixture.orgs[0], projectVendorId: ids.quote,
      itemDescription: "Oak cabinet", specifications: "Oak 18mm", itemCode: "1",
      quantity: "5", unit: "each", unitRate: "80", totalAmount: "400",
    });
  }, 30000);
  afterAll(async () => {
    if (!fixture.orgs.length) return;
    const docs = await db.select({ id: projectBoqDocuments.id }).from(projectBoqDocuments)
      .where(inArray(projectBoqDocuments.orgId, fixture.orgs));
    if (docs.length) await db.delete(projectBoqRevisions).where(inArray(projectBoqRevisions.documentId, docs.map(doc => doc.id)));
    await db.delete(projectBoqSnapshots).where(inArray(projectBoqSnapshots.orgId, fixture.orgs));
    await db.delete(projectBoqSettings).where(inArray(projectBoqSettings.orgId, fixture.orgs));
    await db.delete(projectBoqDocuments).where(inArray(projectBoqDocuments.orgId, fixture.orgs));
    await db.delete(activityLog).where(inArray(activityLog.orgId, fixture.orgs));
    await db.delete(quoteFiles).where(inArray(quoteFiles.orgId, fixture.orgs));
    await db.delete(boq).where(eq(boq.id, ids.quoteItem));
    await db.delete(projectVendors).where(inArray(projectVendors.orgId, fixture.orgs));
    await db.delete(vendors).where(inArray(vendors.orgId, fixture.orgs));
    await db.delete(vendorCategories).where(inArray(vendorCategories.orgId, fixture.orgs));
    await db.delete(vendorCategories).where(eq(vendorCategories.id, ids.category));
    await db.delete(projects).where(inArray(projects.id, fixture.projectIds));
    await pool.end();
  }, 30000);
  it("blocks unauthenticated, portal-role, unassigned-project and foreign-organisation access", async () => {
    expect((await request(app).get(base())).status).toBe(401);
    expect((await request(app).get(base()).set({ ...headers(), "x-test-role": "client" })).status).toBe(403);
    expect((await request(app).get(base()).set({ ...headers(), "x-test-role": "external_agency" })).status).toBe(403);
    expect((await request(app).get(base()).set({ ...headers(), "x-test-feature": "denied" })).status).toBe(403);
    const foreign = await request(app).get(`/api/boq-estimation/projects/${fixture.projectIds[1]}`).set(headers());
    expect(foreign.status).toBe(403);
  });
  it("reviews an upload, maps a quote, preserves quantities, snapshots estimates, revises and exports", async () => {
    const source = Buffer.from("Item,Description,Quantity,Unit,Estimate\n1,Oak cabinet,10,each,100\n");
    const uploaded = await request(app).post(`${base()}/upload`).set(headers()).attach("file", source, "BOQ.csv");
    expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(200);
    const initial = {
      number: "boq-qa-01", title: "Reviewed BOQ", status: "review", categoryId: ids.category,
      sourceToken: uploaded.body.sourceToken, items: uploaded.body.items,
    };
    const created = await request(app).post(`${base()}/documents`).set(headers()).send(initial);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const documentId = created.body.id;
    expect(created.body.currentRevision).toBe(1);
    expect(created.body.number).toBe("BOQ-QA-01");
    const original = await request(app).get(`${base()}/documents/${documentId}/source`).set(headers());
    expect(original.status).toBe(200);
    expect(original.text ?? original.body.toString()).toContain("Oak cabinet");
    const workspace = (await request(app).get(base()).set(headers())).body;
    expect(workspace.summary.total).toBe(1180);
    expect(workspace.suggestedMatches).toEqual(expect.arrayContaining([
      expect.objectContaining({ documentId, quoteId: ids.quote }),
    ]));
    const matched = await request(app).post(`${base()}/documents/${documentId}/matches`).set(headers()).send({ quoteIds: [ids.quote] });
    expect(matched.status).toBe(200);
    expect(matched.body.proposals[0].quote.technicallyCompliant).toBe(false);
    expect(matched.body.proposals[0].warnings.join(" ")).toContain("Quantity differs");
    const candidate = { ...matched.body.proposals[0].quote, technicallyCompliant: true, differencesAccepted: true };
    const revisedInput = {
      ...created.body.current.payload, id: documentId, expectedRevision: 1,
      items: [{ ...created.body.current.payload.items[0], quotes: [candidate], rateSource: "lowest" }],
    };
    const mapped = await request(app).post(`${base()}/documents`).set(headers()).send(revisedInput);
    expect(mapped.status, JSON.stringify(mapped.body)).toBe(201);
    expect(mapped.body.current.payload.items[0].quantity).toBe(10);
    expect((await db.select().from(boq).where(eq(boq.id, ids.quoteItem)))[0].quantity).toBe("5.00");
    const secondWorkspace = (await request(app).get(base()).set(headers())).body;
    expect(secondWorkspace.summary.total).toBe(944);
    expect(secondWorkspace.summary.designerEstimate).toBe(1180);
    const snapshot = await request(app).post(`${base()}/snapshots`).set(headers()).send({
      title: "Approved estimate", expectedSettingsVersion: 0, expectedRevisions: { [documentId]: 2 },
    });
    expect(snapshot.status).toBe(201);
    expect(snapshot.body.payload.summary.total).toBe(944);
    expect((await request(app).post(`${base()}/documents`).set(headers()).send(revisedInput)).status).toBe(409);
    const edited = await request(app).post(`${base()}/documents`).set(headers()).send({
      ...revisedInput, expectedRevision: 2, items: [{ ...revisedInput.items[0], quantity: 12 }],
    });
    expect(edited.status, JSON.stringify(edited.body)).toBe(201);
    const thirdWorkspace = (await request(app).get(base()).set(headers())).body;
    expect(thirdWorkspace.summary.total).toBe(1132.8);
    expect(thirdWorkspace.summary.designerEstimate).toBe(1180);
    expect(thirdWorkspace.snapshots[0].payload.summary.total).toBe(944);
    expect((await request(app).post(`${base()}/snapshots`).set(headers()).send({
      title: "Stale review", expectedSettingsVersion: 0, expectedRevisions: { [documentId]: 2 },
    })).status).toBe(409);
    const history = await request(app).get(`${base()}/documents/${documentId}/revisions`).set(headers());
    expect(history.body).toHaveLength(3);
    expect(history.body[0].payload.items[0].quantity).toBe(10);
    expect(history.body[2].payload.items[0].quantity).toBe(12);
    const rfq = await request(app).post(`${base()}/documents/${documentId}/rfq`).set(headers()).send({ itemIds: ["line-one"] });
    expect(rfq.status).toBe(200);
    const unpriced = new ExcelJS.Workbook();
    await unpriced.xlsx.load(fixture.files.get(`rfq/${rfq.body.name}`)! as any);
    expect(unpriced.worksheets).toHaveLength(1);
    expect(JSON.stringify(unpriced.worksheets[0].getRow(1).values)).not.toMatch(/rate|budget|gst/i);
    const pdf = await request(app).get(`${base()}/export?format=pdf&mode=consolidated`).set(headers());
    expect(pdf.status).toBe(200);
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe("%PDF-");
    const oldSource = await request(app).post(`/api/boq-estimation/projects/${fixture.projectIds[1]}/documents`)
      .set({ "x-test-org": fixture.orgs[1] }).send(initial);
    expect(oldSource.status).toBe(400);

    // Inline category + subcategory creation (and case-insensitive deduplication)
    const createdCat = await request(app).post(`${base()}/categories`).set(headers()).send({ name: "Bespoke Joinery" });
    expect(createdCat.status).toBe(201);
    expect(createdCat.body.name).toBe("Bespoke Joinery");
    const dupCat = await request(app).post(`${base()}/categories`).set(headers()).send({ name: "bespoke joinery" });
    expect(dupCat.status).toBe(201);
    expect(dupCat.body.id).toBe(createdCat.body.id);

    const createdSub = await request(app).post(`${base()}/categories`).set(headers()).send({
      name: "Walk-in Wardrobes",
      parentId: createdCat.body.id,
    });
    expect(createdSub.status).toBe(201);
    expect(createdSub.body.parentId).toBe(createdCat.body.id);

    // Custom status and custom costType save cleanly on a BOQ document
    const customSaved = await request(app).post(`${base()}/documents`).set(headers()).send({
      number: "BOQ-CUSTOM-01",
      title: "Custom Classified BOQ",
      status: "Client review",
      categoryId: createdCat.body.id,
      subcategoryId: createdSub.body.id,
      items: [{
        id: "custom-line-1",
        description: "Wardrobe shutter",
        quantity: 2,
        unit: "each",
        costType: "Finishing",
        categoryId: createdCat.body.id,
        subcategoryId: createdSub.body.id,
        designerRate: 5000,
        rateSource: "designer",
        gstPercent: 18,
      }],
    });
    expect(customSaved.status, JSON.stringify(customSaved.body)).toBe(201);
    expect(customSaved.body.status).toBe("Client review");
    expect(customSaved.body.current.payload.items[0].costType).toBe("Finishing");

    // Step 2 tendering: link vendor to BOQ, record Rev 0 + Rev 1 immutable quotes with file, select Rev 1 for Project Cost
    const linked = await request(app).post(`${base()}/documents/${documentId}/vendors`).set(headers()).send({ vendorId: ids.vendor });
    expect(linked.status).toBe(201);

    const rev0 = await request(app)
      .post(`${base()}/documents/${documentId}/quotes`)
      .set(headers())
      .field("vendorId", ids.vendor)
      .field("quotedAmount", "500000")
      .field("gstPercent", "18")
      .field("notes", "Initial submission")
      .attach("file", Buffer.from("%PDF-1.4 rev0"), "vendor-rev0.pdf");
    expect(rev0.status, JSON.stringify(rev0.body)).toBe(201);
    expect(rev0.body.revisionNumber).toBe(0);
    expect(rev0.body.file?.id).toBeTruthy();

    const rev1 = await request(app)
      .post(`${base()}/documents/${documentId}/quotes`)
      .set(headers())
      .field("vendorId", ids.vendor)
      .field("quotedAmount", "460000")
      .field("gstPercent", "18")
      .field("notes", "Post-negotiation discount")
      .attach("file", Buffer.from("%PDF-1.4 rev1"), "vendor-rev1.pdf");
    expect(rev1.status, JSON.stringify(rev1.body)).toBe(201);
    expect(rev1.body.revisionNumber).toBe(1);
    expect(rev1.body.projectVendor.id).not.toBe(rev0.body.projectVendor.id);
    expect(rev1.body.projectVendor.isNegotiated).toBe(true);

    // Download quote file (allowed for same org, denied for other org)
    const downloadOk = await request(app).get(`${base()}/quote-files/${rev0.body.file.id}/download`).set(headers());
    expect(downloadOk.status).toBe(200);
    const downloadOtherOrg = await request(app)
      .get(`/api/boq-estimation/projects/${fixture.projectIds[1]}/quote-files/${rev0.body.file.id}/download`)
      .set({ "x-test-org": fixture.orgs[1] });
    expect(downloadOtherOrg.status).toBe(404);

    // Select Rev 0 then switch selection to Rev 1 — only Rev 1 stays Selected so Project Cost never double-counts
    const sel0 = await request(app).post(`${base()}/documents/${documentId}/select-quote`).set(headers()).send({
      projectVendorId: rev0.body.projectVendor.id, selected: true,
    });
    expect(sel0.status).toBe(200);
    expect(sel0.body.status).toBe("Selected");

    const sel1 = await request(app).post(`${base()}/documents/${documentId}/select-quote`).set(headers()).send({
      projectVendorId: rev1.body.projectVendor.id, selected: true,
    });
    expect(sel1.status).toBe(200);
    expect(sel1.body.status).toBe("Selected");

    const tenderedWorkspace = (await request(app).get(base()).set(headers())).body;
    const docTender = tenderedWorkspace.tenders[documentId];
    expect(docTender.invitedCount).toBe(1);
    expect(docTender.quotedVendorCount).toBe(1);
    expect(docTender.lowestLatestAmount).toBe(460000);
    expect(docTender.selectedProjectVendorId).toBe(rev1.body.projectVendor.id);
    expect(docTender.vendors[0].revisions).toHaveLength(2);
    expect(docTender.vendors[0].revisions[0].status).toBe("Quoted");
    expect(docTender.vendors[0].revisions[1].status).toBe("Selected");
  }, 60000);
});
