import { describe, expect, it } from "vitest";
import { resolveClientPortalProjectId } from "../client/src/lib/clientPortalSelection";

describe("client portal project selection", () => {
  it("keeps a selected project that the client can still access", () => {
    expect(resolveClientPortalProjectId("project-b", ["project-a", "project-b"]))
      .toBe("project-b");
  });

  it("falls back to an accessible project when the saved project is stale", () => {
    expect(resolveClientPortalProjectId("old-project", ["project-a", "project-b"]))
      .toBe("project-a");
  });

  it("returns no selection when the client has no accessible projects", () => {
    expect(resolveClientPortalProjectId("old-project", [])).toBe("");
  });
});