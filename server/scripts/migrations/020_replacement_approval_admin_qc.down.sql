-- 020_replacement_approval_admin_qc.down.sql
DROP INDEX IF EXISTS inspection_lines_replacement_req_idx;

DELETE FROM role_permissions rp
USING roles r, permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND lower(r.name) = 'admin qc'
  AND r.is_system = true
  AND p.key = 'inspection.approve';
