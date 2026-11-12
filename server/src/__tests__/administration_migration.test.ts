import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { randomUUID } from 'crypto';
import { initDb } from '../db';
import { runAccessMigration } from '../access/migration';
import { runAdministrationMigration } from '../access/administrationMigration';

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)('Migration004 preflight and rollback isolation', () => {
    const schema = 'migration4_' + randomUUID().replaceAll('-', '');
    let admin: Pool, database: Pool;
    beforeAll(async () => {
        if (!decodeURIComponent(new URL(url!).pathname).endsWith('_test')) throw Error('Unsafe target');
        admin = new Pool({ connectionString: url });
        expect((await admin.query('SELECT current_database() name')).rows[0].name).toMatch(/_test$/);
        await admin.query('CREATE SCHEMA ' + schema);
        database = new Pool({ connectionString: url, options: '-c search_path=' + schema });
        await initDb(database); await runAccessMigration(database, 'apply');
    });
    afterAll(async () => { await database?.end(); if (admin) { await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE'); await admin.end(); } });
    it('reports case-insensitive duplicates without writing migration state', async () => {
        await database.query("INSERT INTO users(username,email,name,password_hash,employee_id) VALUES('CaseUser','SAME@example.test','Case1','hash','CASE-ID'),('caseuser','same@example.test','Case2','hash','case-id')");
        const report = await runAdministrationMigration(database);
        expect(report.ready).toBe(false);
        expect(Object.keys(report.conflicts!)).toEqual(['username', 'email', 'employee_id']);
        expect((await database.query("SELECT to_regclass(current_schema()||'.user_import_operations') value")).rows[0].value).toBeNull();
        await expect(runAdministrationMigration(database, 'apply')).rejects.toThrow(/Duplicate account identifiers/);
        await database.query("DELETE FROM users WHERE username IN ('CaseUser','caseuser')");
    });
    it('holds table locks against external writes until a clean rollback commits', async () => {
        await runAdministrationMigration(database, 'apply'); await runAdministrationMigration(database, 'apply');
        let observed = false;
        const client = await database.connect();
        const adapter = { connect: async () => ({
            query: async (sql: string, ...args: unknown[]) => {
                if (sql.includes('-- Refuse destructive rollback')) {
                    const writer = await database.connect();
                    try {
                        await writer.query("SET lock_timeout='100ms'");
                        await expect(writer.query('INSERT INTO user_import_operations(operation_id,actor_user_id,request_hash,inserted_count) VALUES($1,1,$2,1)', [randomUUID(), 'test'])).rejects.toMatchObject({ code: '55P03' });
                        observed = true;
                    } finally { writer.release(); }
                }
                return Reflect.apply(client.query, client, [sql, ...args]);
            }, release: () => client.release(),
        }) };
        await runAdministrationMigration(adapter as unknown as Pool, 'down');
        expect(observed).toBe(true);
        expect((await database.query("SELECT to_regclass(current_schema()||'.user_import_operations') value")).rows[0].value).toBeNull();
        expect((await database.query("SELECT is_available FROM menu_registry WHERE key='role.manage'")).rows[0].is_available).toBe(false);
    });
});
