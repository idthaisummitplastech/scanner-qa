import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { ensurePhase3Bootstrap } from '../../src/irq/phase3Bootstrap';

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const rawMode = process.argv[2] || 'dry-run';
if (!['dry-run', 'apply', 'down'].includes(rawMode)) {
    console.error('Usage: tsx scripts/migrations/run-phase3-quality.ts [dry-run|apply|down]');
    process.exit(1);
}

const connectionString = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
    console.error('MIGRATION_DATABASE_URL or DATABASE_URL is required.');
    process.exit(1);
}

const MIGRATION_ID = '018_reoccurrence_temp_action_4m_cars';

async function main() {
    const pool = new Pool({ connectionString });
    try {
        if (rawMode === 'dry-run') {
            const exists = await pool.query(
                `SELECT
                    to_regclass('public.inspection_temporary_actions') IS NOT NULL AS has_temp_actions,
                    to_regclass('public.cars_templates') IS NOT NULL AS has_cars_templates,
                    to_regclass('public.cars_reports') IS NOT NULL AS has_cars_reports,
                    to_regclass('public.cars_report_attachments') IS NOT NULL AS has_cars_attachments,
                    EXISTS(SELECT 1 FROM qgate_schema_migrations WHERE id = $1) AS recorded`,
                [MIGRATION_ID]
            );
            console.log(JSON.stringify({ migration: MIGRATION_ID, mode: 'dry-run', status: exists.rows[0] }, null, 2));
            return;
        }

        if (rawMode === 'apply') {
            await ensurePhase3Bootstrap(pool);
            console.log(JSON.stringify({ migration: MIGRATION_ID, mode: 'apply', ok: true }, null, 2));
            return;
        }

        const downPath = path.resolve(__dirname, `${MIGRATION_ID}.down.sql`);
        const downSql = fs.readFileSync(downPath, 'utf8');
        await pool.query(downSql);
        console.log(JSON.stringify({ migration: MIGRATION_ID, mode: 'down', ok: true }, null, 2));
    } finally {
        await pool.end().catch(() => undefined);
    }
}

main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
});
