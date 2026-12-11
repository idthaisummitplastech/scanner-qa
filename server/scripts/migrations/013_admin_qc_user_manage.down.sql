-- Rollback Migration 013: Revoke user.manage / user.import from built-in Admin QC role

DELETE FROM role_menus
WHERE menu_key = 'user.manage'
  AND role_id IN (SELECT id FROM roles WHERE lower(name) = 'admin qc' AND is_system = true);

DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE key IN ('user.manage', 'user.import'))
  AND role_id IN (SELECT id FROM roles WHERE lower(name) = 'admin qc' AND is_system = true);
