CREATE TABLE IF NOT EXISTS render_documents (
 id varchar PRIMARY KEY, org_id varchar NOT NULL, project_id varchar REFERENCES projects(id) ON DELETE SET NULL,
 name text NOT NULL, mode text NOT NULL, head_id varchar, lock_version integer NOT NULL DEFAULT 0,
 created_by varchar NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS render_documents_project_idx ON render_documents(org_id,project_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS render_workspace_files (
 id varchar PRIMARY KEY, document_id varchar NOT NULL REFERENCES render_documents(id), descriptor jsonb NOT NULL,
 resources jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS render_revisions (
 id varchar PRIMARY KEY, document_id varchar NOT NULL REFERENCES render_documents(id), parent_id varchar,
 base_version integer NOT NULL, status text NOT NULL, label text NOT NULL, manifest jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now());
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS render_revisions_document_idx ON render_revisions(document_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS render_workspace_files_document_idx ON render_workspace_files(document_id);
