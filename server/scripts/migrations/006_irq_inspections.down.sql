-- Refuse destructive rollback when inspection records exist (enforced in inspectionsMigration.ts)
UPDATE menu_registry SET is_available = false WHERE key IN ('inspection.form', 'inspection.history');

DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE key = 'inspection.approve');

DELETE FROM role_permissions
WHERE role_id IN (SELECT id FROM roles WHERE lower(name) = 'supervisor')
  AND permission_id IN (SELECT id FROM permissions WHERE key = 'inspection.delete');

DELETE FROM permissions WHERE key = 'inspection.approve';

DROP TABLE IF EXISTS inspection_edit_requests;
DROP TABLE IF EXISTS inspection_line_defects;
DROP TABLE IF EXISTS inspection_lines;
DROP TABLE IF EXISTS inspection_batches;
DROP SEQUENCE IF EXISTS inspection_receipt_seq;
