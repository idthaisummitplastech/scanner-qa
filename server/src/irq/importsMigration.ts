import { createHash } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Pool, PoolClient } from 'pg';

const migrationId = '007_irq_imports';
const migrationDir = path.resolve(__dirname, '../../scripts/migrations');

async function importsSnapshot(client: PoolClient): Promise<string> {
    const jobs = await client.query('SELECT row_to_json(t) AS value FROM irq_import_jobs t ORDER BY id');
    const aliases = await client.query('SELECT row_to_json(t) AS value FROM inspector_aliases t ORDER BY id');
    return createHash('sha256')
        .update(JSON.stringify({ jobs: jobs.rows, aliases: aliases.rows }))
        .digest('hex');
}

export async function runImportsMigration(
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
            throw new Error('Apply reviewed migrations 003, 004, 005, and 006 first.');
        }

        const prereqs = await db.query(
            "SELECT id FROM qgate_schema_migrations WHERE id IN ('003_access_foundation', '004_access_administration', '005_irq_masters', '006_irq_inspections')"
        );
        if (prereqs.rowCount !== 4) {
            throw new Error('Apply reviewed migrations 003, 004, 005, and 006 first.');
        }

        const history = await db.query('SELECT * FROM qgate_schema_migrations WHERE id=$1', [migrationId]);
        if (history.rowCount && history.rows[0].checksum !== checksum) {
            throw new Error('Migration checksum mismatch; restore reviewed 007 files.');
        }

        const existingJobs = await db.query(
            "SELECT to_regclass(current_schema() || '.irq_import_jobs') AS tbl"
        );
        if (existingJobs.rows[0].tbl && !history.rowCount) {
            throw new Error('Import tables exist without migration 007 history; reconcile target before apply.');
        }

        if (mode === 'dry-run') {
            const anomalies = await db.query(
                "SELECT COUNT(*)::int AS cnt FROM inspection_batches WHERE source_type = 'excel_import'"
            );
            return {
                mode,
                applied: Boolean(history.rowCount),
                ready: true,
                existing_excel_import_batches: anomalies.rows[0].cnt,
            };
        }

        if (mode === 'down') {
            if (history.rowCount) {
                await db.query(
                    'LOCK TABLE menu_registry, inspection_batches, inspection_lines, inspection_line_defects, irq_import_jobs, irq_import_staging, inspector_aliases IN ACCESS EXCLUSIVE MODE'
                );
                const counts = await db.query(
                    `SELECT
                       (SELECT COUNT(*)::int FROM inspection_batches WHERE source_type = 'excel_import') AS imported_batches,
                       (SELECT COUNT(*)::int FROM irq_import_jobs WHERE status = 'committed') AS committed_jobs`
                );
                if (counts.rows[0].imported_batches > 0 || counts.rows[0].committed_jobs > 0) {
                    throw new Error('Unsafe rollback refused: committed Excel import records exist.');
                }
                if ((await importsSnapshot(db)) !== history.rows[0].rollback_snapshot) {
                    throw new Error('Unsafe rollback refused: import jobs or inspector aliases changed after apply.');
                }
                await db.query(down);
                await db.query('DELETE FROM qgate_schema_migrations WHERE id=$1', [migrationId]);
            }
            await db.query('COMMIT');
            return { mode, applied: false };
        }

        if (!history.rowCount) {
            await db.query(up);
            const snap = await importsSnapshot(db);
            await db.query(
                'INSERT INTO qgate_schema_migrations(id,checksum,rollback_snapshot) VALUES($1,$2,$3)',
                [migrationId, checksum, snap]
            );
        } else {
            await db.query("UPDATE menu_registry SET is_available = true WHERE key = 'import.excel'");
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
