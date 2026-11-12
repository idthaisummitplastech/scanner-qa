import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Pool } from 'pg';
import { randomUUID } from 'crypto';
import { initDb } from '../db';
import { runAccessMigration } from '../access/migration';
import { runAdministrationMigration } from '../access/administrationMigration';
import { getAccessUser, accessPool } from '../access/repository';
import { pool as appPool } from '../db';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../config';
import usersRouter from '../routes/users';
import authRouter from '../routes/auth';
const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)('Stage 2 isolated PostgreSQL migration', () => {
    const schema = 'stage2_' + randomUUID().replaceAll('-', '');
    let database: Pool;
    let admin: Pool;
    let operatorRoleId:number,adminRoleId:number;
    beforeAll(async () => {
        if (!decodeURIComponent(new URL(url!).pathname).endsWith('_test'))
            throw new Error('Target must end with _test');
        admin = new Pool({ connectionString: url });
        expect((await admin.query('SELECT current_database() name')).rows[0].name).toMatch(/_test$/);
        await admin.query('CREATE SCHEMA ' + schema);
        database = new Pool({ connectionString: url, options: '-c search_path=' + schema });
        await initDb(database);
        await database.query("INSERT INTO computers(computer_code,name) VALUES('LINE-01','Line 1')");
        await database.query(`INSERT INTO users(username,name,password_hash,role,employee_id,plant,assigned_computer_code,mfa_enabled,mfa_secret,must_change_password) VALUES
   ('legacy-op','Legacy','preserved-hash','operator','EMP1','GIIC','LINE-01',true,'preserved-secret',true),
   ('legacy-unassigned','Unassigned','hash2','operator',NULL,'KIIC',NULL,false,NULL,false),
   ('legacy-unknown','Unknown','hash3','custom-old',NULL,'KIIC',NULL,false,NULL,false),
   ('legacy-empty','Empty','hash4',NULL,NULL,'KIIC',NULL,false,NULL,false)`);
    });
    afterAll(async () => {
        await database?.end();
        if (admin) {
            await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
            await admin.end();
        }
    });
    it('dry-run is read-only and reports known, unknown and empty roles', async () => {
        const before = (await database.query('SELECT * FROM users ORDER BY id')).rows;
        const result = await runAccessMigration(database);
        expect(result.mapping.filter(u => u.target === 'Super Admin')).toHaveLength(1);
        expect(result.mapping.filter(u => u.target === 'Operator Migrasi')).toHaveLength(2);
        expect(result.unknown.map(u => u.role)).toEqual(['custom-old', null]);
        expect((await database.query("SELECT to_regclass(current_schema()||'.roles') role,to_regclass(current_schema()||'.qgate_schema_migrations') history")).rows[0]).toEqual({ role: null, history: null });
        expect((await database.query('SELECT * FROM users ORDER BY id')).rows).toEqual(before);
    });
    it('applies repeatedly without duplicating or modifying any legacy account fields', async () => {
        const before = (await database.query('SELECT * FROM users ORDER BY id')).rows;
        await runAccessMigration(database, 'apply');
        await runAccessMigration(database, 'apply');
        const after = (await database.query('SELECT * FROM users ORDER BY id')).rows.map(({ role_id, is_active, ...legacy }) => { expect(is_active).toBe(true); expect(role_id === null || Number.isInteger(role_id)).toBe(true); return legacy; });
        expect(after).toEqual(before);
        expect((await database.query('SELECT count(*)::int count FROM roles')).rows[0].count).toBe(5);
        expect((await database.query('SELECT count(*)::int count FROM menu_registry')).rows[0].count).toBe(13);
        expect((await database.query('SELECT count(*)::int count FROM users WHERE role_id IS NULL')).rows[0].count).toBe(2);
        expect((await database.query('SELECT count(*)::int count FROM qgate_schema_migrations')).rows[0].count).toBe(1);
        const result = await runAccessMigration(database, 'dry-run');
        expect(result.unknown).toHaveLength(2);
    });
    it('uses the real repository for menu availability, role flags and disabled accounts', async () => {
        const account = (await database.query("SELECT id FROM users WHERE username='legacy-op'")).rows[0].id;
        const access = await getAccessUser(account, database);
        expect(access!.role_name).toBe('Operator Migrasi');
        expect(access!.permissions).toContain('scan_logs.export');
        expect(access!.menus.map(m => m.key)).toEqual(['scanner', 'scan_logs']);
        expect(access!.landing_route).toBe('/profile');
        expect(access!.assigned_computer_code).toBe('LINE-01');
        await database.query('UPDATE users SET is_active=false WHERE id=$1', [account]);
        expect(await getAccessUser(account, database)).toBeNull();
        await database.query('UPDATE users SET is_active=true WHERE id=$1', [account]);
        await database.query("UPDATE roles SET is_active=false WHERE name='Operator Migrasi'");
        expect(await getAccessUser(account, database)).toBeNull();
        await database.query("UPDATE roles SET is_active=true WHERE name='Operator Migrasi'");
        const unassigned = (await database.query("SELECT id FROM users WHERE username='legacy-unassigned'")).rows[0].id;
        await database.query("UPDATE menu_registry SET is_active=false WHERE key='scanner'");
        expect((await getAccessUser(unassigned, database))!.landing_route).toBe('/logs');
        await database.query("UPDATE menu_registry SET is_active=false WHERE key='scan_logs'");
        expect((await getAccessUser(unassigned, database))!.landing_route).toBe('/profile');
        await database.query("UPDATE menu_registry SET is_active=true WHERE key IN ('scanner','scan_logs')");
        const unknown = (await database.query("SELECT id FROM users WHERE username='legacy-unknown'")).rows[0].id;
        expect(await getAccessUser(unknown, database)).toBeNull();
    });
    it('serializes simultaneous applies and detects history checksum mismatch', async () => {
        await Promise.all([runAccessMigration(database, 'apply'), runAccessMigration(database, 'apply')]);
        const old = (await database.query('SELECT checksum FROM qgate_schema_migrations')).rows[0].checksum;
        await database.query("UPDATE qgate_schema_migrations SET checksum='tampered'");
        await expect(runAccessMigration(database, 'apply')).rejects.toThrow(/checksum mismatch/);
        await expect(runAccessMigration(database, 'dry-run')).rejects.toThrow(/checksum mismatch/);
        await database.query('UPDATE qgate_schema_migrations SET checksum=$1', [old]);
    });
    it('preserves administrator menu/permission choices and refuses destructive rollback', async () => {
        await database.query("DELETE FROM role_menus WHERE role_id=(SELECT id FROM roles WHERE name='Operator Migrasi') AND menu_key='scan_logs'");
        await database.query("DELETE FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE name='Operator Migrasi') AND permission_id=(SELECT id FROM permissions WHERE key='scan_logs.export')");
        await runAccessMigration(database, 'apply');
        expect((await database.query("SELECT * FROM role_menus WHERE role_id=(SELECT id FROM roles WHERE name='Operator Migrasi') AND menu_key='scan_logs'")).rows).toEqual([]);
        expect((await database.query("SELECT * FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE name='Operator Migrasi') AND permission_id=(SELECT id FROM permissions WHERE key='scan_logs.export')")).rows).toEqual([]);
        await expect(runAccessMigration(database, 'down')).rejects.toThrow(/Unsafe rollback/);
        await database.query("INSERT INTO role_menus SELECT id,'scan_logs' FROM roles WHERE name='Operator Migrasi'");
        await database.query("INSERT INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p WHERE r.name='Operator Migrasi' AND p.key='scan_logs.export'");
    });
    it('rolls back safely and can apply again', async () => {
        let blocked = false;
        const rawClient = await database.connect();
        const proxy = new Proxy(rawClient, {
            get(target, key) {
                if (key === 'query') return async (...args: unknown[]) => {
                    if (!blocked && String(args[0]).startsWith('SELECT row_to_json')) {
                        const writer = new Pool({connectionString: url, options: '-c search_path=' + schema});
                        try {
                            await writer.query("SET lock_timeout='100ms'");
                            await expect(writer.query("UPDATE users SET name='concurrent writer' WHERE username='legacy-op'")).rejects.toMatchObject({code:'55P03'});
                            blocked = true;
                        } finally { await writer.end(); }
                    }
                    return Reflect.apply(target.query, target, args);
                };
                const value = Reflect.get(target, key);
                return typeof value === 'function' ? value.bind(target) : value;
            },
        });
        const connect = vi.spyOn(database, 'connect').mockResolvedValueOnce(proxy as never);
        await runAccessMigration(database, 'down');
        connect.mockRestore();
        expect(blocked).toBe(true);
        expect((await database.query("SELECT to_regclass(current_schema()||'.roles') value")).rows[0].value).toBeNull();
        expect((await database.query('SELECT role FROM users ORDER BY id')).rows.map(u => u.role)).toEqual(['admin', 'operator', 'operator', 'custom-old', null]);
        await runAccessMigration(database, 'apply');
        expect((await database.query('SELECT count(*)::int count FROM roles')).rows[0].count).toBe(5);
    });
    it('rejects a built-in role name collision without mapping accounts', async () => {
        await database.query("UPDATE roles SET is_system=false WHERE name='Operator Migrasi'");
        await expect(runAccessMigration(database, 'apply')).rejects.toThrow(/conflicts with a custom role/);
        await expect(runAccessMigration(database, 'dry-run')).rejects.toThrow(/conflicts with a custom role/);
        await database.query("UPDATE roles SET is_system=true WHERE name='Operator Migrasi'");
    });
    it('protects the last role administrator, including simultaneous demotions', async () => {
        const role = (await database.query("SELECT id FROM roles WHERE name='Operator'")).rows[0].id;
        for (const sql of ['UPDATE users SET is_active=false WHERE id=1','UPDATE users SET role_id='+role+' WHERE id=1','DELETE FROM users WHERE id=1']) {
            await expect(database.query(sql)).rejects.toMatchObject({code:'23514'});
        }
        const adminRole = (await database.query("SELECT id FROM roles WHERE name='Super Admin'")).rows[0].id;
        const second = (await database.query("INSERT INTO users(username,name,password_hash,role,role_id) VALUES('concurrent-admin','Concurrent','hash','admin',$1) RETURNING id",[adminRole])).rows[0].id;
        const results = await Promise.allSettled([
            database.query('UPDATE users SET role_id=$1 WHERE id=1',[role]),
            database.query('UPDATE users SET role_id=$1 WHERE id=$2',[role,second]),
        ]);
        expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1);
        expect(results.filter(result=>result.status==='rejected')).toHaveLength(1);
        await database.query('UPDATE users SET role_id=$1 WHERE id=ANY($2::int[])',[adminRole,[1,second]]);
        await database.query('DELETE FROM users WHERE id=$1',[second]);
    });
    it('creates login-ready accounts, preserves migrated role on edit, and revokes stale admin access on demotion', async () => {
        await runAdministrationMigration(database,'apply');
        operatorRoleId=(await database.query("SELECT id FROM roles WHERE name='Operator'")).rows[0].id;
        adminRoleId=(await database.query("SELECT id FROM roles WHERE name='Super Admin'")).rows[0].id;
        const connection = vi.spyOn(appPool,'connect').mockImplementation((()=>database.connect()) as typeof appPool.connect);
        const business = vi.spyOn(appPool, 'query').mockImplementation(((...args: unknown[]) => Reflect.apply(database.query, database, args)) as typeof appPool.query);
        const access = vi.spyOn(accessPool, 'query').mockImplementation(((...args: unknown[]) => Reflect.apply(database.query, database, args)) as typeof accessPool.query);
        try {
            const app = express();
            app.use(express.json());
            app.use('/api/users', usersRouter);
            app.use('/api/auth', authRouter);
            const adminToken = jwt.sign({ id: 1, role_id: adminRoleId }, JWT_SECRET);
            const old = (await database.query("SELECT id,role_id FROM users WHERE username='legacy-op'")).rows[0];
            const edit = await request(app).put('/api/users/' + old.id).set('Authorization', 'Bearer ' + adminToken).send({ name: 'Renamed only' });
            expect(edit.status).toBe(200);
            expect((await database.query('SELECT role_id FROM users WHERE id=$1', [old.id])).rows[0].role_id).toBe(old.role_id);
            const invalid = await request(app).post('/api/users').set('Authorization', 'Bearer ' + adminToken).send({ username: 'missing-station', name: 'Missing', role_id: operatorRoleId, employee_id: 'NEW1', password: 'StrongPass#2026' });
            expect(invalid.status).toBe(400);
            await database.query("UPDATE roles SET workstation_bound=false,requires_employee_id=true WHERE name='Operator'");
            const noEmployee = await request(app).post('/api/users').set('Authorization', 'Bearer ' + adminToken).send({ username: 'policy-no-id', name: 'Missing Employee', role_id: operatorRoleId, password: 'StrongPass#2026' });
            expect(noEmployee.status).toBe(400);
            const employeeOnly = await request(app).post('/api/users').set('Authorization', 'Bearer ' + adminToken).send({ username: 'policy-employee', name: 'Employee Only', role_id: operatorRoleId, employee_id: 'POL1', password: 'StrongPass#2026' });
            expect(employeeOnly.status).toBe(201);
            await database.query("UPDATE roles SET workstation_bound=true,requires_employee_id=false WHERE name='Operator'");
            const stationOnly = await request(app).post('/api/users').set('Authorization', 'Bearer ' + adminToken).send({ username: 'policy-station', name: 'Station Only', role_id: operatorRoleId, assigned_computer_code: 'LINE-01', password: 'StrongPass#2026' });
            expect(stationOnly.status).toBe(201);
            await database.query("UPDATE roles SET workstation_bound=true,requires_employee_id=true WHERE name='Operator'");
            const create = await request(app).post('/api/users').set('Authorization', 'Bearer ' + adminToken).send({ username: 'new-admin', name: 'New admin', role_id: adminRoleId, password: 'StrongPass#2026', employee_id: 'NEW2', assigned_computer_code: 'LINE-01' });
            expect(create.status).toBe(201);
            const login = await request(app).post('/api/auth/login').send({ username: 'new-admin', password: 'StrongPass#2026' });
            expect(login.status).toBe(200);
            expect(login.body.user.role_name).toBe('Super Admin');
            const demote = await request(app).put('/api/users/' + create.body.user.id).set('Authorization', 'Bearer ' + adminToken).send({ role_id: operatorRoleId });
            expect(demote.status).toBe(200);
            expect((await database.query('SELECT r.name FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1', [create.body.user.id])).rows[0].name).toBe('Operator');
            expect((await request(app).get('/api/users').set('Authorization', 'Bearer ' + login.body.token)).status).toBe(403);
            const opLogin = await request(app).post('/api/auth/login').send({ username: 'new-admin', password: 'StrongPass#2026' });
            expect(opLogin.status).toBe(200);
            expect(opLogin.body.user.landing_route).toBe('/scan');
        }
        finally {
            connection.mockRestore();
            business.mockRestore();
            access.mockRestore();
        }
    });
    it('denies privilege assignment and account takeover by a limited account manager', async () => {
        const connection = vi.spyOn(appPool,'connect').mockImplementation((()=>database.connect()) as typeof appPool.connect);
        const business = vi.spyOn(appPool, 'query').mockImplementation(((...args: unknown[]) => Reflect.apply(database.query, database, args)) as typeof appPool.query);
        const access = vi.spyOn(accessPool, 'query').mockImplementation(((...args: unknown[]) => Reflect.apply(database.query, database, args)) as typeof accessPool.query);
        try {
            const role = (await database.query("INSERT INTO roles(name) VALUES('Limited account manager') RETURNING id")).rows[0].id;
            await database.query("INSERT INTO role_permissions SELECT $1,permission_id FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE name='Operator')",[role]);
            await database.query("INSERT INTO role_permissions SELECT $1,id FROM permissions WHERE key='user.manage'",[role]);
            await database.query("INSERT INTO role_menus VALUES($1,'user.manage')",[role]);
            const manager = (await database.query("INSERT INTO users(username,name,password_hash,role,role_id) VALUES('limited-manager','Limited','hash','operator',$1) RETURNING id",[role])).rows[0].id;
            const token = jwt.sign({id:manager,role_id:adminRoleId},JWT_SECRET);
            const app = express();app.use(express.json());app.use('/api/users',usersRouter);
            const before=(await database.query('SELECT * FROM users ORDER BY id')).rows;
            const lower=(await database.query("SELECT id FROM users WHERE username='new-admin'")).rows[0].id;
            expect((await request(app).post('/api/users').set('Authorization','Bearer '+token).send({username:'forbidden-admin',name:'Forbidden',role_id:adminRoleId,password:'StrongPass#2026'})).status).toBe(403);
            expect((await request(app).put('/api/users/'+lower).set('Authorization','Bearer '+token).send({role_id:adminRoleId})).status).toBe(403);
            for (const [method,route,body] of [
                ['put','/1',{name:'taken over'}],
                ['put','/1/reset-password',{new_password:'StrongPass#2026'}],
                ['put','/1/reset-mfa',{}],
                ['delete','/1',{}],
            ] as const) {
                expect((await request(app)[method]('/api/users'+route).set('Authorization','Bearer '+token).send(body)).status).toBe(403);
            }
            expect((await database.query('SELECT * FROM users ORDER BY id')).rows).toEqual(before);
        } finally {connection.mockRestore();business.mockRestore();access.mockRestore();}
    });
});
