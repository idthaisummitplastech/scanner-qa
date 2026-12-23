import type { PoolClient } from 'pg';
import { pool } from '../db';
import { getAccessUser, AccessUser } from './repository';
import { invalidateAccessUserCache } from './cache';
import { hasPermission } from './catalog';
import { mapResiliencePgError } from '../utils/dbResilience';

let cachedAuditHasPlantCol: boolean | null = null;
export class AccessError extends Error {
    constructor(public status: number, message: string) { super(message); }
}
export const fail = (status: number, message: string): never => { throw new AccessError(status, message); };
export const areaReferences = ['KIIC Incoming Floor', 'KIIC Assembly 1st Floor', 'KIIC Assy and Bulb 2nd Floor', 'KIIC Painting and Buffing Floor', 'KIIC Injection Floor', 'KIIC Laser Scoring Floor', 'PT. Frina', 'PT. MJI', 'PT. Senopati', 'PT. MMKI'];
export async function getKnownAreas(db: Pick<PoolClient, 'query'> = pool): Promise<{ id: number | null; name: string; is_active: boolean }[]> {
    const tbl = await db.query("SELECT to_regclass(current_schema() || '.inspection_working_areas') AS tbl");
    if (!tbl.rows[0]?.tbl) {
        return areaReferences.map(name => ({ id: null, name, is_active: true }));
    }
    const res = await db.query('SELECT id, name, is_active FROM inspection_working_areas ORDER BY sort_order ASC, lower(name) ASC');
    return res.rows;
}
export const userFields = 'id,username,email,name,role,role_id,employee_id,plant,assigned_computer_code,is_active,mfa_enabled,must_change_password,created_at,updated_at';
export function pageParams(query: Record<string, unknown>) {
    const page = Number(query.page ?? 1), limit = Number(query.limit ?? 20); if(!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
        fail(400, 'Paginasi tidak valid (maksimal 100 baris).'); return { page, limit, offset: (page - 1) * limit };
}
export function positiveId(value: unknown) {
    const id = Number(value); if(!Number.isSafeInteger(id) || id < 1)
        fail(400, 'ID tidak valid.'); return id;
}
function extractAuditPlant(before: unknown, after: unknown, explicitPlant?: string | null): 'KIIC' | 'GIIC' | 'CUSTOMER' | null {
    const candidates = [explicitPlant];
    for (const val of [after, before]) {
        if (val && typeof val === 'object') {
            const obj = val as Record<string, unknown>;
            if (typeof obj.plant === 'string') candidates.push(obj.plant);
            if (typeof obj.site_plant === 'string') candidates.push(obj.site_plant);
            if (obj.batch && typeof obj.batch === 'object') {
                const batchObj = obj.batch as Record<string, unknown>;
                if (typeof batchObj.plant === 'string') candidates.push(batchObj.plant);
            }
        }
    }
    for (const c of candidates) {
        if (c === 'KIIC' || c === 'GIIC' || c === 'CUSTOMER') return c;
    }
    return null;
}

export async function audit(
    db: PoolClient,
    actor: number,
    action: string,
    entity: string,
    id: string | number | null,
    before: unknown,
    after: unknown,
    explicitPlant?: string | null
) {
    const plant = extractAuditPlant(before, after, explicitPlant);
    const isRealPg = Boolean(
        (db as unknown as { connection?: unknown; processID?: unknown }).connection ||
        (db as unknown as { processID?: unknown }).processID !== undefined
    );
    let hasPlantCol = !isRealPg;
    if (isRealPg) {
        if (process.env.NODE_ENV !== 'test' && cachedAuditHasPlantCol === true) {
            hasPlantCol = true;
        } else {
            const res = await db.query(
                `SELECT 1 FROM pg_attribute
                 WHERE attrelid = to_regclass(current_schema() || '.audit_logs')
                   AND attname = 'plant'
                   AND NOT attisdropped`
            );
            hasPlantCol = Boolean(res.rowCount);
            if (process.env.NODE_ENV !== 'test' && hasPlantCol) {
                cachedAuditHasPlantCol = true;
            }
        }
    }
    if (hasPlantCol) {
        await db.query(
            'INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,before_value,after_value,plant) VALUES($1,$2,$3,$4,$5,$6,$7)',
            [actor, action, entity, id, JSON.stringify(before), JSON.stringify(after), plant]
        );
    } else {
        await db.query(
            'INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,before_value,after_value) VALUES($1,$2,$3,$4,$5,$6)',
            [actor, action, entity, id, JSON.stringify(before), JSON.stringify(after)]
        );
    }
}
export async function mutation<T>(actorId: number, permission: string, menu: string, work: (db: PoolClient, actor: AccessUser) => Promise<T>): Promise<T> {
    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(716239003)');
        const actor = await getAccessUser(actorId, db);
        if(!actor || actor.must_change_password || !hasPermission(actor.permissions, permission) || !actor.menus.some(m => m.key === menu))
            fail(403, 'Akses Anda telah berubah. Muat ulang halaman.');
        const result = await work(db, actor!);
        await assertManagers(db);
        await db.query('COMMIT');
        invalidateAccessUserCache();
        return result;
    }
    catch(e) {
        await db.query('ROLLBACK');
        throw e;
    }
    finally {
        db.release();
    }
}
export async function assertManagers(db: PoolClient) {
    const result = await db.query(`SELECT
 EXISTS(SELECT 1 FROM users u JOIN roles r ON r.id=u.role_id WHERE u.is_active AND r.is_active AND r.is_system AND r.name='Super Admin') sa,
 EXISTS(SELECT 1 FROM users u JOIN roles r ON r.id=u.role_id JOIN role_permissions rp ON rp.role_id=r.id JOIN permissions p ON p.id=rp.permission_id JOIN role_menus rm ON rm.role_id=r.id JOIN menu_registry m ON m.key=rm.menu_key WHERE u.is_active AND r.is_active AND p.key='role.manage' AND m.key='role.manage' AND m.is_active AND m.is_available AND (NOT r.requires_employee_id OR nullif(btrim(u.employee_id),'') IS NOT NULL) AND (NOT r.workstation_bound OR EXISTS(SELECT 1 FROM computers c WHERE c.computer_code=u.assigned_computer_code AND c.is_active))) manager`);
    if(!result.rows[0].sa || !result.rows[0].manager)
        fail(409, 'Super Admin terakhir dan akun pengelola role dengan menu aktif harus tetap tersedia.');
}
export async function roleDetail(db: Pick<PoolClient, 'query'>, id: number) { const result = await db.query(`SELECT r.*, (SELECT count(*)::int FROM users u WHERE u.role_id=r.id) user_count, ARRAY(SELECT p.key FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=r.id ORDER BY p.key) permissions, ARRAY(SELECT menu_key FROM role_menus WHERE role_id=r.id ORDER BY menu_key) menus, ARRAY(SELECT area_reference FROM role_area_scopes WHERE role_id=r.id ORDER BY area_reference) area_scopes FROM roles r WHERE r.id=$1`, [id]); return result.rows[0] || fail(404, 'Role tidak ditemukan.'); }
export async function assertAssignable(db: PoolClient, actor: AccessUser, role: {
    permissions: string[];
    area_scopes: string[];
}) {
    if(role.permissions.some(p => !hasPermission(actor.permissions, p)))
        fail(403, 'Anda tidak dapat memberikan atau mengubah izin lebih tinggi.'); const own = (await db.query('SELECT area_reference FROM role_area_scopes WHERE role_id=$1', [actor.role_id])).rows.map(r => r.area_reference); if(own.length && (!role.area_scopes.length || role.area_scopes.some(a => !own.includes(a))))
        fail(403, 'Lingkup area tidak boleh lebih luas dari milik Anda.');
}
export async function assertTarget(db: PoolClient, actor: AccessUser, id: number) { const result = await db.query('SELECT ' + userFields + ' FROM users WHERE id=$1', [id]); const target = result.rows[0] || fail(404, 'User tidak ditemukan.'); await assertAssignable(db, actor, await roleDetail(db, target.role_id)); return target; }
export function errorResponse(error: unknown) {
    if(error instanceof AccessError)
        return { status: error.status, message: error.message };
    const resilienceErr = mapResiliencePgError(error);
    if (resilienceErr)
        return { status: resilienceErr.status, message: resilienceErr.message };
    const code = (error as {
            code?: string;
        })?.code; if(code === '23505')
        return { status: 409, message: 'Nama, username, email, atau Employee ID sudah digunakan.' }; if(code === '23503' || code === '23514')
        return { status: 409, message: 'Perubahan ditolak karena masih dipakai atau akan menghilangkan akses pengelola terakhir.' }; return { status: 500, message: 'Perubahan gagal. Silakan coba lagi.' };
}
