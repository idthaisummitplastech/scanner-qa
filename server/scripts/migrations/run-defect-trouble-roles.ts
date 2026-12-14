import { Pool } from 'pg';
import { runDefectTroubleRolesMigration } from '../../src/irq/defectTroubleRolesMigration';

async function main() {
    const mode = process.argv[2] || 'dry-run';
    if (!['dry-run', 'apply', 'down'].includes(mode)) {
        throw new Error('Usage: run-defect-trouble-roles.ts [dry-run|apply|down]');
    }
    const connectionString = process.env.MIGRATION_DATABASE_URL;
    if (!connectionString) {
        throw new Error('Set MIGRATION_DATABASE_URL explicitly.');
    }
    const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
    try {
        console.log(
            JSON.stringify(
                await runDefectTroubleRolesMigration(pool, mode as 'dry-run' | 'apply' | 'down'),
                null,
                2
            )
        );
    } finally {
        await pool.end();
    }
}

main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Migration 014 failed.';
    console.error(message);
    process.exitCode = 1;
});
