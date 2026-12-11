import { createHash } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Pool } from 'pg';

export const BARCODE_MENU_MIGRATION_ID = '012_barcode_generator_menu';
const migrationDir = path.resolve(__dirname, '../../scripts/migrations');

export async function runBarcodeMenuMigration(
    pool: Pool,
    mode: 'dry-run' | 'apply' | 'down' = 'dry-run'
) {
    const db = await pool.connect();
    try {
        const up = await fs.readFile(path.join(migrationDir, BARCODE_MENU_MIGRATION_ID + '.up.sql'), 'utf8');
        const down = await fs.readFile(path.join(migrationDir, BARCODE_MENU_MIGRATION_ID + '.down.sql'), 'utf8');
        const checksum = createHash('sha256').update(up + '\n' + down).digest('hex');

        if (mode !== 'dry-run') {
            await db.query('BEGIN');
            await db.query('SELECT pg_advisory_xact_lock(716239002)');
            await db.query('SELECT pg_advisory_xact_lock(716239012)');
        }

        const migTable = await db.query(
            "SELECT to_regclass(current_schema() || '.qgate_schema_migrations') AS tbl"
        );
        if (!migTable.rows[0].tbl) {
            throw new Error('Apply reviewed migrations 003-011 first.');
        }

        const history = await db.query('SELECT * FROM qgate_schema_migrations WHERE id=$1', [
            BARCODE_MENU_MIGRATION_ID,
        ]);
        if (history.rowCount && history.rows[0].checksum !== checksum) {
            throw new Error('Migration checksum mismatch; restore reviewed 012 files.');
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
                await db.query(down);
                await db.query('DELETE FROM qgate_schema_migrations WHERE id=$1', [
                    BARCODE_MENU_MIGRATION_ID,
                ]);
            }
            await db.query('COMMIT');
            return { mode, applied: false };
        }

        if (!history.rowCount) {
            await db.query(up);
            await db.query(
                'INSERT INTO qgate_schema_migrations(id,checksum,rollback_snapshot) VALUES($1,$2,$3)',
                [BARCODE_MENU_MIGRATION_ID, checksum, '012_applied']
            );
        } else {
            await db.query(
                "UPDATE menu_registry SET is_active = true, is_available = true WHERE key IN ('barcodes','barcodes.kiic','barcodes.giic')"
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
