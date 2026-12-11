import { createHash } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Pool } from 'pg';

const migrationId = '011_plant_gps_customer_placement';
const migrationDir = path.resolve(__dirname, '../../scripts/migrations');

export async function runPlantPlacementMigration(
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
            throw new Error('Apply reviewed migrations 003-010 first.');
        }

        const prereq = await db.query(
            "SELECT id FROM qgate_schema_migrations WHERE id = '010_irq_operator_simplification'"
        );
        if (!prereq.rowCount) {
            throw new Error('Apply reviewed migration 010_irq_operator_simplification first.');
        }

        const history = await db.query('SELECT * FROM qgate_schema_migrations WHERE id=$1', [migrationId]);
        if (history.rowCount && history.rows[0].checksum !== checksum) {
            throw new Error('Migration checksum mismatch; restore reviewed 011 files.');
        }

        if (mode === 'dry-run') {
            const extAreas = (
                await db.query("SELECT COUNT(*)::int AS cnt FROM inspection_working_areas WHERE area_type = 'external'")
            ).rows[0].cnt;
            return {
                mode,
                applied: Boolean(history.rowCount),
                ready: true,
                external_customer_areas: extAreas,
            };
        }

        if (mode === 'down') {
            if (history.rowCount) {
                const customerBatches = (
                    await db.query("SELECT COUNT(*)::int AS cnt FROM inspection_batches WHERE plant = 'CUSTOMER'")
                ).rows[0].cnt;
                if (customerBatches > 0) {
                    throw new Error('Unsafe rollback refused: CUSTOMER inspection batches exist.');
                }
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
                [migrationId, checksum, '011_applied']
            );
        } else {
            await db.query(
                "UPDATE menu_registry SET is_active = true, is_available = true WHERE key IN ('videos.kiic','videos.giic','scan_logs.kiic','scan_logs.giic','workstations.kiic','workstations.giic')"
            );
        }

        await db.query('COMMIT');
        return { mode, applied: true };
    } catch (error) {
        if (mode !== 'dry-run') {
            await db.query('ROLLBACK').catch(() => undefined);
        }
        throw error;
    } finally {
        db.release();
    }
}
