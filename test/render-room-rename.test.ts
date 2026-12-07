import { afterEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { moodboards, projects } from "../shared/schema";

const mock = vi.hoisted(() => ({ transaction: vi.fn() }));
vi.mock("../server/db", () => ({ db: { transaction: mock.transaction } }));
import { renameRenderRoom, renameRenderRoomSchema, RenderRoomNotFound } from "../server/renameRenderRoom";

function fixture(projectExists = true, foundIds = ["first", "second"]) {
  const statements: any[] = [];
  const patches: any[] = [];
  const tx = {
    select: vi.fn(() => ({
      from: (table: unknown) => ({
        where: (query: any) => {
          statements.push(query);
          const rows = table === projects
            ? (projectExists ? [{ id: "project" }] : [])
            : foundIds.map(id => ({ id }));
          const promise = Promise.resolve(rows) as any;
          promise.for = vi.fn().mockResolvedValue(rows);
          return promise;
        },
      }),
    })),
    update: vi.fn((table: unknown) => ({
      set: (patch: any) => {
        patches.push(patch);
        return { where: (query: any) => {
          statements.push(query);
          return { returning: async () => foundIds.map(id => ({ id, name: id.toUpperCase(), ...patch })) };
        } };
      },
    })),
  };
  mock.transaction.mockImplementation((run: any) => run(tx));
  return { tx, statements, patches };
}

const input = () => renameRenderRoomSchema.parse({
  projectId: "project", assetType: "render", ids: ["first", "second"], name: "  Sky Terrace  ",
});
afterEach(() => vi.clearAllMocks());

describe("render room heading rename", () => {
  it("updates only the shared room field on every requested render", async () => {
    const f = fixture();
    const saved = await renameRenderRoom("studio", input());
    expect(f.tx.update).toHaveBeenCalledWith(moodboards);
    expect(f.patches).toEqual([{ roomType: "Sky Terrace" }]);
    expect(saved.map(row => row.name)).toEqual(["FIRST", "SECOND"]);
    expect(saved.every(row => row.roomType === "Sky Terrace")).toBe(true);
    const dialect = new PgDialect();
    const scopes = f.statements.map(query => dialect.sqlToQuery(query));
    expect(scopes[0].params).toEqual(["project", "studio"]);
    expect(scopes[1].params).toEqual(["studio", "project", "render", "first", "second"]);
    expect(scopes[2].params).toEqual(scopes[1].params);
  });
  it("makes no changes if a row belongs to another project, organisation, or asset type", async () => {
    const f = fixture(true, ["first"]);
    await expect(renameRenderRoom("studio", input())).rejects.toBeInstanceOf(RenderRoomNotFound);
    expect(f.tx.update).not.toHaveBeenCalled();
  });
  it("makes no changes if the project is outside the active organisation", async () => {
    const f = fixture(false);
    await expect(renameRenderRoom("studio", input())).rejects.toBeInstanceOf(RenderRoomNotFound);
    expect(f.tx.update).not.toHaveBeenCalled();
  });
  it("rejects empty names, excessively long names and non-render changes", () => {
    for (const patch of [{ name: " " }, { name: "x".repeat(101) }, { assetType: "moodboard" }, { ids: [] }]) {
      expect(renameRenderRoomSchema.safeParse({ ...input(), ...patch }).success).toBe(false);
    }
    expect(renameRenderRoomSchema.parse({ ...input(), ids: ["first", "first"] }).ids).toEqual(["first"]);
  });
});
