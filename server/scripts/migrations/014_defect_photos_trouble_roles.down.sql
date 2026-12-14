-- 014_defect_photos_trouble_roles.down.sql
DELETE FROM role_menus WHERE menu_key IN ('trouble.registration', 'active.users', 'api.studio', 'sop.guide');
DELETE FROM menu_registry WHERE key IN ('trouble.registration', 'active.users', 'api.studio', 'sop.guide');
DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE key IN ('trouble.view', 'trouble.manage', 'trouble.export', 'session.monitor', 'api.studio', 'sop.view'));
DELETE FROM permissions WHERE key IN ('trouble.view', 'trouble.manage', 'trouble.export', 'session.monitor', 'api.studio', 'sop.view');
DROP TABLE IF EXISTS trouble_registrations;
ALTER TABLE inspection_batches DROP COLUMN IF EXISTS client_submitted_at;
DROP INDEX IF EXISTS inspection_line_photos_defect_idx;
DROP INDEX IF EXISTS inspection_line_photos_defect_order_uq;
DROP INDEX IF EXISTS inspection_line_photos_line_order_uq;
ALTER TABLE inspection_line_photos DROP COLUMN IF EXISTS defect_id;
DROP INDEX IF EXISTS inspection_line_defects_subpart_idx;
DROP INDEX IF EXISTS inspection_line_defects_line_ng_sp_uq;
ALTER TABLE inspection_line_defects DROP COLUMN IF EXISTS subpart_name_snapshot;
ALTER TABLE inspection_line_defects DROP COLUMN IF EXISTS subpart_id;
