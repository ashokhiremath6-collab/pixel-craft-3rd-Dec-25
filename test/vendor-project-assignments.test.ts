import { afterEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { vendors, projects, projectVendors, vendorCategories } from "../shared/schema";

const mock = vi.hoisted(() => ({ transaction: vi.fn() }));
vi.mock("../server/db", () => ({ db: { transaction: mock.transaction } }));
import { updateVendorWithProjects } from "../server/vendorProjectAssignments";

function transactionFixture() {
  const vendor = { id: "vendor", orgId: "studio", name: "Existing vendor", categoryId: "category" };
  const links = [{ projectId: "first", vendorId: vendor.id }];
  const statements: Array<{ table: unknown; query: any }> = [];
  const tx = {
    select: vi.fn(() => ({
      from: (table: unknown) => ({
        where: (query: any) => {
          statements.push({ table, query });
          let rows: any[] = [];
          if (table === vendors) rows = [vendor];
          if (table === vendorCategories) rows = [{ id: "category" }];
          if (table === projects) rows = [{ id: "first" }, { id: "second" }];
          if (table === projectVendors) rows = links;
          const result = Promise.resolve(rows) as any;
          result.for = vi.fn().mockResolvedValue(rows);
          return result;
        },
      }),
    })),
    update: vi.fn((table: unknown) => ({
      set: (patch: any) => ({
        where: (_query: any) => ({
          returning: async () => [{ ...vendor, ...patch }],
        }),
      }),
    })),
    insert: vi.fn((_table: unknown) => ({
      values: vi.fn(async (rows: any[]) => { links.push(...rows); }),
    })),
  };
  mock.transaction.mockImplementation((run: any) => run(tx));
  return { tx, vendor, links, statements };
}
afterEach(() => vi.clearAllMocks());

describe("vendor multi-project assignment saves", () => {
  it("adds missing projects without rewriting existing quotes or duplicating links", async () => {
    const fixture = transactionFixture();
    const saved = await updateVendorWithProjects("vendor", "studio", { name: "Updated vendor" }, ["first", "second", "second"]);
    expect(saved.name).toBe("Updated vendor");
    expect(fixture.links.map(link => link.projectId)).toEqual(["first", "second"]);
    expect(fixture.tx.update).toHaveBeenCalledTimes(1);
    expect(fixture.tx.update).toHaveBeenCalledWith(vendors);
    expect(fixture.tx.insert).toHaveBeenCalledWith(projectVendors);
    await updateVendorWithProjects("vendor", "studio", {}, ["first", "second"]);
    expect(fixture.tx.insert).toHaveBeenCalledTimes(1);
    expect(fixture.links).toHaveLength(2);
  });
  it("keeps existing project links when no new project is selected", async () => {
    const fixture = transactionFixture();
    await updateVendorWithProjects("vendor", "studio", { name: "Updated" }, []);
    expect(fixture.links.map(link => link.projectId)).toEqual(["first"]);
    expect(fixture.tx.insert).not.toHaveBeenCalled();
  });
  it("checks vendor and project workspace ownership before writing", async () => {
    const fixture = transactionFixture();
    await expect(updateVendorWithProjects("vendor", "studio", { name: "Updated" }, ["foreign"]))
      .rejects.toMatchObject({ status: 403 });
    expect(fixture.tx.update).not.toHaveBeenCalled();
    expect(fixture.tx.insert).not.toHaveBeenCalled();
    const dialect = new PgDialect();
    for (const table of [vendors, projects]) {
      const statement = fixture.statements.find(statement => statement.table === table)!;
      const sql = dialect.sqlToQuery(statement.query);
      expect(sql.sql).toContain('"org_id" =');
      expect(sql.params).toContain("studio");
    }
  });
  it("rejects a vendor outside the active workspace without saving anything", async () => {
    const fixture = transactionFixture();
    fixture.tx.select.mockReturnValueOnce({
      from: () => ({ where: () => ({ for: async () => [] }) }),
    } as any);
    await expect(updateVendorWithProjects("foreign-vendor", "studio", { name: "Updated" }, []))
      .rejects.toMatchObject({ status: 404 });
    expect(fixture.tx.update).not.toHaveBeenCalled();
  });
  it("keeps the vendor and project writes in one failing transaction", async () => {
    const fixture = transactionFixture();
    fixture.tx.insert.mockImplementationOnce(() => ({
      values: async () => { throw new Error("link failed"); },
    }) as any);
    await expect(updateVendorWithProjects("vendor", "studio", { name: "Updated" }, ["first", "second"]))
      .rejects.toThrow("link failed");
    expect(mock.transaction).toHaveBeenCalledTimes(1);
  });
});
