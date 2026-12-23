-- 022_scrap_reports.down.sql
DELETE FROM role_menus WHERE menu_key = 'scrap.module';
DELETE FROM role_permissions
WHERE permission_id IN (
  SELECT id FROM permissions
  WHERE key IN ('scrap.create', 'scrap.view', 'scrap.edit', 'scrap.delete', 'scrap.export', 'scrap.manage')
);
DELETE FROM menu_registry WHERE key = 'scrap.module';
DELETE FROM permissions
WHERE key IN ('scrap.create', 'scrap.view', 'scrap.edit', 'scrap.delete', 'scrap.export', 'scrap.manage');
DROP TABLE IF EXISTS scrap_reports;
