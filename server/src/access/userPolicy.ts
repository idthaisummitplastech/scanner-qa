import type { PoolClient } from 'pg';
import type { AccessUser } from './repository';
import { assertAssignable, fail, roleDetail, userFields } from './administration';
export interface UserInput {
    username: string;
    email: string | null;
    name: string;
    role_id: number;
    employee_id: string | null;
    assigned_computer_code: string | null;
    plant: string;
    customer_working_area_id?: number | null;
    is_active: boolean;
}
export function normalizeUser(input: Record<string, unknown>, before?: UserInput): UserInput {
    const value: Record<string, unknown> = { ...before, ...input };
    const text = (key: string, max: number, required = false) => {
        const v = value[key]; if(v !== undefined && v !== null && typeof v !== 'string')
            fail(400, key + ' harus teks.'); const s = typeof v === 'string' ? v.trim() : ''; if((required && !s) || s.length > max)
            fail(400, key + ' wajib/terlalu panjang.'); return s;
    };
    const employee_id = text('employee_id', 50) || null;
    const username = (text('username', 50) || employee_id || '').toLowerCase();
    if(!username || /\s/.test(username))
        fail(400, 'Username wajib diisi tanpa spasi.');
    const email = text('email', 100).toLowerCase() || null;
    if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        fail(400, 'Format email tidak valid.');
    if(!Number.isSafeInteger(value.role_id) || Number(value.role_id) < 1)
        fail(400, 'Pilih role aktif yang valid.');
    if(value.is_active !== undefined && typeof value.is_active !== 'boolean')
        fail(400, 'Status user tidak valid.');
    const plant = (text('plant', 20) || 'KIIC').toUpperCase();
    if(!['KIIC', 'GIIC', 'CUSTOMER'].includes(plant))
        fail(400, 'Plant harus KIIC, GIIC, atau CUSTOMER.');
    let customer_working_area_id: number | null = null;
    if (plant === 'CUSTOMER') {
        const rawArea = value.customer_working_area_id;
        if (rawArea !== undefined && rawArea !== null && rawArea !== '') {
            const parsed = Number(rawArea);
            if (!Number.isSafeInteger(parsed) || parsed < 1) {
                fail(400, 'Area Customer tidak valid.');
            }
            customer_working_area_id = parsed;
        }
    }
    return { username, email, name: text('name', 100, true), role_id: Number(value.role_id), employee_id, assigned_computer_code: text('assigned_computer_code', 50).toUpperCase() || null, plant, customer_working_area_id, is_active: value.is_active !== false };
}
export async function validateUser(db: PoolClient, actor: AccessUser, user: UserInput, id?: number) {
    const role = await roleDetail(db, user.role_id);
    if(!role.is_active)
        fail(400, 'Role tidak ditemukan atau nonaktif. Unduh template terbaru.');
    await assertAssignable(db, actor, role);
    if(role.requires_employee_id && !user.employee_id)
        fail(400, 'Employee ID wajib diisi untuk role ini.');
    if(role.workstation_bound && !(await db.query('SELECT 1 FROM computers WHERE computer_code=$1 AND is_active', [user.assigned_computer_code])).rowCount)
        fail(400, 'Workstation aktif wajib dipilih untuk role ini.');
    const duplicates = await db.query('SELECT id FROM users WHERE id<>$4 AND (lower(username)=lower($1) OR ($2::text IS NOT NULL AND lower(email)=lower($2)) OR ($3::text IS NOT NULL AND lower(employee_id)=lower($3))) LIMIT 1', [user.username, user.email, user.employee_id, id ?? 0]);
    if(duplicates.rowCount)
        fail(409, 'Username, email, atau Employee ID sudah digunakan.');
    return role;
}
export async function hasUserCustomerAreaColumn(db: Pick<PoolClient, 'query'>): Promise<boolean> {
    const isRealPg = Boolean(
        (db as unknown as { connection?: unknown; processID?: unknown }).connection ||
        (db as unknown as { processID?: unknown }).processID !== undefined ||
        typeof (db as unknown as { connect?: unknown }).connect === 'function'
    );
    if (!isRealPg) return false;
    const res = await db.query(
        `SELECT 1 FROM pg_attribute a
         JOIN pg_class c ON c.oid = a.attrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = current_schema()
           AND c.relname = 'users'
           AND a.attname = 'customer_working_area_id'
           AND NOT a.attisdropped`
    );
    return Boolean(res.rowCount);
}

export async function insertUser(db: PoolClient, actor: AccessUser, user: UserInput, hash: string, mustChange: boolean) {
    const role = await validateUser(db, actor, user);
    const hasCustCol = await hasUserCustomerAreaColumn(db);
    if (hasCustCol) {
        if (user.plant === 'CUSTOMER' && user.customer_working_area_id) {
            const areaCheck = await db.query(
                'SELECT id FROM inspection_working_areas WHERE id = $1 AND is_active',
                [user.customer_working_area_id]
            );
            if (!areaCheck.rowCount) fail(400, 'Area Customer tidak ditemukan atau tidak aktif.');
        }
        return (
            await db.query(
                'INSERT INTO users(username,email,name,role,role_id,employee_id,assigned_computer_code,plant,customer_working_area_id,is_active,password_hash,must_change_password,mfa_enabled) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,false) RETURNING ' +
                    userFields +
                    ',customer_working_area_id',
                [
                    user.username,
                    user.email,
                    user.name,
                    role.permissions.includes('role.manage') ? 'admin' : 'operator',
                    user.role_id,
                    user.employee_id,
                    user.assigned_computer_code,
                    user.plant,
                    user.plant === 'CUSTOMER' ? user.customer_working_area_id ?? null : null,
                    user.is_active,
                    hash,
                    mustChange,
                ]
            )
        ).rows[0];
    }
    return (
        await db.query(
            'INSERT INTO users(username,email,name,role,role_id,employee_id,assigned_computer_code,plant,is_active,password_hash,must_change_password,mfa_enabled) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,false) RETURNING ' +
                userFields,
            [
                user.username,
                user.email,
                user.name,
                role.permissions.includes('role.manage') ? 'admin' : 'operator',
                user.role_id,
                user.employee_id,
                user.assigned_computer_code,
                user.plant,
                user.is_active,
                hash,
                mustChange,
            ]
        )
    ).rows[0];
}
