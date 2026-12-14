DELETE FROM role_menus
WHERE role_id IN (SELECT id FROM roles WHERE is_system = true AND lower(name) = 'operator migrasi')
  AND menu_key IN ('inspection.form', 'inspection.history');

DELETE FROM role_permissions
WHERE role_id IN (SELECT id FROM roles WHERE is_system = true AND lower(name) = 'operator migrasi')
  AND permission_id IN (SELECT id FROM permissions WHERE key IN ('inspection.create', 'inspection.view_own', 'inspection.edit_own'));
