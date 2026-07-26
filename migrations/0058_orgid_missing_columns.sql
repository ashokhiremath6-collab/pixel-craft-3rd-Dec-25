ALTER TABLE works_order_files ADD COLUMN IF NOT EXISTS org_id varchar;
ALTER TABLE meeting_action_items ADD COLUMN IF NOT EXISTS org_id varchar;
