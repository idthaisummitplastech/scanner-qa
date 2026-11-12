import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { Pool } from 'pg';
import { randomUUID } from 'crypto';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import bcrypt from 'bcryptjs';
import { initDb, pool } from '../db';
import { accessPool, getAccessUser } from '../access/repository';
import { runAccessMigration, seedAccess } from '../access/migration';
import { runAdministrationMigration } from '../access/administrationMigration';
import { JWT_SECRET, getTestDatabaseUrl } from '../config';
import rolesRouter from '../routes/roles';
import usersRouter from '../routes/users';
import meRouter from '../routes/me';
import authRouter from '../routes/auth';
import { userTemplate, previewImport, commitImport } from '../access/userImport';
const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)('Stage 3 real PostgreSQL tests 2a/2b', () => {
    const schema = 'stage3_' + randomUUID().replaceAll('-', '');
    let db: Pool, admin: Pool;
    let token: string, sa: number, operator: number;
    let assembly: number;
    const app = express();
    app.use(express.json());
    app.use('/api/roles', rolesRouter);
    app.use('/api/users', usersRouter);
    app.use('/api/me', meRouter);
    app.use('/api/auth', authRouter);
    const api = (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: unknown, auth = token) => { const call = request(app)[method](path).set('Authorization', 'Bearer ' + auth); return body === undefined ? call : call.send(body); };
    const role = (name: string, permissions: string[] = [], menus: string[] = [], extra: Record<string, unknown> = {}) => ({ name, permissions, menus, area_scopes: [], workstation_bound: false, requires_employee_id: false, is_active: true, ...extra });
    const workbook = async (name: string, rows: string[][]) => { const book = await userTemplate(); const sheet = book.getWorksheet('Users')!; rows.forEach((row, index) => sheet.getRow(index + 2).values = row); return { name, buffer: Buffer.from(await book.xlsx.writeBuffer()) }; };
    beforeAll(async () => { getTestDatabaseUrl(); admin = new Pool({ connectionString: url }); expect((await admin.query('SELECT current_database() name')).rows[0].name).toMatch(/_test$/); await admin.query('CREATE SCHEMA ' + schema); db = new Pool({ connectionString: url, options: '-c search_path=' + schema }); await initDb(db); await db.query("INSERT INTO computers(computer_code,name,is_active) VALUES('AS1-PC','Assembly',true)"); await runAccessMigration(db, 'apply'); expect(await runAdministrationMigration(db)).toEqual({ mode: 'dry-run', applied: false }); await runAdministrationMigration(db, 'apply'); await runAdministrationMigration(db, 'apply'); sa = (await db.query("SELECT id FROM roles WHERE name='Super Admin'")).rows[0].id; operator = (await db.query("SELECT id FROM roles WHERE name='Operator'")).rows[0].id; token = jwt.sign({ id: 1 }, JWT_SECRET); vi.spyOn(pool, 'query').mockImplementation(((...args: unknown[]) => Reflect.apply(db.query, db, args)) as typeof pool.query); vi.spyOn(pool, 'connect').mockImplementation((() => db.connect()) as typeof pool.connect); vi.spyOn(accessPool, 'query').mockImplementation(((...args: unknown[]) => Reflect.apply(db.query, db, args)) as typeof accessPool.query); }, 30000);
    afterAll(async () => {
        vi.restoreAllMocks(); await db?.end(); if(admin) {
            await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
            await admin.end();
        }
    });
    it('creates/copies/renames roles and immediately reflects active dropdown, policies and scope', async () => {
        const created = await api('post', '/api/roles', role('Operator Assembly', ['inspection.create', 'inspection.view_own', 'inspection.edit_own'], ['inspection.form', 'inspection.history'], { area_scopes: ['KIIC Assembly 1st Floor'] }));
        expect(created.status).toBe(201);
        assembly = created.body.role.id;
        expect((await api('get', '/api/users/roles')).body.roles.some((r: {
            id: number;
        }) => r.id === assembly)).toBe(true);
        const copy = await api('post', '/api/roles', { copy_from: assembly, name: 'Assembly Copy' });
        expect(copy.status).toBe(201);
        expect(copy.body.role.area_scopes).toEqual(['KIIC Assembly 1st Floor']);
        expect(copy.body.role.permissions).toEqual(created.body.role.permissions);
        expect((await api('put', '/api/roles/' + copy.body.role.id, { ...copy.body.role, name: 'Renamed Assembly', is_active: false })).status).toBe(200);
        expect((await api('get', '/api/users/roles')).body.roles.some((r: {
            id: number;
        }) => r.id === copy.body.role.id)).toBe(false);
        expect((await api('delete', '/api/roles/' + copy.body.role.id)).status).toBe(200);
        expect((await api('post', '/api/roles', role(' operator assembly '))).status).toBe(409);
    });
    it('enforces menu/permission consistency, allows no menus, rejects system/assigned deletion', async () => {
        expect((await api('post', '/api/roles', role('Invalid Menu', [], ['dashboard']))).status).toBe(400);
        const empty = await api('post', '/api/roles', role('No Menu'));
        expect(empty.status).toBe(201);
        expect((await api('delete', '/api/roles/' + sa)).status).toBe(409);
        const created = await api('post', '/api/users', { username: 'assembly.direct', name: 'Assembly Direct', role_id: assembly, password: 'StrongPass#2026' });
        expect(created.status).toBe(201);
        expect((await api('delete', '/api/roles/' + assembly)).status).toBe(409);
        expect((await api('post', '/api/users', { username: 'invalid.role', name: 'Invalid', role_id: 999999 })).status).toBe(404);
        expect((await api('post', '/api/users', { username: 'policy', name: 'Policy', role_id: operator })).status).toBe(400);
    });
    it('generates workbook per request with hidden exact named role range, Stop validation through row 2001 and 60+ roles', async () => {
        for(let i = 0; i < 65; i++)
            await db.query('INSERT INTO roles(name) VALUES($1)', ['Template Role ' + i]);
        const response = await api('get', '/api/users/template').buffer(true).parse((response, done) => { const chunks: Buffer[] = []; response.on('data', chunk => chunks.push(Buffer.from(chunk))); response.on('end', () => done(null, Buffer.concat(chunks))); });
        expect(response.status).toBe(200);
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(response.body as ExcelJS.Buffer);
        const list = book.getWorksheet('_Roles')!;
        expect(list.state).toBe('veryHidden');
        expect(list.rowCount).toBeGreaterThan(60);
        expect(list.getColumn(1).values).toContain('Operator Assembly');
        expect(book.definedNames.getRanges('ActiveRoles').ranges[0]).toContain('$A$' + list.rowCount);
        expect(book.getWorksheet('Users')!.getCell('D2001').dataValidation).toMatchObject({ type: 'list', errorStyle: 'stop', formulae: ['ActiveRoles'] });
        expect(book.getWorksheet('Petunjuk')).toBeTruthy();
        expect(book.getWorksheet('_Metadata')!.state).toBe('veryHidden');
        const current = await userTemplate();
        await db.query("UPDATE roles SET name='Assembly Updated' WHERE id=$1", [assembly]);
        const next = await userTemplate();
        expect(next.getWorksheet('_Roles')!.getColumn(1).values).toContain('Assembly Updated');
        expect(current.getWorksheet('_Roles')!.getColumn(1).values).toContain('Operator Assembly');
        await db.query("UPDATE roles SET name='Operator Assembly' WHERE id=$1", [assembly]);
    });
    it('previews read-only, warns stale metadata, identifies role/email/duplicate and dangerous formula errors per row', async () => {
        const file = await workbook('preview.xlsx', [
            ['fresh.one', 'fresh@example.com', 'Fresh', 'Operator Assembly', '', '', 'KIIC'],
            ['duplicate', 'dup@example.com', 'Dup', 'Operator Assembly', 'DUP', '', 'KIIC'],
            ['duplicate', 'dup@example.com', 'Dup2', 'Operator Assembly', 'DUP', '', 'KIIC'],
            ['missing', '', 'Missing', 'Unknown', '', '', 'KIIC'],
            ['badmail', 'bad-email', 'Bad', 'Operator Assembly', '', '', 'KIIC'],
            ['=FORMULA', '', 'Formula', 'Operator Assembly', '', '', 'KIIC'],
            ['+text', '', 'Plus', 'Operator Assembly', '', '', 'KIIC'],
            ['-text', '', 'Minus', 'Operator Assembly', '', '', 'KIIC'],
            ['@text', '', 'At', 'Operator Assembly', '', '', 'KIIC'],
            ['admin', '', 'Existing', 'Operator Assembly', '', '', 'KIIC'],
        ]);
        await db.query("INSERT INTO roles(name) VALUES('Catalog changed')");
        const actor = (await getAccessUser(1, db))!;
        const before = (await db.query('SELECT count(*)::int n FROM users')).rows[0].n;
        const result = await previewImport(file.buffer, actor);
        expect(result.warnings).toHaveLength(1);
        expect(result.rows[0].errors).toEqual([]);
        expect(result.rows.slice(1).every(row => row.errors.length > 0)).toBe(true);
        expect(result.rows[3].errors.join(' ')).toContain('tidak ditemukan atau nonaktif');
        expect((await db.query('SELECT count(*)::int n FROM users')).rows[0].n).toBe(before);
        const old = new ExcelJS.Workbook();
        old.addWorksheet('Users').addRow(['Username', 'Password']);
        await expect(previewImport(Buffer.from(await old.xlsx.writeBuffer()), actor)).rejects.toThrow(/Template lama/);
        const formula = await userTemplate();
        formula.getWorksheet('Users')!.getRow(2).values = ['formula', '', 'Formula', 'Operator Assembly', '', '', 'KIIC'];
        formula.getWorksheet('Users')!.getCell('A2').value = { formula: '1+1', result: 2 };
        expect((await previewImport(Buffer.from(await formula.xlsx.writeBuffer()), actor)).rows[0].errors.join(' ')).toContain('formula');
    });
    it('commits selected rows once under simultaneous retry and never persists/replays secrets', async () => {
        const file = await workbook('import.xlsx', [['imported.one', 'imported@example.com', 'Imported', 'Operator Assembly', '', '', 'KIIC']]);
        const preview = await api('post', '/api/users/import/preview').attach('file', file.buffer, file.name);
        expect(preview.status).toBe(200);
        const body = { preview_token: preview.body.preview_token, selected_rows: [2], operation_id: randomUUID(), filename: file.name };
        const [a, b] = await Promise.all([api('post', '/api/users/import/commit', body), api('post', '/api/users/import/commit', body)]);
        expect(a.status).toBe(200);
        expect(b.status).toBe(200);
        expect([a, b].filter(r => r.body.credentials.length === 1)).toHaveLength(1);
        const secret = [a, b].find(r => r.body.credentials.length)!.body.credentials[0].temporary_password;
        const user = (await db.query("SELECT * FROM users WHERE username='imported.one'")).rows[0];
        expect(user.must_change_password).toBe(true);
        expect(await bcrypt.compare(secret, user.password_hash)).toBe(true);
        expect(secret.length).toBeGreaterThan(25);
        expect((await api('get', '/api/users/import/status/' + body.operation_id)).body.status).toBe('completed');
        const expired = jwt.sign({ ...(jwt.decode(body.preview_token) as jwt.JwtPayload), exp: Math.floor(Date.now() / 1000) - 60 }, JWT_SECRET);
        const replay = await api('post', '/api/users/import/commit', { ...body, preview_token: expired });
        expect(replay.status).toBe(200);
        expect(replay.body.credentials).toEqual([]);
        expect((await api('post', '/api/users/import/commit', { ...body, preview_token: expired, operation_id: randomUUID() })).status).toBe(400);
        const audit = (await db.query("SELECT * FROM audit_logs WHERE action='user.import'")).rows;
        expect(audit).toHaveLength(1);
        expect(JSON.stringify(audit)).not.toContain(secret);
        expect(JSON.stringify((await db.query('SELECT * FROM user_import_operations')).rows)).not.toContain(secret);
        const login = await api('post', '/api/auth/login', { username: user.username, password: secret });
        expect(login.status).toBe(200);
        expect(login.body.user.landing_route).toBe('/profile');
        expect((await api('get', '/api/roles', undefined, login.body.token)).body.code).toBe('must_change_password');
        const change = await api('put', '/api/auth/change-password', { current_password: secret, new_password: 'ChangedPass#2026' }, login.body.token);
        expect(change.status).toBe(200);
        expect((await api('get', '/api/roles', undefined, login.body.token)).status).toBe(403);
    });
    it('does not block role mutations while imported passwords are being prepared', async () => {
        const actor = (await getAccessUser(1, db))!;
        const file = await workbook('hashing.xlsx', [['hash.preparing', '', 'Preparing', 'Operator Assembly', '', '', 'KIIC']]);
        const preview = await previewImport(file.buffer, actor);
        let release!: () => void, started!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const entered = new Promise<void>(resolve => { started = resolve; });
        const hashing = vi.spyOn(bcrypt, 'hash').mockImplementation((async () => { started(); await gate; return 'test-only-prepared-hash'; }) as never);
        const importing = commitImport(1, { preview_token: preview.preview_token, selected_rows: [2], operation_id: randomUUID() });
        try {
            await entered;
            expect((await api('post', '/api/roles', role('Available During Hashing'))).status).toBe(201);
        } finally { release(); hashing.mockRestore(); }
        expect((await importing).inserted).toBe(1);
    });
    it('revalidates stale roles and duplicates and rolls the entire import back including audit/receipt', async () => {
        const file = await workbook('rollback.xlsx', [['rollback.first', '', 'First', 'Operator Assembly', '', '', 'KIIC'], ['rollback.second', '', 'Second', 'Operator Assembly', '', '', 'KIIC']]);
        const actor = (await getAccessUser(1, db))!;
        const preview = await previewImport(file.buffer, actor);
        await db.query("INSERT INTO users(username,name,password_hash,role,role_id) VALUES('rollback.second','Conflict','hash','operator',$1)", [assembly]);
        const id = randomUUID();
        await expect(commitImport(1, { preview_token: preview.preview_token, selected_rows: [2, 3], operation_id: id })).rejects.toThrow(/sudah digunakan/);
        expect((await db.query("SELECT * FROM users WHERE username='rollback.first'")).rowCount).toBe(0);
        expect((await db.query('SELECT * FROM user_import_operations WHERE operation_id=$1', [id])).rowCount).toBe(0);
        expect((await db.query("SELECT * FROM audit_logs WHERE entity_id=$1", [id])).rowCount).toBe(0);
        await db.query('UPDATE roles SET is_active=false WHERE id=$1', [assembly]);
        await expect(commitImport(1, { preview_token: preview.preview_token, selected_rows: [2], operation_id: randomUUID() })).rejects.toThrow(/nonaktif/);
        await db.query('UPDATE roles SET is_active=true WHERE id=$1', [assembly]);
    });
    it('enforces import-only access without CRUD and prevents permission/area escalation or higher account takeover', async () => {
        const importer = (await api('post', '/api/roles', role('Importer', ['user.import', 'inspection.create', 'inspection.view_own', 'inspection.edit_own'], ['user.manage'], { area_scopes: ['KIIC Assembly 1st Floor'] }))).body.role;
        const user = (await api('post', '/api/users', { username: 'importer', name: 'Importer', role_id: importer.id, password: 'StrongPass#2026' })).body.user;
        const auth = jwt.sign({ id: user.id }, JWT_SECRET);
        expect((await api('get', '/api/me/menus', undefined, auth)).body.menus.map((m: {
            key: string;
        }) => m.key)).toEqual(['user.manage']);
        expect((await api('get', '/api/users/template', undefined, auth)).status).toBe(200);
        expect((await api('get', '/api/users', undefined, auth)).status).toBe(403);
        expect((await api('post', '/api/users', { username: 'no', name: 'No', role_id: assembly }, auth)).status).toBe(403);
        const valid = await workbook('limited.xlsx', [['limited.import', '', 'Limited', 'Operator Assembly', '', '', 'KIIC']]);
        const preview = await api('post', '/api/users/import/preview', undefined, auth).attach('file', valid.buffer, valid.name);
        expect(preview.body.rows[0].errors).toEqual([]);
        expect((await api('post', '/api/users/import/commit', { preview_token: preview.body.preview_token, selected_rows: [2], operation_id: randomUUID() }, auth)).status).toBe(200);
        const elevated = await workbook('elevated.xlsx', [['forbidden', '', 'Forbidden', 'Super Admin', '', '', 'KIIC']]);
        expect((await api('post', '/api/users/import/preview', undefined, auth).attach('file', elevated.buffer, elevated.name)).body.rows[0].errors.join(' ')).toContain('lebih tinggi');
        const limitedRole = (await api('post', '/api/roles', role('Limited Manager', ['role.manage', 'user.manage'], ['role.manage', 'user.manage'], { area_scopes: ['KIIC Assembly 1st Floor'] }))).body.role;
        const limited = (await api('post', '/api/users', { username: 'limited.manager', name: 'Limited', role_id: limitedRole.id, password: 'StrongPass#2026' })).body.user;
        const limitedToken = jwt.sign({ id: limited.id }, JWT_SECRET);
        expect((await api('post', '/api/roles', role('Broader scope', ['role.manage'], ['role.manage']), limitedToken)).status).toBe(403);
        expect((await api('put', '/api/users/1/reset-password', { new_password: 'Takeover#2026' }, limitedToken)).status).toBe(403);
        expect((await api('put', '/api/roles/' + sa, role('Super Admin'), limitedToken)).status).toBe(403);
    });
    it('applies menu and permission changes immediately to an existing session and denies unchecked direct URLs', async () => {
        const view = (await api('post', '/api/roles', role('Menu Viewer', ['user.manage'], ['user.manage']))).body.role;
        const account = (await api('post', '/api/users', { username: 'menu.viewer', name: 'Viewer', role_id: view.id, password: 'StrongPass#2026' })).body.user;
        const auth = jwt.sign({ id: account.id }, JWT_SECRET);
        expect((await api('get', '/api/users', undefined, auth)).status).toBe(200);
        await api('put', '/api/roles/' + view.id, { ...view, menus: [] });
        expect((await api('get', '/api/me/menus', undefined, auth)).body.menus).toEqual([]);
        expect((await api('get', '/api/users', undefined, auth)).status).toBe(403);
        await api('put', '/api/roles/' + view.id, { ...view, menus: ['user.manage'] });
        expect((await api('get', '/api/users', undefined, auth)).status).toBe(200);
        await api('put', '/api/roles/' + view.id, { ...view, permissions: [], menus: [] });
        expect((await api('get', '/api/users', undefined, auth)).status).toBe(403);
    });
    it('returns accessible parents automatically and hides empty or unavailable menu branches', async () => {
        await db.query("INSERT INTO menu_registry(key,label,route,sort_order,is_available) VALUES('qa.parent','QA Reports','/reports',0,true)");
        await db.query("UPDATE menu_registry SET parent_key='qa.parent' WHERE key='scan_logs'");
        try {
            const created = await api('post', '/api/roles', role('Tree reader', ['scan_logs.view_all'], ['scan_logs']));
            expect(created.status).toBe(201);
            const account = await api('post', '/api/users', { username: 'tree.reader', name: 'Tree Reader', role_id: created.body.role.id, password: 'StrongPass#2026' });
            expect(account.status).toBe(201);
            const auth = jwt.sign({ id: account.body.user.id }, JWT_SECRET);
            expect((await api('get', '/api/me/menus', undefined, auth)).body.menus.map((m: {key: string}) => m.key)).toEqual(['qa.parent', 'scan_logs']);
            expect((await getAccessUser(account.body.user.id, db))!.landing_route).toBe('/logs');
            await db.query("UPDATE menu_registry SET is_available=false WHERE key='scan_logs'");
            expect((await api('get', '/api/me/menus', undefined, auth)).body.menus).toEqual([]);
            await db.query("UPDATE menu_registry SET is_available=true WHERE key='scan_logs'");
            await db.query("UPDATE menu_registry SET is_active=false WHERE key='qa.parent'");
            expect((await api('get', '/api/me/menus', undefined, auth)).body.menus).toEqual([]);
            expect((await api('delete', '/api/users/' + account.body.user.id)).status).toBe(200);
            expect((await api('delete', '/api/roles/' + created.body.role.id)).status).toBe(200);
        } finally {
            await db.query("UPDATE menu_registry SET parent_key=NULL,is_available=true WHERE key='scan_logs'");
            await db.query("DELETE FROM menu_registry WHERE key='qa.parent'");
        }
    });
    it('serializes concurrent last-Super-Admin demotions, prevents immutable grant reduction and audits atomic mutations', async () => {
        const before = (await api('get', '/api/roles/' + sa)).body.role;
        expect([400, 409]).toContain((await api('put', '/api/roles/' + sa, { ...before, permissions: before.permissions.filter((p: string) => p !== 'role.manage') })).status);
        const second = (await api('post', '/api/users', { username: 'second.sa', name: 'Second SA', role_id: sa, password: 'StrongPass#2026' })).body.user;
        const results = await Promise.all([api('put', '/api/users/1', { role_id: assembly }), api('put', '/api/users/' + second.id, { role_id: assembly })]);
        expect(results.filter(r => r.status === 200)).toHaveLength(1);
        expect(results.filter(r => [403, 409].includes(r.status))).toHaveLength(1);
        const remaining = (await db.query('SELECT id FROM users WHERE role_id=$1', [sa])).rows[0].id;
        const current = jwt.sign({ id: remaining }, JWT_SECRET);
        expect((await api('put', '/api/users/' + remaining, { is_active: false }, current)).status).toBe(409);
        await db.query('UPDATE users SET role_id=$1 WHERE id=1', [sa]);
        expect((await db.query("SELECT * FROM audit_logs WHERE action='user.update'")).rowCount).toBeGreaterThan(0);
        const serialized = JSON.stringify((await db.query('SELECT * FROM audit_logs')).rows);
        expect(serialized).not.toContain('password_hash');
        expect(serialized).not.toContain('StrongPass#2026');
    });
    it('seeds new menus only to Super Admin idempotently and paginates bounded growing lists', async () => {
        await db.query("DELETE FROM role_menus WHERE menu_key='audit.log'");
        const client = await db.connect();
        try {
            await seedAccess(client);
            await seedAccess(client);
        }
        finally {
            client.release();
        }
        expect((await db.query("SELECT role_id FROM role_menus WHERE menu_key='audit.log'")).rows).toEqual([{ role_id: sa }]);
        const list = await api('get', '/api/roles');
        expect(list.body.roles).toHaveLength(20);
        expect(list.body.limit).toBe(20);
        expect((await api('get', '/api/roles?limit=101')).status).toBe(400);
        expect((await api('get', '/api/users?limit=101')).status).toBe(400);
        await expect(runAdministrationMigration(db, 'down')).rejects.toThrow(/Unsafe rollback/);
    });
});
