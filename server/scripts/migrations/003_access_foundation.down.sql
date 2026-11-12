-- The runner refuses rollback when its post-migration snapshot differs.
DROP TRIGGER qgate_last_access_admin ON users;
DROP FUNCTION qgate_guard_last_access_admin();
ALTER TABLE users DROP COLUMN role_id;
ALTER TABLE users DROP COLUMN is_active;
DROP TABLE audit_logs;
DROP TABLE role_area_scopes;
DROP TABLE role_menus;
DROP TABLE menu_registry;
DROP TABLE role_permissions;
DROP TABLE permissions;
DROP TABLE roles;
