CREATE TABLE roles (
 id SERIAL PRIMARY KEY, name VARCHAR(100) NOT NULL CHECK (name = btrim(name) AND length(name) > 0),
 description TEXT, is_system BOOLEAN NOT NULL DEFAULT false, is_active BOOLEAN NOT NULL DEFAULT true,
 workstation_bound BOOLEAN NOT NULL DEFAULT false, requires_employee_id BOOLEAN NOT NULL DEFAULT false,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX roles_name_ci ON roles(lower(name));
CREATE TABLE permissions (id SERIAL PRIMARY KEY, key VARCHAR(100) NOT NULL UNIQUE, label TEXT NOT NULL, permission_group VARCHAR(100) NOT NULL);
CREATE TABLE role_permissions (role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT, permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE RESTRICT, PRIMARY KEY(role_id,permission_id));
CREATE TABLE menu_registry (key VARCHAR(100) PRIMARY KEY, label TEXT NOT NULL, parent_key VARCHAR(100) REFERENCES menu_registry(key), route TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, required_permission VARCHAR(100) REFERENCES permissions(key), is_active BOOLEAN NOT NULL DEFAULT true, is_available BOOLEAN NOT NULL DEFAULT false);
CREATE TABLE role_menus (role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT, menu_key VARCHAR(100) NOT NULL REFERENCES menu_registry(key) ON DELETE RESTRICT, PRIMARY KEY(role_id,menu_key));
-- Stable external reference; the area master will be linked in stage 4. No area mapping is inferred.
CREATE TABLE role_area_scopes (role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT, area_reference VARCHAR(100) NOT NULL CHECK(length(btrim(area_reference)) > 0), PRIMARY KEY(role_id,area_reference));
CREATE TABLE audit_logs (id BIGSERIAL PRIMARY KEY, actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, action VARCHAR(100) NOT NULL, entity_type VARCHAR(100) NOT NULL, entity_id TEXT, before_value JSONB, after_value JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX audit_logs_created_at ON audit_logs(created_at DESC,id DESC);
ALTER TABLE users ADD COLUMN role_id INTEGER REFERENCES roles(id) ON DELETE RESTRICT;
ALTER TABLE users ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT true;
CREATE INDEX users_role_id ON users(role_id);

-- Serialize removal of access administrators across account mutations.
CREATE FUNCTION qgate_guard_last_access_admin() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_manager BOOLEAN; new_manager BOOLEAN := false;
BEGIN
 PERFORM pg_advisory_xact_lock(716239003);
 SELECT OLD.is_active AND EXISTS(
   SELECT 1 FROM roles r JOIN role_permissions rp ON rp.role_id=r.id
   JOIN permissions p ON p.id=rp.permission_id
   WHERE r.id=OLD.role_id AND r.is_active AND p.key='role.manage'
 ) INTO old_manager;
 IF TG_OP <> 'DELETE' THEN
   SELECT NEW.is_active AND EXISTS(
     SELECT 1 FROM roles r JOIN role_permissions rp ON rp.role_id=r.id
     JOIN permissions p ON p.id=rp.permission_id
     WHERE r.id=NEW.role_id AND r.is_active AND p.key='role.manage'
   ) INTO new_manager;
 END IF;
 IF old_manager AND NOT new_manager AND NOT EXISTS(
   SELECT 1 FROM users u JOIN roles r ON r.id=u.role_id
   JOIN role_permissions rp ON rp.role_id=r.id JOIN permissions p ON p.id=rp.permission_id
   WHERE u.id<>OLD.id AND u.is_active AND r.is_active AND p.key='role.manage'
 ) THEN
   RAISE EXCEPTION 'Akun pengelola role terakhir harus tetap aktif dan memiliki akses.' USING ERRCODE='23514';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER qgate_last_access_admin
 BEFORE DELETE OR UPDATE OF role_id,is_active ON users
 FOR EACH ROW EXECUTE FUNCTION qgate_guard_last_access_admin();
