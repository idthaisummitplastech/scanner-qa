import { createHash } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Pool, PoolClient } from 'pg';

const migrationId = '010_irq_operator_simplification';
const migrationDir = path.resolve(__dirname, '../../scripts/migrations');

async function snapshotNewEntities(client: PoolClient): Promise<string> {
    const tables = ['inspection_qgates', 'subparts', 'part_variant_subparts', 'part_ng_types', 'inspection_line_photos'];
    const state: Record<string, unknown> = {};
    for (const t of tables) {
        const res = await client.query(`SELECT row_to_json(x) AS value FROM ${t} x ORDER BY row_to_json(x)::text`);
        state[t] = res.rows;
    }
    return createHash('sha256').update(JSON.stringify(state)).digest('hex');
}

export async function runOperatorSimplificationMigration(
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
            throw new Error('Apply reviewed migrations 003-009 first.');
        }

        const prereqs = await db.query(
            "SELECT id FROM qgate_schema_migrations WHERE id IN ('003_access_foundation','004_access_administration','005_irq_masters','006_irq_inspections','007_irq_imports','008_irq_dashboard','009_irq_audit_ui')"
        );
        if (prereqs.rowCount !== 7) {
            throw new Error('Apply reviewed migrations 003-009 first.');
        }

        const history = await db.query('SELECT * FROM qgate_schema_migrations WHERE id=$1', [migrationId]);
        if (history.rowCount && history.rows[0].checksum !== checksum) {
            throw new Error('Migration checksum mismatch; restore reviewed 010 files.');
        }

        if (mode === 'dry-run') {
            const sagingCount = (
                await db.query("SELECT COUNT(*)::int AS cnt FROM ng_types WHERE lower(name) = 'saging' OR upper(code) = 'SAGING'")
            ).rows[0].cnt;
            return {
                mode,
                applied: Boolean(history.rowCount),
                ready: true,
                saging_duplicates_found: sagingCount,
            };
        }

        if (mode === 'down') {
            if (history.rowCount) {
                const nullTypes = (
                    await db.query('SELECT COUNT(*)::int AS cnt FROM inspection_batches WHERE inspection_type_id IS NULL')
                ).rows[0].cnt;
                if (nullTypes > 0) {
                    throw new Error('Unsafe rollback refused: batches without inspection_type_id exist.');
                }
                if ((await snapshotNewEntities(db)) !== history.rows[0].rollback_snapshot) {
                    throw new Error('Unsafe rollback refused: QGate/Subpart/Photo data changed after 010 apply.');
                }
                await db.query(down);
                await db.query('DELETE FROM qgate_schema_migrations WHERE id=$1', [migrationId]);
            }
            await db.query('COMMIT');
            return { mode, applied: false };
        }

        if (!history.rowCount) {
            await db.query(up);
            const snap = await snapshotNewEntities(db);
            await db.query(
                'INSERT INTO qgate_schema_migrations(id,checksum,rollback_snapshot) VALUES($1,$2,$3)',
                [migrationId, checksum, snap]
            );
        } else {
            await db.query(
                "UPDATE menu_registry SET is_active = true, is_available = true WHERE key IN ('master.kiic','master.giic','import.excel.kiic','import.excel.giic')"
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
