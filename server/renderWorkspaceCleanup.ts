import { pool } from "./db";
import { renderStore } from "./renderWorkspaceStore";
import { objectStorageClient, parseObjectPath } from "./objectStorage";

let running = false;
// Project deletion leaves hidden, durable file metadata. Never delete metadata
// before successful external cleanup: a later pass retries interrupted work.
export async function cleanupDeletedProjectRenders() {
  if (running) return;
  running = true;
  try {
    const documents = (await pool.query("SELECT id FROM render_documents WHERE project_id IS NULL LIMIT 3")).rows;
    for (const document of documents) {
      try {
        for (const file of await renderStore.files(document.id)) {
          for (const resource of Object.values(file.resources)) {
            const { bucketName, objectName } = parseObjectPath(resource.path);
            await objectStorageClient.bucket(bucketName).file(objectName).delete({ ignoreNotFound: true });
          }
        }
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const stillDeleted = (await client.query("SELECT id FROM render_documents WHERE id=$1 AND project_id IS NULL FOR UPDATE", [document.id])).rowCount;
          if (stillDeleted) {
            await client.query("DELETE FROM render_revisions WHERE document_id=$1", [document.id]);
            await client.query("DELETE FROM render_workspace_files WHERE document_id=$1", [document.id]);
            await client.query("DELETE FROM render_documents WHERE id=$1", [document.id]);
          }
          await client.query("COMMIT");
        } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
      } catch (error) { console.error("[render-cleanup] Retryable cleanup failed:", error); }
    }
  } catch (error) { console.error("[render-cleanup] Maintenance unavailable:", error); }
  finally { running = false; }
}
