DELETE FROM role_menus WHERE menu_key = 'app.server_config';
DELETE FROM menu_registry WHERE key = 'app.server_config';
DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE key = 'server.config');
DELETE FROM permissions WHERE key = 'server.config';
DROP TABLE IF EXISTS app_runtime_config;
