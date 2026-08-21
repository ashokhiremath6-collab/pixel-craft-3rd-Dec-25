-- Migration 0063: Add user_project_feature_permissions table
-- One row per (user_id, project_id) stores the explicit feature access list for that assignment.
-- NULL features = use role defaults; explicit JSON array = override.
-- org_id is required for proper workspace scoping.

CREATE TABLE IF NOT EXISTS user_project_feature_permissions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id VARCHAR NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  org_id VARCHAR NOT NULL,
  features JSONB,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS unique_user_project_feature_perm
  ON user_project_feature_permissions (user_id, project_id);

CREATE INDEX IF NOT EXISTS upfp_org_id_idx
  ON user_project_feature_permissions (org_id);
