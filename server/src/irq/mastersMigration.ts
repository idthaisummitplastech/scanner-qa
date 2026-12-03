import { createHash } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Pool, PoolClient } from 'pg';

const migrationId = '005_irq_masters';
const migrationDir = path.resolve(__dirname, '../../scripts/migrations');

const masterTables = [
    'inspection_working_areas',
    'inspection_shifts',
    'inspection_types',
    'inspection_methods',
    'ng_types',
    'part_variants',
    'part_variant_areas',
    'part_barcode_aliases',
    'master_import_operations',
] as const;

async function mastersSnapshot(client: PoolClient): Promise<string> {
    const state: Record<string, unknown> = {};
    for (const table of masterTables) {
        const result = await client.query(
            'SELECT row_to_json(t) AS value FROM ' + table + ' t ORDER BY row_to_json(t)::text'
        );
        state[table] = result.rows;
    }
    return createHash('sha256').update(JSON.stringify(state)).digest('hex');
}

export async function runMastersMigration(
    pool: Pool,
    mode: 'dry-run' | 'apply' | 'down' = 'dry-run'
) {
    const db = await pool.connect();
    try {
        const up = await fs.readFile(path.join(migrationDir, migrationId + '.up.sql'), 'utf8');
        const down = await fs.readFile(path.join(migrationDir, migrationId + '.down.sql'), 'utf8');
        const checksum = createHash('sha256').update(up + '\n' + down).digest('hex');

        if (mode !== 'dry-run') {
            await db.query('BEGIN');
            await db.query('SELECT pg_advisory_xact_lock(716239002)');
            await db.query('SELECT pg_advisory_xact_lock(716239003)');
        }

        const migTable = await db.query(
            "SELECT to_regclass(current_schema() || '.qgate_schema_migrations') AS tbl"
        );
        if (!migTable.rows[0].tbl) {
            throw new Error('Apply reviewed migrations 003 and 004 first.');
        }

        const prereqs = await db.query(
            "SELECT id FROM qgate_schema_migrations WHERE id IN ('003_access_foundation', '004_access_administration')"
        );
        if (prereqs.rowCount !== 2) {
            throw new Error('Apply reviewed migrations 003 and 004 first.');
        }

        const history = await db.query('SELECT * FROM qgate_schema_migrations WHERE id=$1', [migrationId]);
        if (history.rowCount && history.rows[0].checksum !== checksum) {
            throw new Error('Migration checksum mismatch; restore reviewed 005 files.');
        }

        const existingArea = await db.query(
            "SELECT to_regclass(current_schema() || '.inspection_working_areas') AS tbl"
        );
        if (existingArea.rows[0].tbl && !history.rowCount) {
            throw new Error('Master tables exist without migration 005 history; reconcile target before apply.');
        }

        if (mode === 'dry-run') {
            let roleScopeUnknown: string[] = [];
            const scopes = await db.query('SELECT DISTINCT area_reference FROM role_area_scopes ORDER BY area_reference');
            const defaultAreaNames = new Set([
                'kiic incoming floor',
                'kiic assembly 1st floor',
                'kiic assy and bulb 2nd floor',
                'kiic painting and buffing floor',
                'kiic injection floor',
                'kiic laser scoring floor',
                'pt. frina',
                'pt. mji',
                'pt. senopati',
                'pt. mmki',
            ]);
            roleScopeUnknown = scopes.rows
                .map((r: { area_reference: string }) => r.area_reference)
                .filter((name) => !defaultAreaNames.has(name.trim().toLowerCase()));
            return {
                mode,
                applied: Boolean(history.rowCount),
                ready: true,
                unmatched_role_area_scopes: roleScopeUnknown,
            };
        }

        if (mode === 'down') {
            if (history.rowCount) {
                await db.query(
                    'LOCK TABLE role_area_scopes, menu_registry, ' + masterTables.join(', ') + ' IN ACCESS EXCLUSIVE MODE'
                );
                if ((await mastersSnapshot(db)) !== history.rows[0].rollback_snapshot) {
                    throw new Error(
                        'Unsafe rollback refused: master data or import operations changed after initial 005 apply.'
                    );
                }
                await db.query(down);
                await db.query('DELETE FROM qgate_schema_migrations WHERE id=$1', [migrationId]);
            }
            await db.query('COMMIT');
            return { mode, applied: false };
        }

        if (!history.rowCount) {
            await db.query(up);
            const snap = await mastersSnapshot(db);
            await db.query(
                'INSERT INTO qgate_schema_migrations(id,checksum,rollback_snapshot) VALUES($1,$2,$3)',
                [migrationId, checksum, snap]
            );
        } else {
            await db.query("UPDATE menu_registry SET is_available = true WHERE key = 'master'");
        }

        await db.query('COMMIT');
        return { mode, applied: true };
    } catch (error) {
        if (mode !== 'dry-run') {
            await db.query('ROLLBACK');
        }
        throw error;
    } finally {
        db.release();
    }
}
