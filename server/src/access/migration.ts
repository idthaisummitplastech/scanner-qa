import { createHash } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Pool, PoolClient } from 'pg';
import { menus, permissions, roles } from './catalog';
const migrationId = '003_access_foundation';
const migrationDir = path.resolve(__dirname, '../../scripts/migrations');
export interface MigrationReport {
    mode: string;
    applied: boolean;
    mapping: {
        id: number;
        role: string | null;
        target: string | null;
    }[];
    unknown: {
        id: number;
        role: string | null;
        target: string | null;
    }[];
}
async function mapping(client: PoolClient) {
    const columns = await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'role_id'");
    const result = await client.query('SELECT id, role FROM users' + (columns.rowCount ? ' WHERE role_id IS NULL' : '') + ' ORDER BY id');
    return result.rows.map((u: {
        id: number;
        role: string | null;
    }) => ({ ...u, target: u.role === 'admin' ? 'Super Admin' : u.role === 'operator' ? 'Operator Migrasi' : null }));
}
export async function seedAccess(client: PoolClient) {
    for (const key of permissions)
        await client.query('INSERT INTO permissions(key,label,permission_group) VALUES($1,$2,$3) ON CONFLICT(key) DO NOTHING', [key, key, key.split('.')[0]]);
    for (const [index, menu] of menus.entries())
        await client.query('INSERT INTO menu_registry(key,label,route,sort_order,required_permission,is_available) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(key) DO NOTHING', [menu.key, menu.label, menu.route, index, menu.permission, menu.available]);
    await client.query('UPDATE menu_registry SET is_active=false,is_available=false WHERE NOT (key=ANY($1::varchar[]))',[menus.map(menu=>menu.key)]);
    for (const role of roles) {
        const inserted = await client.query('INSERT INTO roles(name,is_system,workstation_bound,requires_employee_id) VALUES($1,true,$2,$3) ON CONFLICT DO NOTHING RETURNING id', [role.name, role.bound, role.employee]);
        const existing = await client.query('SELECT id,is_system FROM roles WHERE lower(name)=lower($1)', [role.name]);
        if (!existing.rows[0].is_system)
            throw new Error('Built-in role name conflicts with a custom role: ' + role.name);
        const id = existing.rows[0].id;
        // Existing role grants/menu choices are never reset. Super Admin receives new code-defined grants.
        if (inserted.rowCount || (role.name === 'Super Admin' && existing.rows[0].is_system)) {
            for (const permission of role.permissions)
                await client.query('INSERT INTO role_permissions(role_id,permission_id) SELECT $1,id FROM permissions WHERE key=$2 ON CONFLICT DO NOTHING', [id, permission]);
            for (const menu of role.menus)
                await client.query('INSERT INTO role_menus(role_id,menu_key) VALUES($1,$2) ON CONFLICT DO NOTHING', [id, menu]);
        }
    }
    const plan = await mapping(client);
    await client.query(`UPDATE users u SET role_id=r.id FROM roles r WHERE u.role_id IS NULL AND r.is_system AND ((u.role='admin' AND r.name='Super Admin') OR (u.role='operator' AND r.name='Operator Migrasi'))`);
    return plan;
}
async function configurationSnapshot(client: PoolClient): Promise<string> {
    const state: Record<string, unknown> = {};
    for (const table of ['roles', 'permissions', 'role_permissions', 'menu_registry', 'role_menus', 'role_area_scopes', 'audit_logs']) {
        const result = await client.query('SELECT row_to_json(t) AS value FROM ' + table + ' t ORDER BY row_to_json(t)::text');
        state[table] = result.rows;
    }
    state.users = (await client.query('SELECT id,role_id,is_active FROM users ORDER BY id')).rows;
    return createHash('sha256').update(JSON.stringify(state)).digest('hex');
}
export async function runAccessMigration(pool: Pool, mode: 'dry-run' | 'apply' | 'down' = 'dry-run'): Promise<MigrationReport> {
    const client = await pool.connect();
    try {
        if (mode === 'dry-run') {
            // Every statement in this branch is SELECT, including schema/history discovery.
            const plan = await mapping(client);
            const history = await client.query("SELECT to_regclass(current_schema() || '.qgate_schema_migrations') AS history");
            const record = history.rows[0].history ? await client.query('SELECT id,checksum FROM qgate_schema_migrations WHERE id=$1', [migrationId]) : { rows: [] };
            const applied = record.rows.length > 0;
            const existingRoles = await client.query("SELECT to_regclass(current_schema() || '.roles') AS roles");
            if (existingRoles.rows[0].roles && !applied) throw new Error('Access tables exist without migration history; reconcile the target before apply.');
            if (applied) {
                const [up, down] = await Promise.all([
                    fs.readFile(path.join(migrationDir, migrationId + '.up.sql'), 'utf8'),
                    fs.readFile(path.join(migrationDir, migrationId + '.down.sql'), 'utf8'),
                ]);
                const checksum = createHash('sha256').update(up + '\n' + down).digest('hex');
                if (record.rows[0].checksum !== checksum) throw new Error('Migration checksum mismatch; restore the reviewed migration files.');
                const collisions = await client.query('SELECT name FROM roles WHERE NOT is_system AND lower(name)=ANY($1::text[])', [roles.map(role => role.name.toLowerCase())]);
                if (collisions.rows.length) throw new Error('Built-in role name conflicts with a custom role: ' + collisions.rows.map(row => row.name).join(', '));
            }
            return { mode, applied, mapping: plan, unknown: plan.filter(u => !u.target) };
        }
        const up = await fs.readFile(path.join(migrationDir, migrationId + '.up.sql'), 'utf8');
        const down = await fs.readFile(path.join(migrationDir, migrationId + '.down.sql'), 'utf8');
        const checksum = createHash('sha256').update(up + '\n' + down).digest('hex');
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(716239002)');
        const migTable = await client.query("SELECT to_regclass(quote_ident(current_schema()) || '.qgate_schema_migrations') AS tbl");
        if (!migTable.rows[0]?.tbl)
            await client.query('CREATE TABLE IF NOT EXISTS qgate_schema_migrations(id TEXT PRIMARY KEY, checksum TEXT NOT NULL, rollback_snapshot TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
        const history = await client.query('SELECT * FROM qgate_schema_migrations WHERE id=$1 FOR UPDATE', [migrationId]);
        if (history.rowCount && history.rows[0].checksum !== checksum)
            throw new Error('Migration checksum mismatch; restore the reviewed migration files.');
        if (mode === 'down') {
            if (history.rowCount) {
                // Hold write/DDL locks from snapshot validation through COMMIT.
                await client.query('LOCK TABLE users, roles, permissions, role_permissions, menu_registry, role_menus, role_area_scopes, audit_logs IN ACCESS EXCLUSIVE MODE');
                if (await configurationSnapshot(client) !== history.rows[0].rollback_snapshot)
                    throw new Error('Unsafe rollback refused: access configuration or account assignments changed. Export/reconcile these changes before rollback.');
                await client.query(down);
                await client.query('DELETE FROM qgate_schema_migrations WHERE id=$1', [migrationId]);
            }
            await client.query('COMMIT');
            return { mode, applied: false, mapping: [], unknown: [] };
        }
        if (!history.rowCount)
            await client.query(up);
        const plan = await seedAccess(client);
        if (!history.rowCount)
            await client.query('INSERT INTO qgate_schema_migrations(id,checksum,rollback_snapshot) VALUES($1,$2,$3)', [migrationId, checksum, await configurationSnapshot(client)]);
        await client.query('COMMIT');
        return { mode, applied: true, mapping: plan, unknown: plan.filter(u => !u.target) };
    }
    catch (error) {
        if (mode !== 'dry-run')
            await client.query('ROLLBACK');
        throw error;
    }
    finally {
        client.release();
    }
}
