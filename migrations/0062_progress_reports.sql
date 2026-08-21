CREATE TABLE "progress_reports" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" varchar NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "org_id" varchar NOT NULL,
  "report_date" date NOT NULL,
  "title" text NOT NULL,
  "overall_status" text NOT NULL DEFAULT 'on_track',
  "summary" text NOT NULL,
  "challenges" text,
  "next_steps" text,
  "share_with_client" boolean NOT NULL DEFAULT false,
  "deletion_pending" boolean NOT NULL DEFAULT false,
  "created_by" varchar NOT NULL REFERENCES "users"("id"),
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX "progress_reports_project_idx" ON "progress_reports" ("project_id");
CREATE INDEX "progress_reports_org_idx" ON "progress_reports" ("org_id");
CREATE INDEX "progress_reports_date_idx" ON "progress_reports" ("report_date");
CREATE INDEX "progress_reports_deletion_pending_idx" ON "progress_reports" ("deletion_pending");

CREATE TABLE "progress_report_attachments" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "report_id" varchar NOT NULL REFERENCES "progress_reports"("id") ON DELETE CASCADE,
  "org_id" varchar NOT NULL,
  "file_name" text NOT NULL,
  "file_path" text NOT NULL,
  "mime_type" text NOT NULL,
  "file_size" numeric NOT NULL,
  "uploaded_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX "progress_report_attachments_report_idx" ON "progress_report_attachments" ("report_id");
CREATE INDEX "progress_report_attachments_org_idx" ON "progress_report_attachments" ("org_id");