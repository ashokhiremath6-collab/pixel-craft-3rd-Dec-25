-- Migration 0064: Persist project feature access selected before invite acceptance.

CREATE TABLE IF NOT EXISTS pending_project_invite_assignments (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id VARCHAR NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  project_id VARCHAR NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  org_id VARCHAR NOT NULL,
  features JSONB NOT NULL,
  assigned_by VARCHAR REFERENCES users(id),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS unique_pending_invite_project
  ON pending_project_invite_assignments (invitation_id, project_id);

CREATE INDEX IF NOT EXISTS ppia_org_id_idx
  ON pending_project_invite_assignments (org_id);