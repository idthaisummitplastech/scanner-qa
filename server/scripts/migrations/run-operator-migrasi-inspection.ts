import dotenv from 'dotenv';
import path from 'path';
import { Pool } from 'pg';
import { runOperatorMigrasiInspectionMigration } from '../../src/irq/operatorMigrasiInspectionMigration';

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const rawMode = process.argv[2] || 'dry-run';
if (!['dry-run', 'apply', 'down'].includes(rawMode)) {
    console.error('Usage: tsx scripts/migrations/run-operator-migrasi-inspection.ts [dry-run|apply|down]');
    process.exit(1);
}

const connectionString = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
    console.error('MIGRATION_DATABASE_URL or DATABASE_URL is required.');
    process.exit(1);
}

const pool = new Pool({ connectionString });
runOperatorMigrasiInspectionMigration(pool, rawMode as 'dry-run' | 'apply' | 'down')
    .then((report) => {
        console.log(JSON.stringify(report, null, 2));
        return pool.end();
    })
    .catch(async (error) => {
        console.error(error instanceof Error ? error.message : error);
        await pool.end().catch(() => undefined);
        process.exit(1);
    });
