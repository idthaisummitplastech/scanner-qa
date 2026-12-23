import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { createHash } from 'node:crypto';

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const rawMode = process.argv[2] || 'dry-run';
if (!['dry-run', 'apply', 'down'].includes(rawMode)) {
    console.error('Usage: tsx scripts/migrations/run-inspection-replacement.ts [dry-run|apply|down]');
    process.exit(1);
}

const connectionString = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
    console.error('MIGRATION_DATABASE_URL or DATABASE_URL is required.');
    process.exit(1);
}

const id = '019_inspection_replacement';

async function main() {
    const read = (direction: string) => fs.readFileSync(path.join(__dirname, id + '.' + direction + '.sql'), 'utf8');
    const up = read('up');
    const down = read('down');
    const checksum = createHash('sha256').update(up + '\n' + down).digest('hex');
    const pool = new Pool({ connectionString });
    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        if (rawMode !== 'dry-run') await db.query('LOCK TABLE qgate_schema_migrations IN EXCLUSIVE MODE');
        const history = await db.query('SELECT checksum FROM qgate_schema_migrations WHERE id=$1', [id]);
        const recorded = history.rows.length > 0;
        if (recorded && history.rows[0].checksum !== checksum) throw new Error('Migration 019 checksum mismatch');
        const column = await db.query("SELECT udt_name FROM information_schema.columns WHERE table_schema='public' AND table_name='inspection_lines' AND column_name='replacement'");
        if (recorded ? column.rows[0]?.udt_name !== 'jsonb' : column.rows.length > 0) {
            throw new Error('Migration history and inspection_lines.replacement disagree');
        }
        if (rawMode === 'apply' && !recorded) {
            await db.query(up);
            await db.query('INSERT INTO qgate_schema_migrations(id,checksum,rollback_snapshot) VALUES($1,$2,$2)', [id, checksum]);
        } else if (rawMode === 'down' && recorded) {
            await db.query(down);
            await db.query('DELETE FROM qgate_schema_migrations WHERE id=$1', [id]);
        }
        await db.query('COMMIT');
        console.log({ id, mode: rawMode, previouslyApplied: recorded, ok: true });
    } catch (error) {
        await db.query('ROLLBACK');
        throw error;
    } finally {
        db.release();
        await pool.end();
    }
}

main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
});
