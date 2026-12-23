-- 020_replacement_approval_admin_qc.up.sql
-- 1. Ensure replacement JSONB column & partial index for fast Form C replacement notifications/queues
-- 2. Grant inspection.approve permission to Admin QC (alongside Supervisor & Super Admin)

ALTER TABLE inspection_lines ADD COLUMN IF NOT EXISTS replacement JSONB;

CREATE INDEX IF NOT EXISTS inspection_lines_replacement_req_idx
  ON inspection_lines(batch_id)
  WHERE (replacement->>'requested') = 'true';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key = 'inspection.approve'
WHERE lower(r.name) = 'admin qc' AND r.is_system = true
ON CONFLICT DO NOTHING;
