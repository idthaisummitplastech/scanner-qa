import { Pool } from 'pg';
import { runAccessMigration } from '../../src/access/migration';
// Deliberately do not import application config/initDb or read .env automatically.
async function main() {
    const mode = process.argv[2] || 'dry-run';
    if (!['dry-run', 'apply', 'down'].includes(mode))
        throw new Error('Usage: run.ts [dry-run|apply|down]');
    const connectionString = process.env.MIGRATION_DATABASE_URL;
    if (!connectionString)
        throw new Error('Set MIGRATION_DATABASE_URL explicitly. DATABASE_URL is never used by this runner.');
    const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
    try {
        console.log(JSON.stringify(await runAccessMigration(pool, mode as 'dry-run' | 'apply' | 'down'), null, 2));
    }
    finally {
        await pool.end();
    }
}
main().catch((error: unknown) => {
 const message=error instanceof Error ? error.message : '';
 const expected=['Usage:','Set MIGRATION_DATABASE_URL','Unsafe rollback refused:','Migration checksum mismatch;','Built-in role name conflicts','Access tables exist'];
 console.error(expected.some(prefix=>message.startsWith(prefix)) ? message : 'Access migration failed. Check the explicit target and database connectivity.');
 process.exitCode=1;
});
