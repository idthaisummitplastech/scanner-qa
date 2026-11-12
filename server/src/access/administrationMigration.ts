import { createHash } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Pool } from 'pg';
const id = '004_access_administration';
export async function runAdministrationMigration(pool: Pool, mode: 'dry-run' | 'apply' | 'down' = 'dry-run') {
    const db = await pool.connect();
    try {
        const dir = path.resolve(__dirname, '../../scripts/migrations');
        const up = await fs.readFile(path.join(dir, id + '.up.sql'), 'utf8');
        const down = await fs.readFile(path.join(dir, id + '.down.sql'), 'utf8');
        const checksum = createHash('sha256').update(up + '\n' + down).digest('hex');
        if(mode !== 'dry-run') {
            await db.query('BEGIN');
            await db.query('SELECT pg_advisory_xact_lock(716239002)');
            await db.query('SELECT pg_advisory_xact_lock(716239003)');
        }
        const history = await db.query('SELECT * FROM qgate_schema_migrations WHERE id=$1', [id]);
        if(history.rowCount && history.rows[0].checksum !== checksum)
            throw Error('Migration checksum mismatch; restore reviewed 004 files.');
        if(!(await db.query('SELECT 1 FROM qgate_schema_migrations WHERE id=$1', ['003_access_foundation'])).rowCount)
            throw Error('Apply reviewed migration 003 first.');
        const conflicts: Record<string, { normalized: string; ids: number[] }[]> = {};
        if (!history.rowCount && mode !== 'down') {
            for (const field of ['username', 'email', 'employee_id']) {
                const duplicates = await db.query(`SELECT lower(${field}) normalized,array_agg(id ORDER BY id) ids
                    FROM users WHERE ${field} IS NOT NULL AND ${field}<>''
                    GROUP BY lower(${field}) HAVING count(*)>1 ORDER BY min(id)`);
                if (duplicates.rowCount) conflicts[field] = duplicates.rows;
            }
        }
        if(mode === 'dry-run')
            return { mode, applied: !!history.rowCount, ...(Object.keys(conflicts).length ? { ready: false, conflicts } : {}) };
        if (Object.keys(conflicts).length) throw Error('Duplicate account identifiers require reconciliation before migration 004.');
        if(mode === 'apply' && !history.rowCount) {
            await db.query(up);
            await db.query('INSERT INTO qgate_schema_migrations(id,checksum,rollback_snapshot) VALUES($1,$2,$3)', [id, checksum, 'guarded-by-004-down']);
        }
        if(mode === 'down' && history.rowCount) {
            await db.query('LOCK TABLE users,roles,role_permissions,role_menus,role_area_scopes,menu_registry,audit_logs,user_import_operations IN ACCESS EXCLUSIVE MODE');
            await db.query(down);
            await db.query('DELETE FROM qgate_schema_migrations WHERE id=$1', [id]);
        }
        await db.query('COMMIT');
        return { mode, applied: mode === 'apply' };
    }
    catch(e) {
        if(mode !== 'dry-run')
            await db.query('ROLLBACK');
        throw e;
    }
    finally {
        db.release();
    }
}
