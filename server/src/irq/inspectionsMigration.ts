import { createHash } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Pool, PoolClient } from 'pg';

const migrationId = '006_irq_inspections';
const migrationDir = path.resolve(__dirname, '../../scripts/migrations');

const inspectionTables = [
    'inspection_batches',
    'inspection_lines',
    'inspection_line_defects',
    'inspection_edit_requests',
] as const;

async function inspectionsSnapshot(client: PoolClient): Promise<string> {
    const state: Record<string, unknown> = {};
    for (const table of inspectionTables) {
        const result = await client.query(
            'SELECT row_to_json(t) AS value FROM ' + table + ' t ORDER BY row_to_json(t)::text'
        );
        state[table] = result.rows;
    }
    return createHash('sha256').update(JSON.stringify(state)).digest('hex');
}

export async function runInspectionsMigration(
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
            throw new Error('Apply reviewed migrations 003, 004, and 005 first.');
        }

        const prereqs = await db.query(
            "SELECT id FROM qgate_schema_migrations WHERE id IN ('003_access_foundation', '004_access_administration', '005_irq_masters')"
        );
        if (prereqs.rowCount !== 3) {
            throw new Error('Apply reviewed migrations 003, 004, and 005 first.');
        }

        const history = await db.query('SELECT * FROM qgate_schema_migrations WHERE id=$1', [migrationId]);
        if (history.rowCount && history.rows[0].checksum !== checksum) {
            throw new Error('Migration checksum mismatch; restore reviewed 006 files.');
        }

        const existingBatches = await db.query(
            "SELECT to_regclass(current_schema() || '.inspection_batches') AS tbl"
        );
        if (existingBatches.rows[0].tbl && !history.rowCount) {
            throw new Error('Inspection tables exist without migration 006 history; reconcile target before apply.');
        }

        if (mode === 'dry-run') {
            const supRes = await db.query(
                "SELECT id, name FROM roles WHERE lower(name) = 'supervisor'"
            );
            return {
                mode,
                applied: Boolean(history.rowCount),
                ready: true,
                supervisor_roles_found: supRes.rowCount || 0,
            };
        }

        if (mode === 'down') {
            if (history.rowCount) {
                await db.query(
                    'LOCK TABLE role_permissions, menu_registry, ' + inspectionTables.join(', ') + ' IN ACCESS EXCLUSIVE MODE'
                );
                const counts = await db.query(
                    'SELECT (SELECT COUNT(*)::int FROM inspection_batches) AS batches, (SELECT COUNT(*)::int FROM inspection_edit_requests) AS requests'
                );
                if (counts.rows[0].batches > 0 || counts.rows[0].requests > 0) {
                    throw new Error(
                        'Unsafe rollback refused: inspection batches or edit requests exist.'
                    );
                }
                if ((await inspectionsSnapshot(db)) !== history.rows[0].rollback_snapshot) {
                    throw new Error(
                        'Unsafe rollback refused: inspection data changed after initial 006 apply.'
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
            const snap = await inspectionsSnapshot(db);
            await db.query(
                'INSERT INTO qgate_schema_migrations(id,checksum,rollback_snapshot) VALUES($1,$2,$3)',
                [migrationId, checksum, snap]
            );
        } else {
            await db.query(
                "UPDATE menu_registry SET is_available = true WHERE key IN ('inspection.form', 'inspection.history')"
            );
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
