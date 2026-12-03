import { createHash } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Pool } from 'pg';

const migrationId = '008_irq_dashboard';
const migrationDir = path.resolve(__dirname, '../../scripts/migrations');

export async function runDashboardMigration(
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
            throw new Error('Apply reviewed migrations 003 through 007 first.');
        }

        const prereqs = await db.query(
            "SELECT id FROM qgate_schema_migrations WHERE id IN ('003_access_foundation', '004_access_administration', '005_irq_masters', '006_irq_inspections', '007_irq_imports')"
        );
        if (prereqs.rowCount !== 5) {
            throw new Error('Apply reviewed migrations 003 through 007 first.');
        }

        const history = await db.query('SELECT * FROM qgate_schema_migrations WHERE id=$1', [migrationId]);
        if (history.rowCount && history.rows[0].checksum !== checksum) {
            throw new Error('Migration checksum mismatch; restore reviewed 008 files.');
        }

        if (mode === 'dry-run') {
            return {
                mode,
                applied: Boolean(history.rowCount),
                ready: true,
            };
        }

        if (mode === 'down') {
            if (history.rowCount) {
                await db.query('LOCK TABLE menu_registry IN ACCESS EXCLUSIVE MODE');
                await db.query(down);
                await db.query('DELETE FROM qgate_schema_migrations WHERE id=$1', [migrationId]);
            }
            await db.query('COMMIT');
            return { mode, applied: false };
        }

        if (!history.rowCount) {
            await db.query(up);
            await db.query(
                'INSERT INTO qgate_schema_migrations(id,checksum,rollback_snapshot) VALUES($1,$2,$3)',
                [migrationId, checksum, checksum]
            );
        } else {
            await db.query("UPDATE menu_registry SET is_available = true WHERE key = 'inspection.dashboard'");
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
