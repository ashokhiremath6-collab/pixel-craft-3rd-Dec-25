import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RenderDocumentDetail } from "../shared/renderWorkspace";
const api = vi.hoisted(() => ({ detail: vi.fn(), export: vi.fn() }));
vi.mock("../client/src/lib/renderWorkspaceApi", () => ({ renderWorkspaceApi: api }));
import { acceptedConceptFile, publishAcceptedConcept } from "../client/src/lib/publishAcceptedConcept";

function savedConcept(): RenderDocumentDetail {
  return {
    id: "document", projectId: "project", name: "Concept", mode: "concept", headId: "accepted", lockVersion: 1, createdAt: "today",
    revisions: [{ id: "accepted", documentId: "document", parentId: null, status: "accepted", label: "Accepted", createdAt: "today",
      manifest: { version: 1, mode: "concept", imageFileId: "saved-image", styleId: "modern", styleName: "Modern" } }],
    files: [{ id: "saved-image", name: "Saved concept", kind: "image", format: "image", url: "/saved-original",
      resources: { image: "/saved-original" }, byteSize: 100, triangles: 0, texturePixels: 100 }],
  };
}
beforeEach(() => { vi.clearAllMocks(); api.detail.mockResolvedValue(savedConcept()); api.export.mockResolvedValue({ moodboardId: "published" }); });
describe("accepted concept publication", () => {
  it("uses the saved accepted image, never displayed candidate bytes", async () => {
    await publishAcceptedConcept({ documentId: "document", projectId: "project", revisionId: "accepted", customName: "My room" });
    expect(api.export).toHaveBeenCalledWith("document", "accepted", "saved-image", { customName: "My room", roomType: undefined });
  });
  it("rejects an unaccepted candidate without publishing", async () => {
    const detail = savedConcept(); detail.headId = "candidate"; detail.revisions[0].id = "candidate"; detail.revisions[0].status = "candidate";
    api.detail.mockResolvedValue(detail);
    await expect(publishAcceptedConcept({ documentId: "document", projectId: "project", revisionId: "candidate" })).rejects.toThrow(/Accept the candidate/);
    expect(api.export).not.toHaveBeenCalled();
  });
  it("rejects stale-head and wrong-project publication", () => {
    expect(() => acceptedConceptFile(savedConcept(), "old-head", "project")).toThrow();
    expect(() => acceptedConceptFile(savedConcept(), "accepted", "different-project")).toThrow();
  });
});
