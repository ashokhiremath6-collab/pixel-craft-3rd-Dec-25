import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { runMigrations } from "./migrate";
import { WebhookHandlers } from "./webhookHandlers";
import { db } from "./db";
import { sql } from "drizzle-orm";

const app = express();

// Stripe webhook disabled until billing is configured. See docs/migrations.md for re-enabling.
/*
// Stripe webhook MUST receive the raw body before express.json() parses it.
// This route is intentionally placed before the global json middleware.
app.post(
  '/api/billing/webhook',
  express.raw({ type: 'application/json' }),
  async (req: Request, res: Response) => {
    const sig = req.headers['stripe-signature'];
    if (!sig || typeof sig !== 'string') {
      res.status(400).json({ error: 'Missing stripe-signature header' });
      return;
    }
    try {
      await WebhookHandlers.processWebhook(req.body as Buffer, sig);
      res.json({ received: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Webhook processing failed';
      console.error('[webhook] Error:', message);
      res.status(400).json({ error: message });
    }
  }
);
*/

app.use(express.json({ limit: '100mb' })); // Increased to 100MB to support large file uploads
app.use(express.urlencoded({ extended: false, limit: '100mb' }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api") || path.startsWith("/objects")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  // Run database migrations before starting the server
  try {
    await runMigrations();
  } catch (error) {
    console.error("Failed to run migrations. Exiting...");
    process.exit(1);
  }

  // One-time backfill: assign any remaining null-org vendors to Supriya Vora Designs.
  // Previous migration attempts (0043-0053) missed these rows in production. This runs
  // outside the migration runner so it's not affected by the journal timestamp ordering
  // issue that causes migrations 0039+ to be skipped silently in production.
  // Idempotent: after first run, no rows have org_id = NULL so subsequent runs are no-ops.
  try {
    await db.execute(sql`
      UPDATE vendors
      SET org_id = 'cc05b280-74c7-4e9a-ae92-3d5a50207b07'
      WHERE org_id IS NULL
        AND EXISTS (
          SELECT 1 FROM organisations WHERE id = 'cc05b280-74c7-4e9a-ae92-3d5a50207b07'
        )
    `);
  } catch (err) {
    console.warn("Vendor org backfill skipped:", err);
  }

  // Upgrade Supriya Hiremath Vora Designs to pro plan so catalogue/project limits don't apply.
  // Idempotent — no-op if already on pro.
  try {
    await db.execute(sql`
      UPDATE organisations
      SET plan = 'pro'
      WHERE id = 'cc05b280-74c7-4e9a-ae92-3d5a50207b07'
        AND plan != 'pro'
    `);
  } catch (err) {
    console.warn("Org plan upgrade skipped:", err);
  }

  // One-time backfill: assign any remaining null-org catalogue_items to Vora Designs.
  // 126 items in production were created before org scoping was introduced.
  // Idempotent: no-op once all rows have an org_id.
  try {
    await db.execute(sql`
      UPDATE catalogue_items
      SET org_id = 'cc05b280-74c7-4e9a-ae92-3d5a50207b07'
      WHERE org_id IS NULL
        AND EXISTS (
          SELECT 1 FROM organisations WHERE id = 'cc05b280-74c7-4e9a-ae92-3d5a50207b07'
        )
    `);
  } catch (err) {
    console.warn("Catalogue items org backfill skipped:", err);
  }

  // Backfill null-org activity_log entries in production.
  // Pass 1: derive org from project (most activity has a projectId).
  // Pass 2: for vendor activities without a project, derive from vendors.org_id.
  // Pass 3: any remaining nulls get Vora Designs (everything pre-Coonoor was theirs).
  try {
    await db.execute(sql`
      UPDATE activity_log al
      SET org_id = p.org_id
      FROM projects p
      WHERE al.project_id = p.id
        AND al.org_id IS NULL
        AND p.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE activity_log al
      SET org_id = v.org_id
      FROM vendors v
      WHERE al.org_id IS NULL
        AND al.activity_type IN ('vendor_create','vendor_update','vendor_delete')
        AND (al.metadata->>'vendorId') = v.id
        AND v.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE activity_log
      SET org_id = 'cc05b280-74c7-4e9a-ae92-3d5a50207b07'
      WHERE org_id IS NULL
        AND EXISTS (
          SELECT 1 FROM organisations WHERE id = 'cc05b280-74c7-4e9a-ae92-3d5a50207b07'
        )
    `);
  } catch (err) {
    console.warn("Activity log org backfill skipped:", err);
  }

  // Remove cross-org project_vendor links (vendor.orgId != project.orgId, both non-null).
  // These are data entry errors from before org isolation was enforced.
  try {
    await db.execute(sql`
      DELETE FROM project_vendors pv
      USING vendors v, projects p
      WHERE pv.vendor_id = v.id
        AND pv.project_id = p.id
        AND v.org_id IS NOT NULL
        AND p.org_id IS NOT NULL
        AND v.org_id != p.org_id
    `);
  } catch (err) {
    console.warn("Cross-org project_vendor cleanup skipped:", err);
  }

  // Backfill null-org vendor_invoices rows (set from project's org, then vendor's org as fallback).
  try {
    await db.execute(sql`
      UPDATE vendor_invoices vi
      SET org_id = p.org_id
      FROM projects p
      WHERE vi.project_id = p.id
        AND vi.org_id IS NULL
        AND p.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE vendor_invoices vi
      SET org_id = v.org_id
      FROM vendors v
      WHERE vi.vendor_id = v.id
        AND vi.org_id IS NULL
        AND v.org_id IS NOT NULL
    `);
    // Fix any invoice_create activity_log entries whose org_id doesn't match
    // the invoice's actual org (derived from vendor) — corrects pre-fix mismatch.
    await db.execute(sql`
      UPDATE activity_log al
      SET org_id = v.org_id
      FROM vendor_invoices vi
      JOIN vendors v ON vi.vendor_id = v.id
      WHERE (al.metadata->>'invoiceId') = vi.id
        AND al.activity_type = 'invoice_create'
        AND al.org_id != v.org_id
        AND v.org_id IS NOT NULL
    `);
  } catch (err) {
    console.warn("Vendor invoices org backfill skipped:", err);
  }

  // Backfill null-org works_orders and meeting_minutes rows.
  try {
    await db.execute(sql`
      UPDATE works_orders wo
      SET org_id = p.org_id
      FROM project_vendors pv
      JOIN projects p ON pv.project_id = p.id
      WHERE wo.project_vendor_id = pv.id
        AND wo.org_id IS NULL
        AND p.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE works_orders
      SET org_id = 'cc05b280-74c7-4e9a-ae92-3d5a50207b07'
      WHERE org_id IS NULL
        AND EXISTS (SELECT 1 FROM organisations WHERE id = 'cc05b280-74c7-4e9a-ae92-3d5a50207b07')
    `);
    await db.execute(sql`
      UPDATE meeting_minutes mm
      SET org_id = p.org_id
      FROM projects p
      WHERE mm.project_id = p.id
        AND mm.org_id IS NULL
        AND p.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE meeting_minutes
      SET org_id = 'cc05b280-74c7-4e9a-ae92-3d5a50207b07'
      WHERE org_id IS NULL
        AND EXISTS (SELECT 1 FROM organisations WHERE id = 'cc05b280-74c7-4e9a-ae92-3d5a50207b07')
    `);
  } catch (err) {
    console.warn("Works order / meeting minutes org backfill skipped:", err);
  }

  // Seed any missing vendor categories (safe: skips names that already exist)
  try {
    await db.execute(sql`
      INSERT INTO vendor_categories (id, name, parent_id, is_active)
      SELECT gen_random_uuid(), v.name, NULL, true
      FROM (VALUES
        ('Special Hardware')
      ) AS v(name)
      WHERE NOT EXISTS (
        SELECT 1 FROM vendor_categories vc WHERE vc.name = v.name
      )
    `);
  } catch (err) {
    console.error("Failed to seed vendor categories:", err);
  }

  // Backfill project_vendors that have a NULL or mismatched org_id — always inherit from their project
  try {
    await db.execute(sql`
      UPDATE project_vendors pv
      SET org_id = p.org_id
      FROM projects p
      WHERE pv.project_id = p.id
        AND p.org_id IS NOT NULL
        AND (pv.org_id IS NULL OR pv.org_id != p.org_id)
    `);
  } catch (err) {
    console.error("Failed to backfill project_vendor org_id:", err);
  }

  // Backfill moodboards.org_id from their project's org_id (rows created before multi-tenant)
  try {
    await db.execute(sql`
      UPDATE moodboards mb
      SET org_id = p.org_id
      FROM projects p
      WHERE mb.project_id = p.id
        AND p.org_id IS NOT NULL
        AND mb.org_id IS NULL
    `);
  } catch (err) {
    console.error("Failed to backfill moodboard org_id:", err);
  }

  // Backfill works_orders.org_id via project_vendor → project chain
  try {
    await db.execute(sql`
      UPDATE works_orders wo
      SET org_id = p.org_id
      FROM project_vendors pv
      JOIN projects p ON pv.project_id = p.id
      WHERE wo.project_vendor_id = pv.id
        AND p.org_id IS NOT NULL
        AND wo.org_id IS NULL
    `);
  } catch (err) {
    console.error("Failed to backfill works_order org_id:", err);
  }

  // Backfill meeting_minutes.org_id from their project's org_id (rows created before multi-tenant)
  try {
    await db.execute(sql`
      UPDATE meeting_minutes mm
      SET org_id = p.org_id
      FROM projects p
      WHERE mm.project_id = p.id
        AND p.org_id IS NOT NULL
        AND mm.org_id IS NULL
    `);
  } catch (err) {
    console.error("Failed to backfill meeting minutes org_id:", err);
  }

  // Patch existing works_order activity rows that are missing vendorName/categoryName in metadata.
  // Idempotent: only updates rows where vendorName is absent.
  try {
    await db.execute(sql`
      UPDATE activity_log al
      SET metadata = al.metadata || jsonb_build_object(
        'vendorName',   v.name,
        'categoryName', pv.category
      )
      FROM works_orders wo
      LEFT JOIN project_vendors pv ON pv.id = wo.project_vendor_id
      LEFT JOIN vendors v ON v.id = pv.vendor_id
      WHERE al.activity_type IN ('works_order_create', 'works_order_uploaded')
        AND (al.metadata->>'worksOrderId') = wo.id::text
        AND (al.metadata->>'vendorName') IS NULL
    `);
  } catch (err) {
    console.error("Failed to patch works order activity metadata:", err);
  }

  // Backfill works_order_create activity entries for any works orders
  // that were uploaded before activity logging was wired up.
  // Uses WHERE NOT EXISTS so it is fully idempotent on every restart.
  try {
    await db.execute(sql`
      INSERT INTO activity_log (
        id, user_id, user_name, user_email, project_id, activity_type,
        file_name, file_path, description, metadata, created_at, org_id
      )
      SELECT
        gen_random_uuid(),
        wo.created_by,
        COALESCE(
          NULLIF(TRIM(COALESCE(u.first_name,'') || ' ' || COALESCE(u.last_name,'')), ''),
          u.email
        ),
        COALESCE(u.email, ''),
        p.id,
        'works_order_create',
        wo.order_number || '.pdf',
        '',
        'uploaded works order ' || wo.order_number,
        jsonb_build_object(
          'worksOrderId',    wo.id,
          'orderNumber',     wo.order_number,
          'projectVendorId', wo.project_vendor_id,
          'projectName',     p.project_name,
          'vendorName',      v.name,
          'categoryName',    pv.category,
          'backfilled',      true
        ),
        wo.created_at,
        u.org_id
      FROM works_orders wo
      JOIN users u ON u.id = wo.created_by
      LEFT JOIN project_vendors pv ON pv.id = wo.project_vendor_id
      LEFT JOIN vendors v ON v.id = pv.vendor_id
      LEFT JOIN projects p ON p.id = pv.project_id
      WHERE NOT EXISTS (
        SELECT 1 FROM activity_log al
        WHERE al.activity_type = 'works_order_create'
          AND (al.metadata->>'worksOrderId') = wo.id
      )
    `);
  } catch (err) {
    console.error("Failed to backfill works order activity logs:", err);
  }

  // Ensure Ashok (ashokhiremath6@gmail.com) is linked to Coonoor Projects as admin
  // so the org switcher appears for him. Fully idempotent.
  try {
    await db.execute(sql`
      INSERT INTO user_roles (id, user_id, role, org_id, is_active, assigned_by, created_at)
      SELECT gen_random_uuid(), '46833846', 'admin', '76fe8e5d-a3f2-4832-b75d-db876476e72f', true, '46833846', NOW()
      WHERE NOT EXISTS (
        SELECT 1 FROM user_roles
        WHERE user_id = '46833846' AND org_id = '76fe8e5d-a3f2-4832-b75d-db876476e72f'
      )
    `);
  } catch (err) {
    console.error("Failed to ensure Ashok Coonoor Projects membership:", err);
  }

  // Ensure Sapna (sapna@starc.in) is linked to Coonoor Projects as designer
  // so the org switcher appears for her. Fully idempotent.
  try {
    await db.execute(sql`
      INSERT INTO user_roles (id, user_id, role, org_id, is_active, assigned_by, created_at)
      SELECT gen_random_uuid(), '48688631', 'designer', '76fe8e5d-a3f2-4832-b75d-db876476e72f', true, '46833846', NOW()
      WHERE EXISTS (SELECT 1 FROM users WHERE id = '48688631')
        AND NOT EXISTS (
          SELECT 1 FROM user_roles
          WHERE user_id = '48688631' AND org_id = '76fe8e5d-a3f2-4832-b75d-db876476e72f'
        )
    `);
  } catch (err) {
    console.error("Failed to ensure Sapna Coonoor Projects membership:", err);
  }

  // Add project_id column to vendor_payments if it doesn't exist (production DDL gap)
  try {
    await db.execute(sql`
      ALTER TABLE vendor_payments
      ADD COLUMN IF NOT EXISTS project_id VARCHAR REFERENCES projects(id)
    `);
  } catch (err) {
    console.error("Failed to add project_id column to vendor_payments:", err);
  }

  // Backfill vendor_payments for confirmed payment requests that never got a payment entry.
  // Matches by payment_reference (UTR or PR-{id}) to avoid duplicates.
  try {
    await db.execute(sql`
      INSERT INTO vendor_payments (
        id, vendor_id, payment_date, payment_reference, amount,
        payment_method, notes, created_by, org_id, created_at
      )
      SELECT
        gen_random_uuid(),
        pr.vendor_id,
        COALESCE(pr.client_paid_at::date, pr.confirmed_at::date, CURRENT_DATE),
        COALESCE(pr.client_utr, 'PR-' || UPPER(SUBSTRING(pr.id::text, 1, 8))),
        pr.amount::numeric,
        'bank_transfer',
        'Payment received from client. UTR: ' || COALESCE(pr.client_utr, 'N/A') || '. ' || pr.description,
        COALESCE(pr.confirmed_by, pr.requested_by),
        pr.org_id,
        COALESCE(pr.confirmed_at, NOW())
      FROM payment_requests pr
      WHERE pr.status = 'confirmed'
        AND COALESCE(pr.confirmed_by, pr.requested_by) IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM vendor_payments vp
          WHERE vp.payment_reference = COALESCE(pr.client_utr, 'PR-' || UPPER(SUBSTRING(pr.id::text, 1, 8)))
        )
    `);
  } catch (err) {
    console.error("Failed to backfill vendor_payments for confirmed payment requests:", err);
  }

  // Create project_messages table if it doesn't exist yet.
  // Migration 0055 is skipped in production due to the journal timestamp ordering
  // issue that affects migrations 0039+. This is the established workaround.
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS project_messages (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        project_id VARCHAR NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        org_id VARCHAR,
        author_id VARCHAR NOT NULL REFERENCES users(id),
        content TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS project_messages_project_idx ON project_messages (project_id)
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS project_messages_org_idx ON project_messages (org_id)
    `);
  } catch (err) {
    console.error("Failed to create project_messages table:", err);
  }

  // Add attachment columns to project_messages (production DDL gap for migration 0056)
  try {
    await db.execute(sql`ALTER TABLE project_messages ADD COLUMN IF NOT EXISTS attachment_path TEXT`);
    await db.execute(sql`ALTER TABLE project_messages ADD COLUMN IF NOT EXISTS attachment_name TEXT`);
  } catch (err) {
    console.error("Failed to add attachment columns to project_messages:", err);
  }

  // Add gst_percent to project_vendors — stores the GST percentage for GST-inclusive quote totals
  try {
    await db.execute(sql`ALTER TABLE project_vendors ADD COLUMN IF NOT EXISTS gst_percent NUMERIC(5, 2)`);
  } catch (err) {
    console.error("Failed to add gst_percent to project_vendors:", err);
  }

  // Add notes + next_steps to proposals (migration 0057 — skipped by runner in production)
  try {
    await db.execute(sql`ALTER TABLE proposals ADD COLUMN IF NOT EXISTS notes TEXT`);
    await db.execute(sql`ALTER TABLE proposals ADD COLUMN IF NOT EXISTS next_steps TEXT`);
  } catch (err) {
    console.error("Failed to add notes/next_steps to proposals:", err);
  }

  // Add GPay / payment method columns to vendors (migration 0060)
  try {
    await db.execute(sql`ALTER TABLE vendors ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'bank_transfer'`);
    await db.execute(sql`ALTER TABLE vendors ADD COLUMN IF NOT EXISTS gpay_number TEXT`);
  } catch (err) {
    console.error("Failed to add payment_method/gpay_number to vendors:", err);
  }

  // Add display_name + physical_dimensions to object_assets (migration 0059)
  try {
    await db.execute(sql`ALTER TABLE object_assets ADD COLUMN IF NOT EXISTS display_name TEXT`);
    await db.execute(sql`ALTER TABLE object_assets ADD COLUMN IF NOT EXISTS physical_dimensions TEXT`);
  } catch (err) {
    console.error("Failed to add display_name/physical_dimensions to object_assets:", err);
  }

  // Add name column to catalogue_items (migration 0061)
  try {
    await db.execute(sql`ALTER TABLE catalogue_items ADD COLUMN IF NOT EXISTS "name" TEXT`);
  } catch (err) {
    console.error("Failed to add name to catalogue_items:", err);
  }

  // Create user_project_feature_permissions table (migration 0063).
  // Same idempotent startup safeguard pattern used for all migrations after 0038.
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS user_project_feature_permissions (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        project_id VARCHAR NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        org_id VARCHAR NOT NULL,
        features JSONB,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS unique_user_project_feature_perm
        ON user_project_feature_permissions (user_id, project_id)
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS upfp_org_id_idx
        ON user_project_feature_permissions (org_id)
    `);
    console.log("[startup] user_project_feature_permissions table ensured.");
  } catch (err) {
    console.error("Failed to create user_project_feature_permissions table:", err);
  }

  // Store project access selected before a workspace invitation is accepted.
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS pending_project_invite_assignments (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        invitation_id VARCHAR NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
        project_id VARCHAR NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        org_id VARCHAR NOT NULL,
        features JSONB NOT NULL,
        assigned_by VARCHAR REFERENCES users(id),
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS unique_pending_invite_project
        ON pending_project_invite_assignments (invitation_id, project_id)
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS ppia_org_id_idx
        ON pending_project_invite_assignments (org_id)
    `);
    console.log("[startup] pending_project_invite_assignments table ensured.");
  } catch (err) {
    console.error("Failed to create pending_project_invite_assignments table:", err);
  }

  // Create progress-report tables. The production migration runner can skip
  // migrations after 0038, so keep this idempotent startup safeguard in sync
  // with migration 0062.
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS progress_reports (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        project_id VARCHAR NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        org_id VARCHAR NOT NULL,
        report_date DATE NOT NULL,
        title TEXT NOT NULL,
        overall_status TEXT NOT NULL DEFAULT 'on_track',
        summary TEXT NOT NULL,
        challenges TEXT,
        next_steps TEXT,
        share_with_client BOOLEAN NOT NULL DEFAULT TRUE,
        deletion_pending BOOLEAN NOT NULL DEFAULT FALSE,
        created_by VARCHAR NOT NULL REFERENCES users(id),
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await db.execute(sql`ALTER TABLE progress_reports ADD COLUMN IF NOT EXISTS deletion_pending BOOLEAN NOT NULL DEFAULT FALSE`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS progress_reports_project_idx ON progress_reports(project_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS progress_reports_org_idx ON progress_reports(org_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS progress_reports_date_idx ON progress_reports(report_date)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS progress_reports_deletion_pending_idx ON progress_reports(deletion_pending)`);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS progress_report_attachments (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        report_id VARCHAR NOT NULL REFERENCES progress_reports(id) ON DELETE CASCADE,
        org_id VARCHAR NOT NULL,
        file_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_size NUMERIC NOT NULL,
        uploaded_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS progress_report_attachments_report_idx ON progress_report_attachments(report_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS progress_report_attachments_org_idx ON progress_report_attachments(org_id)`);
  } catch (err) {
    console.error("Failed to create progress report tables:", err);
  }

  // Progress reports are client-facing by definition. Keep legacy rows aligned
  // even if they were created while sharing was optional.
  try {
    await db.execute(sql`UPDATE progress_reports SET share_with_client = TRUE WHERE share_with_client = FALSE`);
  } catch (err) {
    console.warn("Progress report client-sharing backfill skipped:", err);
  }

  // Create project_chat_reads table — tracks who has opened Chat for each project.
  // Used to enforce "badge clears only after 2+ others have read" rule.
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS project_chat_reads (
        project_id VARCHAR NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        user_id    VARCHAR NOT NULL REFERENCES users(id),
        org_id     VARCHAR,
        last_read_at TIMESTAMP NOT NULL DEFAULT NOW(),
        PRIMARY KEY (project_id, user_id)
      )
    `);
  } catch (err) {
    console.error("Failed to create project_chat_reads table:", err);
  }

  // Backfill null org_id on project_vendors, vendor_invoices, and vendor_payments.
  // project_vendors: stamp from the parent project's org_id.
  // vendor_invoices/payments: stamp from the vendor's org_id.
  // Root cause: several write paths never stamped orgId, so rows had org_id = NULL
  // and bled into every org via the OR org_id IS NULL safety-net in query filters.
  try {
    await db.execute(sql`
      UPDATE project_vendors pv
      SET    org_id = p.org_id
      FROM   projects p
      WHERE  pv.project_id = p.id
        AND  pv.org_id IS NULL
        AND  p.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE vendor_invoices vi
      SET    org_id = v.org_id
      FROM   vendors v
      WHERE  vi.vendor_id = v.id
        AND  vi.org_id IS NULL
        AND  v.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE vendor_payments vp
      SET    org_id = v.org_id
      FROM   vendors v
      WHERE  vp.vendor_id = v.id
        AND  vp.org_id IS NULL
        AND  v.org_id IS NOT NULL
    `);
  } catch (err) {
    console.error("Failed to backfill vendor invoice/payment org_ids:", err);
  }

  // Backfill activity_log entries for existing working/concept drawings that were
  // uploaded before the upload-batch endpoint started logging activities.
  try {
    await db.execute(sql`
      INSERT INTO activity_log (id, user_id, user_name, user_email, activity_type, file_name, description, metadata, created_at, org_id)
      SELECT
        gen_random_uuid(),
        COALESCE(dr.uploaded_by, d.created_by),
        COALESCE(
          NULLIF(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), ''),
          u.email,
          'Unknown'
        ),
        COALESCE(u.email, ''),
        'working_drawing_upload',
        dr.file_name,
        'uploaded ' || CASE WHEN d.drawing_type = 'concept' THEN 'concept drawing' ELSE 'working drawing' END || ': ' || d.title,
        jsonb_build_object(
          'drawingId', d.id,
          'projectId', d.project_id,
          'projectName', p.project_name,
          'drawingType', d.drawing_type,
          'backfilled', true
        ),
        dr.uploaded_at,
        d.org_id
      FROM drawings d
      JOIN drawing_revisions dr ON dr.drawing_id = d.id AND dr.revision_letter = 'A'
      JOIN users u ON u.id = COALESCE(dr.uploaded_by, d.created_by)
      JOIN projects p ON p.id = d.project_id
      WHERE d.is_template_placeholder = false
        AND COALESCE(dr.uploaded_by, d.created_by) IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM activity_log al
          WHERE al.activity_type = 'working_drawing_upload'
            AND (al.metadata->>'drawingId') = d.id
        )
    `);
  } catch (err) {
    console.error("Failed to backfill working drawing activity logs:", err);
  }

  // ── Add org_id columns that the migration runner may skip (timestamp ordering bug) ──
  try {
    await db.execute(sql`ALTER TABLE works_order_files ADD COLUMN IF NOT EXISTS org_id varchar`);
    await db.execute(sql`ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS org_id varchar`);
    console.log("[startup] org_id DDL columns ensured.");
  } catch (err) {
    console.warn("[startup] org_id DDL columns skipped:", err);
  }

  // ── Comprehensive orgId backfill: stamp org_id on records that were saved before
  //    routes were fixed to include it. Each UPDATE is idempotent (WHERE org_id IS NULL). ──
  try {
    // Moodboards, floor_plans, tasks, project_vendors, boq, quote_files — derive from project
    await db.execute(sql`
      UPDATE moodboards m SET org_id = p.org_id
      FROM projects p WHERE m.project_id = p.id AND m.org_id IS NULL AND p.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE floor_plans f SET org_id = p.org_id
      FROM projects p WHERE f.project_id = p.id AND f.org_id IS NULL AND p.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE tasks t SET org_id = p.org_id
      FROM projects p WHERE t.project_id = p.id AND t.org_id IS NULL AND p.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE project_vendors pv SET org_id = p.org_id
      FROM projects p WHERE pv.project_id = p.id AND pv.org_id IS NULL AND p.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE boq b SET org_id = pv.org_id
      FROM project_vendors pv WHERE b.project_vendor_id = pv.id AND b.org_id IS NULL AND pv.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE quote_files qf SET org_id = pv.org_id
      FROM project_vendors pv WHERE qf.project_vendor_id = pv.id AND qf.org_id IS NULL AND pv.org_id IS NOT NULL
    `);
    // vendor_contacts — derive from vendor
    await db.execute(sql`
      UPDATE vendor_contacts vc SET org_id = v.org_id
      FROM vendors v WHERE vc.vendor_id = v.id AND vc.org_id IS NULL AND v.org_id IS NOT NULL
    `);
    // specifications, saved_assets, object_assets — derive from uploader's orgId
    await db.execute(sql`
      UPDATE specifications s SET org_id = u.org_id
      FROM users u WHERE s.uploaded_by = u.id AND s.org_id IS NULL AND u.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE saved_assets sa SET org_id = u.org_id
      FROM users u WHERE sa.saved_by = u.id AND sa.org_id IS NULL AND u.org_id IS NOT NULL
    `);
    await db.execute(sql`
      UPDATE object_assets oa SET org_id = u.org_id
      FROM users u WHERE oa.uploaded_by = u.id AND oa.org_id IS NULL AND u.org_id IS NOT NULL
    `);
    // works_order_templates — derive from creator
    await db.execute(sql`
      UPDATE works_order_templates wot SET org_id = u.org_id
      FROM users u WHERE wot.created_by = u.id AND wot.org_id IS NULL AND u.org_id IS NOT NULL
    `);
    // works_order_files — derive from the parent works_order
    await db.execute(sql`
      UPDATE works_order_files wof SET org_id = wo.org_id
      FROM works_orders wo WHERE wof.works_order_id = wo.id AND wof.org_id IS NULL AND wo.org_id IS NOT NULL
    `);
    // meeting_action_items — derive from parent meeting_minutes
    await db.execute(sql`
      UPDATE meeting_action_items mai SET org_id = mm.org_id
      FROM meeting_minutes mm WHERE mai.meeting_minutes_id = mm.id AND mai.org_id IS NULL AND mm.org_id IS NOT NULL
    `);
    // project_clients — derive from project
    await db.execute(sql`
      UPDATE project_clients pc SET org_id = p.org_id
      FROM projects p WHERE pc.project_id = p.id AND pc.org_id IS NULL AND p.org_id IS NOT NULL
    `);
    console.log("[startup] Comprehensive orgId backfill: completed.");
  } catch (err) {
    console.warn("[startup] Comprehensive orgId backfill skipped:", err);
  }

  // ── Backfill project_clients from projects.client_email ───────────────────────
  // Historic projects were created with clientEmail on the project row; the separate
  // project_clients table (used by the portal access-control query) was never
  // populated for them. This idempotent INSERT … ON CONFLICT DO NOTHING bridges
  // the gap so existing clients can access their projects without admin intervention.
  try {
    await db.execute(sql`
      INSERT INTO project_clients (id, project_id, client_email, client_name, role, added_at, org_id)
      SELECT
        gen_random_uuid(),
        p.id,
        lower(trim(p.client_email)),
        p.client_name,
        'client',
        now(),
        p.org_id
      FROM projects p
      WHERE p.client_email IS NOT NULL
        AND trim(p.client_email) <> ''
        AND NOT EXISTS (
          SELECT 1 FROM project_clients pc
          WHERE pc.project_id = p.id
            AND lower(trim(pc.client_email)) = lower(trim(p.client_email))
        )
    `);
    console.log("[startup] project_clients backfill from client_email: completed.");
  } catch (err) {
    console.warn("[startup] project_clients backfill skipped:", err);
  }

  // ── One-time restore: reinstate tasks bulk-completed accidentally on 2026-07-09 ──
  // Those tasks were overdue (past end_date) and were swept up by the
  // "Mark all overdue tasks as completed" bulk-complete button. Restore them to
  // in_progress so they reappear on the Gantt chart and dashboard as overdue.
  try {
    await db.execute(sql`
      UPDATE tasks
      SET status = 'in_progress',
          progress_percentage = NULL,
          updated_at = NOW()
      WHERE status = 'completed'
        AND updated_at >= '2026-07-09 17:20:44'
        AND updated_at <= '2026-07-09 17:20:49'
    `);
    console.log("[startup] Overdue task restore: completed.");
  } catch (err) {
    console.warn("[startup] Overdue task restore skipped:", err);
  }

  // ── Backfill project_id on vendor_payments entries created from payment request confirmations.
  // All historical confirmed payment requests had project_id omitted from the vendorPayments insert.
  // Match by payment_reference = client_utr and copy the project_id across. Idempotent.
  try {
    await db.execute(sql`
      UPDATE vendor_payments vp
      SET project_id = pr.project_id
      FROM payment_requests pr
      WHERE pr.client_utr IS NOT NULL
        AND pr.status = 'confirmed'
        AND pr.project_id IS NOT NULL
        AND vp.payment_reference = pr.client_utr
        AND vp.project_id IS NULL
    `);
    console.log("[startup] vendor_payments project_id backfill: completed.");
  } catch (err) {
    console.warn("[startup] vendor_payments project_id backfill skipped:", err);
  }

  // ── Seed accessories checklist defaults for every org that has none yet ──
  try {
    const { organisations, handoverItems: hi } = await import("@shared/schema");
    const { notInArray } = await import("drizzle-orm");
    // Find orgs that already have at least one handover item
    const orgsWithItems = await db.selectDistinct({ orgId: hi.orgId }).from(hi);
    const excludeIds = orgsWithItems.map((r: any) => r.orgId);
    // Get all orgs (optionally excluding those that already have items)
    let orgsToSeed: { id: string }[];
    if (excludeIds.length > 0) {
      orgsToSeed = await db.select({ id: organisations.id }).from(organisations)
        .where(notInArray(organisations.id, excludeIds));
    } else {
      orgsToSeed = await db.select({ id: organisations.id }).from(organisations);
    }

    if (orgsToSeed.length > 0) {
      const DEFAULTS: { name: string; category: string; quantity: number; unit: string }[] = [
        // Kitchen
        { name: "Pedal dustbin", category: "Kitchen", quantity: 1, unit: "nos" },
        { name: "Sink strainer", category: "Kitchen", quantity: 1, unit: "nos" },
        { name: "Dish drying rack", category: "Kitchen", quantity: 1, unit: "nos" },
        { name: "Liquid soap dispenser", category: "Kitchen", quantity: 1, unit: "nos" },
        { name: "Hand towel holder", category: "Kitchen", quantity: 1, unit: "nos" },
        { name: "Gas lighter", category: "Kitchen", quantity: 1, unit: "nos" },
        // Master Bathroom
        { name: "Toilet brush & holder", category: "Master Bathroom", quantity: 1, unit: "set" },
        { name: "Dustbin", category: "Master Bathroom", quantity: 1, unit: "nos" },
        { name: "Towel rail", category: "Master Bathroom", quantity: 2, unit: "nos" },
        { name: "Soap dispenser", category: "Master Bathroom", quantity: 1, unit: "nos" },
        { name: "Toilet paper holder", category: "Master Bathroom", quantity: 1, unit: "nos" },
        { name: "Robe hook", category: "Master Bathroom", quantity: 2, unit: "nos" },
        { name: "Shower squeegee", category: "Master Bathroom", quantity: 1, unit: "nos" },
        { name: "Bath mat", category: "Master Bathroom", quantity: 1, unit: "nos" },
        { name: "Towel linen (bath & hand towels)", category: "Master Bathroom", quantity: 1, unit: "set" },
        // Other Bathrooms
        { name: "Toilet brush & holder", category: "Other Bathrooms", quantity: 1, unit: "set" },
        { name: "Dustbin", category: "Other Bathrooms", quantity: 1, unit: "nos" },
        { name: "Towel rail", category: "Other Bathrooms", quantity: 1, unit: "nos" },
        { name: "Soap dispenser", category: "Other Bathrooms", quantity: 1, unit: "nos" },
        { name: "Toilet paper holder", category: "Other Bathrooms", quantity: 1, unit: "nos" },
        { name: "Towel linen (bath & hand towels)", category: "Other Bathrooms", quantity: 1, unit: "set" },
        // Bedroom
        { name: "Mattress", category: "Bedroom", quantity: 1, unit: "nos" },
        { name: "Bed linen (bedsheet set)", category: "Bedroom", quantity: 2, unit: "sets" },
        { name: "Wardrobe hangers", category: "Bedroom", quantity: 20, unit: "nos" },
        { name: "Dustbin", category: "Bedroom", quantity: 1, unit: "nos" },
        { name: "Bedside lamp", category: "Bedroom", quantity: 2, unit: "nos" },
        // Living / Dining
        { name: "Doormat", category: "Living / Dining", quantity: 1, unit: "nos" },
        { name: "Dustbin", category: "Living / Dining", quantity: 1, unit: "nos" },
        { name: "Umbrella stand", category: "Living / Dining", quantity: 1, unit: "nos" },
        // General
        { name: "Door stoppers", category: "General", quantity: 1, unit: "set" },
        { name: "Curtain rods & brackets", category: "General", quantity: 1, unit: "set" },
        { name: "Coat hooks", category: "General", quantity: 4, unit: "nos" },
        { name: "Spare light bulbs", category: "General", quantity: 6, unit: "nos" },
        { name: "Extension boards", category: "General", quantity: 2, unit: "nos" },
        { name: "Fire extinguisher", category: "General", quantity: 1, unit: "nos" },
        { name: "First aid kit", category: "General", quantity: 1, unit: "nos" },
        { name: "Toolbox (basic)", category: "General", quantity: 1, unit: "nos" },
        { name: "Step ladder", category: "General", quantity: 1, unit: "nos" },
        { name: "Vacuum cleaner", category: "General", quantity: 1, unit: "nos" },
        { name: "Mop & bucket", category: "General", quantity: 1, unit: "set" },
        { name: "Iron & ironing board", category: "General", quantity: 1, unit: "set" },
      ];

      for (const org of orgsToSeed) {
        const rows = DEFAULTS.map((d, i) => ({
          orgId: org.id,
          name: d.name,
          category: d.category,
          quantity: d.quantity,
          unit: d.unit,
          status: "pending" as const,
          sortOrder: i,
        }));
        await db.insert(hi).values(rows);
      }
      console.log(`[startup] Accessories checklist seeded for ${orgsToSeed.length} org(s).`);
    } else {
      console.log("[startup] Accessories checklist: all orgs already have items, skipping.");
    }
  } catch (err) {
    console.warn("[startup] Accessories checklist seed skipped:", err);
  }

  // ── Backfill linen/towel items for orgs that were seeded before these were added ──
  try {
    const { handoverItems: hi, organisations } = await import("@shared/schema");
    const { eq, and } = await import("drizzle-orm");
    const LINEN_ITEMS: { name: string; category: string; quantity: number; unit: string }[] = [
      { name: "Towel linen (bath & hand towels)", category: "Master Bathroom", quantity: 1, unit: "set" },
      { name: "Towel linen (bath & hand towels)", category: "Other Bathrooms", quantity: 1, unit: "set" },
      { name: "Bed linen (bedsheet set)", category: "Bedroom", quantity: 2, unit: "sets" },
      { name: "Pillow covers", category: "Bedroom", quantity: 4, unit: "nos" },
      { name: "Duvet / blanket", category: "Bedroom", quantity: 1, unit: "nos" },
      { name: "Bath towels", category: "Master Bathroom", quantity: 2, unit: "nos" },
      { name: "Hand towels", category: "Master Bathroom", quantity: 2, unit: "nos" },
      { name: "Bath mat", category: "Master Bathroom", quantity: 1, unit: "nos" },
    ];
    const allOrgs = await db.select({ id: organisations.id }).from(organisations);
    let linenBackfillCount = 0;
    for (const org of allOrgs) {
      for (const item of LINEN_ITEMS) {
        const existing = await db.select({ id: hi.id }).from(hi)
          .where(and(eq(hi.orgId, org.id), eq(hi.name, item.name), eq(hi.category, item.category)))
          .limit(1);
        if (existing.length === 0) {
          await db.insert(hi).values({
            orgId: org.id,
            name: item.name,
            category: item.category,
            quantity: item.quantity,
            unit: item.unit,
            status: "pending",
            sortOrder: 999,
          });
          linenBackfillCount++;
        }
      }
    }
    if (linenBackfillCount > 0) {
      console.log(`[startup] Linen/towel backfill: inserted ${linenBackfillCount} missing item(s) across ${allOrgs.length} org(s).`);
    }
  } catch (err) {
    console.warn("[startup] Linen/towel backfill skipped:", err);
  }

  // One-time: raise Adarsh Aluminium's approved quote to match total invoiced (₹30,88,430)
  // so the invoice-overrun dashboard alert is cleared. The overrun was accepted.
  try {
    await db.execute(sql`
      UPDATE project_vendors
      SET quotation_value = 3088430.00
      WHERE id = '9fd8423b-4879-4243-8256-9d565806131f'
        AND quotation_value < 3088430.00
    `);
    console.log("[startup] Adarsh Aluminium quote value updated.");
  } catch (err) {
    console.warn("[startup] Adarsh Aluminium quote update skipped:", err);
  }

  const server = await registerRoutes(app);

  // Keep the Neon serverless database connection warm to avoid cold-start delays.
  // Neon goes to sleep after ~5 minutes of inactivity; this ping every 4 minutes
  // prevents that, cutting first-query latency from ~1000ms to <50ms.
  setInterval(async () => {
    try {
      await db.execute(sql`SELECT 1`);
    } catch {
      // Silent — a failed ping just means the next real query will be slightly slower
    }
  }, 4 * 60 * 1000);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err.limitExceeded) {
      return res.status(403).json({ error: err.message, limitExceeded: true, current: err.current, limit: err.limit, resource: err.resource });
    }
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";
    res.status(status).json({ message });
    throw err;
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, () => {
    log(`serving on port ${port}`);
  });
})();
