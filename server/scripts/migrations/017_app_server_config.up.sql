CREATE TABLE IF NOT EXISTS app_runtime_config (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  primary_server_url TEXT NOT NULL DEFAULT 'http://192.168.2.10:3011',
  public_internet_url TEXT NOT NULL DEFAULT '',
  fallback_server_urls TEXT[] NOT NULL DEFAULT ARRAY['http://192.168.2.10:3011']::text[],
  active_mode VARCHAR(20) NOT NULL DEFAULT 'lan_dev'
    CHECK (active_mode IN ('lan_dev', 'internet', 'auto')),
  force_switch_clients BOOLEAN NOT NULL DEFAULT true,
  apk_version_label VARCHAR(40) NOT NULL DEFAULT '2.0.0',
  apk_release_notes TEXT NOT NULL DEFAULT 'Terhubung default ke server dev http://192.168.2.10:3011 dengan dukungan perpindahan otomatis ke URL internet.',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO app_runtime_config (
  id, primary_server_url, public_internet_url, fallback_server_urls, active_mode, force_switch_clients, apk_version_label
)
VALUES (
  1,
  'http://192.168.2.10:3011',
  '',
  ARRAY['http://192.168.2.10:3011']::text[],
  'lan_dev',
  true,
  '2.0.0'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO permissions (key, label, permission_group)
VALUES ('server.config', 'Mengelola URL Server & Konfigurasi APK Android', 'administration')
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    permission_group = EXCLUDED.permission_group;

INSERT INTO menu_registry (key, label, parent_key, route, sort_order, required_permission, is_active, is_available)
VALUES ('app.server_config', 'Server & APK Config', NULL, '/server-config', 137, 'server.config', true, true)
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    route = EXCLUDED.route,
    sort_order = EXCLUDED.sort_order,
    required_permission = EXCLUDED.required_permission,
    is_active = true,
    is_available = true;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key = 'server.config'
WHERE r.is_system = true AND lower(r.name) = 'super admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, m.key
FROM roles r
JOIN menu_registry m ON m.key = 'app.server_config'
WHERE r.is_system = true AND lower(r.name) = 'super admin'
ON CONFLICT DO NOTHING;
