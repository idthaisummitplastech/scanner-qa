import type { Pool, PoolClient } from 'pg';

const CREATE_TROUBLE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS trouble_registrations (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL UNIQUE REFERENCES inspection_batches(id) ON DELETE CASCADE,
  plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC', 'CUSTOMER')),
  status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'countermeasure', 'closed')),
  severity VARCHAR(20) NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  title VARCHAR(200) NOT NULL DEFAULT '',
  root_cause TEXT NOT NULL DEFAULT '',
  countermeasure TEXT NOT NULL DEFAULT '',
  pic_name VARCHAR(120) NOT NULL DEFAULT '',
  due_date DATE,
  registered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS trouble_registrations_plant_status_idx
  ON trouble_registrations(plant, status, registered_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS trouble_registrations_batch_idx
  ON trouble_registrations(batch_id);
`;

const CREATE_APP_RUNTIME_CONFIG_SQL = `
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
) VALUES (
  1, 'http://192.168.2.10:3011', '', ARRAY['http://192.168.2.10:3011']::text[], 'lan_dev', true, '2.0.0'
) ON CONFLICT (id) DO NOTHING;
`;

let bootstrapDone = false;
let bootstrapPromise: Promise<void> | null = null;

/**
 * Idempotently guarantees Trouble Registration table, permissions, menu_registry entry,
 * and Super Admin / built-in non-operator role grants exist even if migration 014 was not run yet.
 */
export async function ensureTroubleBootstrap(
    database: Pick<Pool, 'query'> | PoolClient
): Promise<void> {
    if (bootstrapDone) return;
    if (!bootstrapPromise) {
        bootstrapPromise = runBootstrap(database).finally(() => {
            bootstrapPromise = null;
        });
    }
    await bootstrapPromise;
}

export function resetTroubleBootstrapCache(): void {
    bootstrapDone = false;
}

async function runBootstrap(database: Pick<Pool, 'query'> | PoolClient): Promise<void> {
    try {
        const reg = await database.query(
            `SELECT
                to_regclass(current_schema() || '.trouble_registrations') AS trouble_tbl,
                to_regclass(current_schema() || '.app_runtime_config') AS app_cfg_tbl,
                to_regclass(current_schema() || '.inspection_batches') AS batch_tbl,
                to_regclass(current_schema() || '.menu_registry') AS menu_tbl,
                to_regclass(current_schema() || '.permissions') AS perm_tbl,
                to_regclass(current_schema() || '.roles') AS role_tbl,
                to_regclass(current_schema() || '.role_menus') AS role_menu_tbl,
                to_regclass(current_schema() || '.role_permissions') AS role_perm_tbl`
        );
        const row = reg.rows[0] || {};

        if (!row.trouble_tbl && row.batch_tbl) {
            await database.query(CREATE_TROUBLE_TABLE_SQL);
        }
        if (!row.app_cfg_tbl) {
            await database.query(CREATE_APP_RUNTIME_CONFIG_SQL);
        }

        if (row.perm_tbl && row.menu_tbl && row.role_tbl && row.role_menu_tbl && row.role_perm_tbl) {
            const existingMenus = await database.query(
                `SELECT key, is_active, is_available
                 FROM menu_registry
                 WHERE key IN ('trouble.registration', 'app.server_config', 'active.users', 'api.studio', 'sop.guide')`
            );
            const activeMenuSet = new Set(
                (existingMenus.rows as Array<{ key: string; is_active: boolean; is_available: boolean }>)
                    .filter((m) => m.is_active && m.is_available)
                    .map((m) => m.key)
            );
            const menuMissingOrDisabled =
                !activeMenuSet.has('trouble.registration') ||
                !activeMenuSet.has('app.server_config') ||
                !activeMenuSet.has('active.users') ||
                !activeMenuSet.has('api.studio') ||
                !activeMenuSet.has('sop.guide');

            if (menuMissingOrDisabled) {
                await database.query(
                    `INSERT INTO permissions (key, label, permission_group) VALUES
                      ('trouble.view', 'Melihat daftar Trouble Registration', 'trouble'),
                      ('trouble.manage', 'Menandai dan mengelola Trouble Registration', 'trouble'),
                      ('trouble.export', 'Ekspor data Trouble Registration (Excel/CSV/PDF)', 'trouble'),
                      ('session.monitor', 'Memantau user aktif Web & APK secara real-time', 'administration'),
                      ('api.studio', 'Mengelola API Studio & API Key integrasi IT eksternal', 'administration'),
                      ('server.config', 'Mengelola URL Server & Konfigurasi APK Android', 'administration'),
                      ('sop.view', 'Membaca dan mengunduh SOP Pengguna (khusus Super Admin)', 'administration')
                     ON CONFLICT (key) DO UPDATE
                     SET label = EXCLUDED.label,
                         permission_group = EXCLUDED.permission_group`
                );
                await database.query(
                    `INSERT INTO menu_registry (key, label, parent_key, route, sort_order, required_permission, is_active, is_available) VALUES
                      ('trouble.registration', 'Trouble Registration', NULL, '/trouble-registration', 66, 'trouble.view', true, true),
                      ('active.users', 'Monitoring User Aktif', NULL, '/active-users', 135, 'session.monitor', true, true),
                      ('api.studio', 'API Studio (IT)', NULL, '/api-studio', 136, 'api.studio', true, true),
                      ('app.server_config', 'Server & APK Config', NULL, '/server-config', 137, 'server.config', true, true),
                      ('sop.guide', 'Panduan & SOP', NULL, '/sop', 140, 'sop.view', true, true)
                     ON CONFLICT (key) DO UPDATE
                     SET label = EXCLUDED.label,
                         parent_key = EXCLUDED.parent_key,
                         route = EXCLUDED.route,
                         sort_order = EXCLUDED.sort_order,
                         required_permission = EXCLUDED.required_permission,
                         is_active = true,
                         is_available = true`
                );
            }

            // Super Admin must always retain Trouble Registration & Admin platform menus/permissions
            await database.query(
                `INSERT INTO role_permissions (role_id, permission_id)
                 SELECT r.id, p.id
                 FROM roles r
                 JOIN permissions p ON p.key IN ('trouble.view', 'trouble.manage', 'trouble.export', 'session.monitor', 'api.studio', 'server.config', 'sop.view')
                 WHERE lower(r.name) = 'super admin'
                 ON CONFLICT DO NOTHING`
            );
            await database.query(
                `INSERT INTO role_menus (role_id, menu_key)
                 SELECT r.id, m.key
                 FROM roles r
                 JOIN menu_registry m ON m.key IN ('trouble.registration', 'active.users', 'api.studio', 'app.server_config', 'sop.guide')
                 WHERE lower(r.name) = 'super admin'
                 ON CONFLICT DO NOTHING`
            );

            // Seed built-in non-operator operational roles (Admin QC, Supervisor, Leader) if not yet seeded
            const seededCount = await database.query(
                `SELECT COUNT(*)::int AS cnt
                 FROM role_menus rm
                 JOIN roles r ON r.id = rm.role_id
                 WHERE rm.menu_key = 'trouble.registration'
                   AND lower(r.name) IN ('admin qc', 'supervisor', 'leader')`
            );
            if (Number(seededCount.rows[0]?.cnt || 0) === 0) {
                await database.query(
                    `INSERT INTO role_permissions (role_id, permission_id)
                     SELECT r.id, p.id
                     FROM roles r
                     JOIN permissions p ON p.key IN ('trouble.view', 'trouble.manage', 'trouble.export')
                     WHERE lower(r.name) IN ('admin qc', 'supervisor', 'leader')
                     ON CONFLICT DO NOTHING`
                );
                await database.query(
                    `INSERT INTO role_menus (role_id, menu_key)
                     SELECT r.id, 'trouble.registration'
                     FROM roles r
                     WHERE lower(r.name) IN ('admin qc', 'supervisor', 'leader')
                       AND EXISTS (SELECT 1 FROM menu_registry m WHERE m.key = 'trouble.registration')
                     ON CONFLICT DO NOTHING`
                );
            }
        }

        bootstrapDone = true;
    } catch (err) {
        console.warn('[troubleBootstrap] Skipping automatic trouble bootstrap:', err instanceof Error ? err.message : err);
    }
}
