import ExcelJS from 'exceljs';
import { createHash, randomBytes } from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import type { PoolClient } from 'pg';
import { pool } from '../db';
import { JWT_SECRET } from '../config';
import type { AccessUser } from './repository';
import { hasPermission } from './catalog';
import { AccessError, audit, fail, mutation } from './administration';
import { insertUser, normalizeUser, UserInput, validateUser } from './userPolicy';
import { validateXlsxArchive } from './xlsxArchive';
export const templateVersion = 'qgate-users-v3';
export const importHeaders = ['Username', 'Email', 'Name', 'Role', 'Employee ID', 'Assigned PC Line', 'Plant'];
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export async function activeRoles(db: Pick<PoolClient, 'query'> = pool) { return (await db.query('SELECT id,name,workstation_bound,requires_employee_id FROM roles WHERE is_active ORDER BY lower(name),id')).rows; }
export async function activeRolesForActor(actor: AccessUser, db: Pick<PoolClient, 'query'> = pool) {
    const [rolesRes, actorScopesRes] = await Promise.all([
        db.query(
            `SELECT r.id, r.name, r.workstation_bound, r.requires_employee_id,
                    ARRAY(SELECT p.key FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = r.id) AS permissions,
                    ARRAY(SELECT ras.area_reference FROM role_area_scopes ras WHERE ras.role_id = r.id) AS area_scopes
             FROM roles r
             WHERE r.is_active
             ORDER BY lower(r.name), r.id`
        ),
        db.query('SELECT area_reference FROM role_area_scopes WHERE role_id = $1', [actor.role_id]),
    ]);
    const ownScopes: string[] = actorScopesRes.rows.map((r: { area_reference: string }) => r.area_reference);
    return (
        rolesRes.rows as Array<{
            id: number;
            name: string;
            workstation_bound: boolean;
            requires_employee_id: boolean;
            permissions: string[];
            area_scopes: string[];
        }>
    ).map((role) => {
        const permOk = !(role.permissions || []).some((p) => !hasPermission(actor.permissions, p));
        const scopeOk =
            !ownScopes.length ||
            (Boolean(role.area_scopes?.length) &&
                role.area_scopes.every((a) => ownScopes.includes(a)));
        return {
            id: role.id,
            name: role.name,
            workstation_bound: role.workstation_bound,
            requires_employee_id: role.requires_employee_id,
            assignable: permOk && scopeOk,
        };
    });
}
export async function userTemplate() {
    const roles = await activeRoles();
    if(!roles.length)
        fail(409, 'Belum ada role aktif.');
    const workbook = new ExcelJS.Workbook();
    const users = workbook.addWorksheet('Users');
    users.addRow(importHeaders);
    users.columns = importHeaders.map(() => ({ width: 28 }));
    users.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    users.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    users.views = [{ state: 'frozen', ySplit: 1 }];
    const list = workbook.addWorksheet('_Roles', { state: 'veryHidden' });
    for(const role of roles)
        list.addRow([role.name]);
    workbook.definedNames.add("'_Roles'!$A$1:$A$" + roles.length, 'ActiveRoles');
    for(let row = 2; row <= 2001; row++) {
        users.getCell(row, 4).dataValidation = { type: 'list', allowBlank: false, formulae: ['ActiveRoles'], showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Role tidak valid', error: 'Pilih role aktif dari dropdown.' };
    }
    const instructions = workbook.addWorksheet('Petunjuk');
    instructions.getColumn(1).width = 110;
    for(const line of ['Isi sheet Users, mulai baris 2. Maksimal 2.000 user; hanya .xlsx maksimal 5 MB.', 'Username dan Name wajib. Role wajib dipilih dari dropdown aktif. Plant: KIIC, GIIC, atau CUSTOMER (default KIIC).', 'Employee ID dan workstation aktif wajib hanya jika kebijakan role mensyaratkan. Email opsional, harus valid dan unik.', 'Jangan menulis password atau formula. Password sementara acak tampil sekali setelah impor dan wajib diganti saat login pertama.', 'Unggah untuk pratinjau tanpa menyimpan, pilih baris siap, lalu impor. Unduh ulang template jika role berubah.'])
        instructions.addRow([line]);
    const meta = workbook.addWorksheet('_Metadata', { state: 'veryHidden' });
    meta.addRow(['version', templateVersion]);
    meta.addRow(['catalog_hash', hash(roles)]);
    return workbook;
}
export interface PreviewRow {
    row: number;
    input: Record<string, unknown>;
    user?: UserInput;
    errors: string[];
}
export async function previewImport(buffer: Buffer, actor: AccessUser) {
    validateXlsxArchive(buffer);
    const workbook = new ExcelJS.Workbook();
    try {
        await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    }
    catch {
        fail(400, 'File Excel tidak dapat dibaca. Gunakan template .xlsx terbaru.');
    }
    const sheet = workbook.getWorksheet('Users') || workbook.worksheets[0];
    if(!sheet)
        fail(400, 'Sheet Users tidak ditemukan.');
    if(sheet.rowCount > 2001 || sheet.columnCount > 30)
        fail(400, 'Maksimal 2.000 baris dan 30 kolom.');
    const headers: string[] = [];
    sheet.getRow(1).eachCell((cell, index) => { headers[index - 1] = cell.text.trim(); });
    if(headers.some(h => /password/i.test(h)))
        fail(409, 'Template lama berisi password tidak didukung. Unduh template terbaru tanpa password.');
    if(importHeaders.some(h => !headers.includes(h)))
        fail(400, 'Header template tidak lengkap. Unduh template terbaru.');
    const roles = await activeRoles();
    const metadata = workbook.getWorksheet('_Metadata');
    const warnings: string[] = [];
    if(metadata?.getCell('B1').text !== templateVersion || metadata?.getCell('B2').text !== hash(roles))
        warnings.push('Versi atau katalog role berubah. Unduh template terbaru; setiap baris tetap divalidasi terhadap role aktif saat ini.');
    const rows: PreviewRow[] = [];
    for(let index = 2; index <= sheet.rowCount; index++) {
        const row = sheet.getRow(index);
        if(!row.values || !row.hasValues)
            continue;
        const values: Record<string, string> = {};
        const errors: string[] = [];
        for(const header of importHeaders) {
            const cell = row.getCell(headers.indexOf(header) + 1);
            const value = cell.value;
            if(value !== null && value !== undefined && typeof value === 'object')
                errors.push(header + ': formula, hyperlink, atau nilai kompleks tidak didukung.');
            values[header] = cell.text.trim();
            if(/^[=+\-@]/.test(values[header]))
                errors.push(header + ': awalan teks berbahaya tidak diizinkan.');
        }
        if(Object.values(values).every(v => !v))
            continue;
        const role = roles.find(r => r.name.toLowerCase() === values.Role.toLowerCase());
        if(!role)
            errors.push("Role '" + values.Role + "' tidak ditemukan atau nonaktif. Unduh template terbaru.");
        const input = { username: values.Username, email: values.Email, name: values.Name, role_id: role?.id, role_name: role?.name || values.Role, employee_id: values['Employee ID'], assigned_computer_code: values['Assigned PC Line'], plant: values.Plant };
        rows.push({ row: index, input, errors });
    }
    if(!rows.length)
        fail(400, 'Tidak ada baris user dalam file.');
    const db = await pool.connect();
    try {
        await db.query('BEGIN READ ONLY');
        for(const row of rows) {
            try {
                row.user = normalizeUser(row.input);
                await validateUser(db, actor, row.user);
            }
            catch(e) {
                if (!(e instanceof AccessError)) throw e;
                row.errors.push(e.message);
            }
        }
        await db.query('ROLLBACK');
    }
    catch (error) {
        await db.query('ROLLBACK');
        throw error;
    }
    finally {
        db.release();
    }
    for(const field of ['username', 'email', 'employee_id'] as const) {
        const counts = new Map<string, number>();
        for(const row of rows) {
            const value = String(row.user?.[field] || row.input[field] || '').toLowerCase();
            if(value)
                counts.set(value, (counts.get(value) || 0) + 1);
        }
        for(const row of rows) {
            const value = String(row.user?.[field] || row.input[field] || '').toLowerCase();
            if(value && (counts.get(value) || 0) > 1)
                row.errors.push(field + ' duplikat di file.');
        }
    }
    const token = jwt.sign({ stage: 'user-import-preview', actor: actor.id, rows: rows.map(r => ({ row: r.row, input: r.input, valid: !r.errors.length })) }, JWT_SECRET, { expiresIn: '30m' });
    return { rows, warnings, preview_token: token };
}
export async function commitImport(actorId: number, body: Record<string, unknown>) {
    if(typeof body.operation_id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.operation_id))
        fail(400, 'operation_id UUID v4 wajib.');
    if(!Array.isArray(body.selected_rows) || !body.selected_rows.length || body.selected_rows.length > 2000 || body.selected_rows.some(r => !Number.isSafeInteger(r)))
        fail(400, 'Pilih baris siap yang akan diimpor.');
    const selected = [...new Set(body.selected_rows as number[])].sort((a, b) => a - b);
    let payload: jwt.JwtPayload;
    try {
        const decoded = jwt.verify(String(body.preview_token), JWT_SECRET, { ignoreExpiration: true });
        if(typeof decoded === 'string' || decoded.stage !== 'user-import-preview' || decoded.actor !== actorId)
            throw Error();
        payload = decoded;
    }
    catch {
        fail(400, 'Pratinjau kedaluwarsa/tidak valid. Unggah ulang file.');
    }
    const rows = payload!.rows as {
        row: number;
        input: Record<string, unknown>;
        valid: boolean;
    }[];
    const chosen = selected.map(id => rows.find(r => r.row === id));
    if(chosen.some(r => !r || !r.valid))
        fail(400, 'Hanya baris siap dari pratinjau dapat dipilih.');
    const digest = hash(chosen);
    const operationId = body.operation_id as string;
    const existing = (await pool.query('SELECT operation_id FROM user_import_operations WHERE operation_id=$1', [operationId])).rowCount;
    if (!existing && (!payload!.exp || payload!.exp <= Date.now() / 1000)) fail(400, 'Pratinjau kedaluwarsa. Unggah ulang file.');
    // Expensive password hashing must not hold the global administration transaction lock.
    const prepared: { user: UserInput; password: string; hash: string }[] = [];
    if (!existing) for (const row of chosen) {
        const user = normalizeUser(row!.input);
        const password = 'Qg!' + randomBytes(24).toString('base64url') + 'aA7';
        prepared.push({ user, password, hash: await bcrypt.hash(password, 10) });
    }
    return mutation(actorId, 'user.import', 'user.manage', async (db, actor) => {
        const receipt = (await db.query('SELECT * FROM user_import_operations WHERE operation_id=$1', [operationId])).rows[0];
        if(receipt) {
            if(receipt.actor_user_id !== actorId || receipt.request_hash !== digest)
                fail(409, 'Identitas operasi sudah dipakai untuk permintaan berbeda.');
            return { replayed: true, inserted: receipt.inserted_count, credentials: [], operation_id: operationId, message: 'Operasi sudah selesai. Password sementara tidak ditampilkan ulang.' };
        }
        const credentials: {
            username: string;
            temporary_password: string;
        }[] = [];
        if (prepared.length !== chosen.length) fail(409, 'Status operasi berubah. Periksa hasil dan unggah ulang jika diperlukan.');
        for (const item of prepared) {
            await insertUser(db, actor, item.user, item.hash, true);
            credentials.push({ username: item.user.username, temporary_password: item.password });
        }
        await db.query('INSERT INTO user_import_operations(operation_id,actor_user_id,request_hash,inserted_count) VALUES($1,$2,$3,$4)', [operationId, actorId, digest, credentials.length]);
        const filename = typeof body.filename === 'string' ? body.filename.replace(/[\r\n]/g, '').slice(0, 255) : 'users.xlsx';
        await audit(db, actorId, 'user.import', 'user_import', operationId, null, { filename, inserted: credentials.length, skipped: rows.length - credentials.length });
        return { replayed: false, operation_id: operationId, inserted: credentials.length, credentials, message: 'Impor berhasil. Simpan password sementara sekarang; hanya ditampilkan sekali.' };
    });
}
