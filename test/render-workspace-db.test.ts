import { describe, it, expect } from "vitest";
import { measuredScene } from "./fixtures/renderFixtures";
// Deliberately opt-in: default CI must not need live credentials. This test uses
// only a disposable render document, never edits the selected project/user.
describe.skipIf(process.env.RUN_RENDER_DB_TESTS !== "1")("durable render revision database integration", () => {
  it("reloads originals, serializes acceptance, rejects stale writes and restores as a branch", async () => {
    const { pool } = await import("../server/db");
    const { renderStore, ensureRenderWorkspaceSchema } = await import("../server/renderWorkspaceStore");
    await ensureRenderWorkspaceSchema();
    const project = (await pool.query("SELECT id,org_id FROM projects WHERE org_id IS NOT NULL LIMIT 1")).rows[0];
    if (!project) throw new Error("A development project is required for the isolated render test.");
    const document = await renderStore.create(project.org_id, project.id, "Disposable measured-render regression", "scene", "render-fixture");
    try {
      const scene = measuredScene();
      const candidate = await renderStore.candidate(document, scene, "Original model", 0, null);
      expect(candidate.status).toBe("candidate");
      const first = await renderStore.apply(document, candidate.id, 0, false);
      expect(first.lockVersion).toBe(1);
      const edited = measuredScene(); edited.camera.position = [10, 4, 8];
      const a = await renderStore.candidate(first, edited, "New camera A", 1, first.headId);
      const b = await renderStore.candidate(first, edited, "New camera B", 1, first.headId);
      const simultaneous = await Promise.allSettled([renderStore.apply(first, a.id, 1, false), renderStore.apply(first, b.id, 1, false)]);
      expect(simultaneous.filter(result => result.status === "fulfilled")).toHaveLength(1);
      expect(simultaneous.filter(result => result.status === "rejected")).toHaveLength(1);
      const fresh = (await renderStore.get(document.id, project.org_id))!;
      expect(fresh.lockVersion).toBe(2);
      await expect(renderStore.candidate(first, edited, "Stale tab", 1, first.headId)).rejects.toThrow(/another tab/);
      const restored = await renderStore.apply(fresh, candidate.id, 2, true);
      expect(restored.headId).not.toBe(candidate.id); expect(restored.lockVersion).toBe(3);
      const history = await renderStore.revisions(document.id);
      const original = history.find(revision => revision.id === candidate.id)!;
      const restore = history.find(revision => revision.id === restored.headId)!;
      expect(original.manifest).toEqual(scene);
      expect(restore.manifest).toEqual(scene); expect(restore.parentId).toBe(candidate.id);
      await expect(renderStore.discard(document.id, candidate.id)).rejects.toThrow(/pending candidate/);
      const pending = await renderStore.candidate(restored, edited, "Discard this", 3, restored.headId);
      await renderStore.discard(document.id, pending.id);
      expect((await renderStore.get(document.id, project.org_id))!.headId).toBe(restored.headId);
      expect(await renderStore.get(document.id, "unrelated-workspace")).toBeUndefined();
    } finally {
      await pool.query("DELETE FROM render_revisions WHERE document_id=$1", [document.id]);
      await pool.query("DELETE FROM render_workspace_files WHERE document_id=$1", [document.id]);
      await pool.query("DELETE FROM render_documents WHERE id=$1", [document.id]);
      await pool.end();
    }
  }, 30000);
});
