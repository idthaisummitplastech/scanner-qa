import { Pool } from 'pg';
import { runAdministrationMigration } from '../../src/access/administrationMigration';
async function main() {
    const mode = process.argv[2] || 'dry-run'; if(!['dry-run', 'apply', 'down'].includes(mode))
        throw Error('Usage: run-administration.ts [dry-run|apply|down]'); if(!process.env.MIGRATION_DATABASE_URL)
        throw Error('Set MIGRATION_DATABASE_URL explicitly.'); const db = new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL, connectionTimeoutMillis: 5000 }); try {
            console.log(JSON.stringify(await runAdministrationMigration(db, mode as 'dry-run' | 'apply' | 'down')));
        }
    finally {
        await db.end();
    }
}
main().catch(() => { console.error('Migration 004 failed. Check the explicit target, duplicate identifiers, migration history and rollback safety.'); process.exitCode = 1; });
