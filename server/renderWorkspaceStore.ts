import { pool } from "./db";
import type { RenderDocument, RenderRevision, RenderFile, RenderManifest } from "@shared/renderWorkspace";
import { randomUUID } from "node:crypto";

export const RENDER_WORKSPACE_DDL = `
CREATE TABLE IF NOT EXISTS render_documents (
 id varchar PRIMARY KEY, org_id varchar NOT NULL, project_id varchar REFERENCES projects(id) ON DELETE SET NULL,
 name text NOT NULL, mode text NOT NULL, head_id varchar, lock_version integer NOT NULL DEFAULT 0,
 created_by varchar NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS render_documents_project_idx ON render_documents(org_id,project_id);
CREATE TABLE IF NOT EXISTS render_workspace_files (
 id varchar PRIMARY KEY, document_id varchar NOT NULL REFERENCES render_documents(id), descriptor jsonb NOT NULL,
 resources jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS render_revisions (
 id varchar PRIMARY KEY, document_id varchar NOT NULL REFERENCES render_documents(id), parent_id varchar,
 base_version integer NOT NULL, status text NOT NULL, label text NOT NULL, manifest jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS render_revisions_document_idx ON render_revisions(document_id);
CREATE INDEX IF NOT EXISTS render_workspace_files_document_idx ON render_workspace_files(document_id);
DO $$
DECLARE old_fk text;
BEGIN
 SELECT conname INTO old_fk FROM pg_constraint
 WHERE conrelid='render_documents'::regclass AND confrelid='projects'::regclass
 AND contype='f' AND confdeltype <> 'n' LIMIT 1;
 IF old_fk IS NOT NULL THEN
   EXECUTE format('ALTER TABLE render_documents DROP CONSTRAINT %I',old_fk);
   ALTER TABLE render_documents ALTER COLUMN project_id DROP NOT NULL;
   ALTER TABLE render_documents ADD CONSTRAINT render_documents_project_id_fkey
     FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL;
 END IF;
END $$;
`;
export let renderWorkspaceSchemaReady = false;
export async function ensureRenderWorkspaceSchema() {
  await pool.query(RENDER_WORKSPACE_DDL);
  renderWorkspaceSchemaReady = true;
}
export function documentFromRow(row: any): RenderDocument {
  return { id: row.id, projectId: row.project_id, name: row.name, mode: row.mode, headId: row.head_id,
    lockVersion: row.lock_version, createdAt: new Date(row.created_at).toISOString() };
}
export function revisionFromRow(row: any): RenderRevision {
  return { id: row.id, documentId: row.document_id, parentId: row.parent_id, status: row.status,
    label: row.label, manifest: row.manifest, createdAt: new Date(row.created_at).toISOString() };
}
export type StoredResource = { path: string; mime: string; sha256?: string };
export type StoredRenderFile = { id: string; document_id: string; descriptor: RenderFile; resources: Record<string, StoredResource> };
export class RenderConflictError extends Error { status = 409; constructor() { super("This workspace changed in another tab. Reload before saving; your candidate was not applied."); } }
export const renderStore = {
  async list(orgId: string, projectId: string, mode: string) {
    const result = await pool.query("SELECT * FROM render_documents WHERE org_id=$1 AND project_id=$2 AND mode=$3 ORDER BY created_at DESC", [orgId, projectId, mode]);
    return result.rows.map(documentFromRow);
  },
  async create(orgId: string, projectId: string, name: string, mode: string, userId: string) {
    const result = await pool.query("INSERT INTO render_documents(id,org_id,project_id,name,mode,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
      [randomUUID(), orgId, projectId, name, mode, userId]);
    return documentFromRow(result.rows[0]);
  },
  async get(id: string, orgId: string) {
    const result = await pool.query("SELECT * FROM render_documents WHERE id=$1 AND org_id=$2 AND project_id IS NOT NULL", [id, orgId]);
    return result.rows[0] ? documentFromRow(result.rows[0]) : undefined;
  },
  async revisions(documentId: string) {
    const result = await pool.query("SELECT * FROM render_revisions WHERE document_id=$1 ORDER BY created_at,id", [documentId]);
    return result.rows.map(revisionFromRow);
  },
  async files(documentId: string): Promise<StoredRenderFile[]> {
    return (await pool.query("SELECT * FROM render_workspace_files WHERE document_id=$1", [documentId])).rows;
  },
  async file(id: string): Promise<StoredRenderFile | undefined> {
    return (await pool.query("SELECT * FROM render_workspace_files WHERE id=$1", [id])).rows[0];
  },
  async addFile(documentId: string, descriptor: RenderFile, resources: Record<string, StoredResource>) {
    await pool.query("INSERT INTO render_workspace_files(id,document_id,descriptor,resources) VALUES($1,$2,$3,$4)", [descriptor.id, documentId, descriptor, resources]);
  },
  async candidate(document: RenderDocument, manifest: RenderManifest, label: string, expectedVersion: number, parentId: string | null) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const locked = (await client.query("SELECT * FROM render_documents WHERE id=$1 FOR UPDATE", [document.id])).rows[0];
      if (locked.lock_version !== expectedVersion) throw new RenderConflictError();
      if (parentId) {
        const parent = (await client.query("SELECT id FROM render_revisions WHERE id=$1 AND document_id=$2 AND status='accepted'", [parentId, document.id])).rows[0];
        if (!parent) throw new Error("Parent must be an accepted revision in this document.");
      }
      const result = await client.query("INSERT INTO render_revisions(id,document_id,parent_id,base_version,status,label,manifest) VALUES($1,$2,$3,$4,'candidate',$5,$6) RETURNING *",
        [randomUUID(), document.id, parentId, expectedVersion, label, manifest]);
      await client.query("COMMIT");
      return revisionFromRow(result.rows[0]);
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  },
  async apply(document: RenderDocument, revisionId: string, expectedVersion: number, restore: boolean) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const locked = (await client.query("SELECT * FROM render_documents WHERE id=$1 FOR UPDATE", [document.id])).rows[0];
      if (locked.lock_version !== expectedVersion) throw new RenderConflictError();
      const target = (await client.query("SELECT * FROM render_revisions WHERE id=$1 AND document_id=$2 FOR UPDATE", [revisionId, document.id])).rows[0];
      if (!target || (restore ? target.status !== "accepted" : target.status !== "candidate")) throw new Error("Revision cannot be applied.");
      let head = revisionId;
      if (restore) {
        head = randomUUID();
        await client.query("INSERT INTO render_revisions(id,document_id,parent_id,base_version,status,label,manifest) VALUES($1,$2,$3,$4,'accepted',$5,$6)",
          [head, document.id, revisionId, expectedVersion, `Restore: ${target.label}`, target.manifest]);
      } else {
        if (target.base_version !== expectedVersion) throw new RenderConflictError();
        await client.query("UPDATE render_revisions SET status='accepted' WHERE id=$1", [revisionId]);
      }
      const result = await client.query("UPDATE render_documents SET head_id=$2,lock_version=lock_version+1 WHERE id=$1 RETURNING *", [document.id, head]);
      await client.query("COMMIT");
      return documentFromRow(result.rows[0]);
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  },
  async discard(documentId: string, revisionId: string) {
    const result = await pool.query("UPDATE render_revisions SET status='discarded' WHERE id=$1 AND document_id=$2 AND status='candidate' RETURNING id", [revisionId, documentId]);
    if (!result.rowCount) throw new Error("Only a pending candidate can be discarded.");
  },
};
