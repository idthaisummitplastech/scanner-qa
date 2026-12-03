import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { Pool } from 'pg';
import { randomUUID } from 'crypto';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import { initDb, pool } from '../db';
import { accessPool } from '../access/repository';
import { runAccessMigration } from '../access/migration';
import { runAdministrationMigration } from '../access/administrationMigration';
import { runMastersMigration } from '../irq/mastersMigration';
import { JWT_SECRET, getTestDatabaseUrl } from '../config';
import rolesRouter from '../routes/roles';
import masterRouter from '../routes/master';
import irqRouter from '../routes/irq';
import meRouter from '../routes/me';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Stage 4 Data Master and Master Import PostgreSQL integration', () => {
    const schema = 'stage4_' + randomUUID().replaceAll('-', '');
    let admin: Pool, db: Pool;
    let saToken: string;

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/roles', rolesRouter);
    app.use('/api/master', masterRouter);
    app.use('/api/irq', irqRouter);
    app.use('/api/me', meRouter);

    const api = (
        method: 'get' | 'post' | 'put' | 'delete',
        path: string,
        body?: unknown,
        auth = saToken
    ) => {
        const req = request(app)[method](path).set('Authorization', 'Bearer ' + auth);
        return body === undefined ? req : req.send(body);
    };

    beforeAll(async () => {
        getTestDatabaseUrl();
        admin = new Pool({ connectionString: url });
        expect((await admin.query('SELECT current_database() name')).rows[0].name).toMatch(/_test$/);
        await admin.query('CREATE SCHEMA ' + schema);
        db = new Pool({ connectionString: url, options: '-c search_path=' + schema });

        await initDb(db);
        await runAccessMigration(db, 'apply');
        await runAdministrationMigration(db, 'apply');
        saToken = jwt.sign({ id: 1 }, JWT_SECRET);

        vi.spyOn(pool, 'query').mockImplementation(
            ((...args: unknown[]) => Reflect.apply(db.query, db, args)) as typeof pool.query
        );
        vi.spyOn(pool, 'connect').mockImplementation(
            (() => db.connect()) as typeof pool.connect
        );
        vi.spyOn(accessPool, 'query').mockImplementation(
            ((...args: unknown[]) => Reflect.apply(db.query, db, args)) as typeof accessPool.query
        );
    }, 30000);

    afterAll(async () => {
        vi.restoreAllMocks();
        await db?.end();
        if (admin) {
            await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
            await admin.end();
        }
    });

    it('runs migration 005 dry-run, apply, safe rollback, re-apply, and seeds all reference masters', async () => {
        expect(await runMastersMigration(db, 'dry-run')).toMatchObject({
            mode: 'dry-run',
            applied: false,
            ready: true,
        });
        expect(await runMastersMigration(db, 'apply')).toEqual({ mode: 'apply', applied: true });
        expect(await runMastersMigration(db, 'apply')).toEqual({ mode: 'apply', applied: true });

        // Clean rollback succeeds before mutations
        expect(await runMastersMigration(db, 'down')).toEqual({ mode: 'down', applied: false });
        expect(
            (await db.query("SELECT is_available FROM menu_registry WHERE key='master'")).rows[0]
                .is_available
        ).toBe(false);

        // Re-apply cleanly
        expect(await runMastersMigration(db, 'apply')).toEqual({ mode: 'apply', applied: true });
        expect(
            (await db.query("SELECT is_available FROM menu_registry WHERE key='master'")).rows[0]
                .is_available
        ).toBe(true);

        expect((await db.query('SELECT count(*)::int c FROM inspection_working_areas')).rows[0].c).toBe(10);
        expect((await db.query('SELECT count(*)::int c FROM inspection_shifts')).rows[0].c).toBe(2);
        expect((await db.query('SELECT count(*)::int c FROM inspection_types')).rows[0].c).toBe(4);
        expect((await db.query('SELECT count(*)::int c FROM inspection_methods')).rows[0].c).toBe(3);
        expect((await db.query('SELECT count(*)::int c FROM ng_types')).rows[0].c).toBe(73);
    });

    it('creates/edits part variants preserving leading zeros, syncs working areas and blocks unauthorized actors', async () => {
        // Unauthorized operator (Migrasi) gets 403 on /api/master/*
        const opRes = await db.query(
            "INSERT INTO users(username,name,password_hash,role,role_id) SELECT 'op.master','Op Master','hash','operator',id FROM roles WHERE name='Operator Migrasi' RETURNING id"
        );
        const opToken = jwt.sign({ id: opRes.rows[0].id }, JWT_SECRET);
        expect((await api('get', '/api/master/parts', undefined, opToken)).status).toBe(403);

        // Create part with leading zero and auto-link to AS1 area
        const createPartRes = await api('post', '/api/master/parts', {
            part_number: '009126-BZ010',
            check_area_code: 'AS1',
            material_description: 'BOX JACK LEAD ZERO',
            model: 'TMMIN 560B',
            product_type: 'Finished Goods',
            manufactured_by: 'KIIC',
            customer: 'TMMIN',
            supplier_name: 'PT. Frina',
            barcode_aliases: ['BC-009126-A'],
        });
        expect(createPartRes.status).toBe(201);
        expect(createPartRes.body.item.part_number).toBe('009126-BZ010');
        expect(createPartRes.body.item.working_area_ids.length).toBeGreaterThanOrEqual(1);

        // Create part in INJ area
        const injPartRes = await api('post', '/api/master/parts', {
            part_number: '23841451',
            check_area_code: 'INJ',
            material_description: 'BOLSTER KNEE',
            model: 'SGMW 310SR',
            customer: 'SGMW',
        });
        expect(injPartRes.status).toBe(201);

        // Sync supplier area PT. Frina by supplier keyword
        const frina = (
            await db.query("SELECT id FROM inspection_working_areas WHERE code='SUP_FRINA'")
        ).rows[0];
        const syncRes = await api('post', `/api/master/areas/${frina.id}/sync-parts`, {
            mode: 'supplier',
            keyword: 'Frina',
        });
        expect(syncRes.status).toBe(200);
        expect(syncRes.body.linked_count).toBe(1);

        // Mutated DB now refuses destructive 005 rollback
        await expect(runMastersMigration(db, 'down')).rejects.toThrow(/Unsafe rollback refused/);
    });

    it('enforces role_area_scopes on /api/irq/options, search and read-only barcode resolve without touching scan_logs', async () => {
        // Create scoped Operator Assembly role
        const roleRes = await api('post', '/api/roles', {
            name: 'Operator Assembly QA',
            permissions: ['scanner.use', 'inspection.create', 'inspection.view_own'],
            menus: ['scanner'],
            area_scopes: ['KIIC Assembly 1st Floor'],
        });
        expect(roleRes.status).toBe(201);

        const userRes = await db.query(
            "INSERT INTO users(username,name,password_hash,role,role_id) VALUES('assy.qa','Assy QA','hash','operator',$1) RETURNING id",
            [roleRes.body.role.id]
        );
        const token = jwt.sign({ id: userRes.rows[0].id }, JWT_SECRET);

        // Options returns only KIIC Assembly 1st Floor
        const optRes = await api('get', '/api/irq/options', undefined, token);
        expect(optRes.status).toBe(200);
        expect(optRes.body.working_areas.map((a: { name: string }) => a.name)).toEqual([
            'KIIC Assembly 1st Floor',
        ]);

        // Search returns AS1 part, excludes INJ part
        const searchRes = await api('get', '/api/irq/parts/search?q=', undefined, token);
        expect(searchRes.status).toBe(200);
        expect(searchRes.body.items.some((p: { part_number: string }) => p.part_number === '009126-BZ010')).toBe(true);
        expect(searchRes.body.items.some((p: { part_number: string }) => p.part_number === '23841451')).toBe(false);

        // Explicitly passing forbidden working_area_id (KIIC Injection Floor) -> 403
        const injArea = (
            await db.query("SELECT id FROM inspection_working_areas WHERE code='KIIC_INJ'")
        ).rows[0];
        expect(
            (await api('get', `/api/irq/parts/search?working_area_id=${injArea.id}`, undefined, token))
                .status
        ).toBe(403);

        // Add ambiguous duplicate PN within AS1 (two distinct models)
        await api('post', '/api/master/parts', {
            part_number: '8011C013XA',
            check_area_code: 'AS1',
            material_description: 'GARNISH A',
            model: 'MODEL X',
            unique_code: '8011C013XA (AS1) || GARNISH A || MODEL X',
        });
        await api('post', '/api/master/parts', {
            part_number: '8011C013XA',
            check_area_code: 'AS1',
            material_description: 'GARNISH B',
            model: 'MODEL Y',
            unique_code: '8011C013XA (AS1) || GARNISH B || MODEL Y',
        });

        const scanLogsBefore = (await db.query('SELECT count(*)::int c FROM scan_logs')).rows[0].c;

        // Exact alias match preserving leading zeros
        const exactRes = await api(
            'get',
            '/api/irq/parts/resolve-barcode?barcode=BC-009126-A',
            undefined,
            token
        );
        expect(exactRes.status).toBe(200);
        expect(exactRes.body.match_type).toBe('exact');
        expect(exactRes.body.items).toHaveLength(1);

        // Multiple ambiguous matches
        const multRes = await api(
            'get',
            '/api/irq/parts/resolve-barcode?barcode=8011C013XA',
            undefined,
            token
        );
        expect(multRes.status).toBe(200);
        expect(multRes.body.match_type).toBe('multiple');
        expect(multRes.body.items).toHaveLength(2);

        // Unknown barcode
        const noneRes = await api(
            'get',
            '/api/irq/parts/resolve-barcode?barcode=UNKNOWN-999',
            undefined,
            token
        );
        expect(noneRes.status).toBe(200);
        expect(noneRes.body.match_type).toBe('none');
        expect(noneRes.body.items).toHaveLength(0);

        // scan_logs MUST remain untouched
        const scanLogsAfter = (await db.query('SELECT count(*)::int c FROM scan_logs')).rows[0].c;
        expect(scanLogsAfter).toBe(scanLogsBefore);
    });

    it('previews Master Excel read-only, blocks dangerous cells, imports parts idempotently under concurrent retry', async () => {
        // Template endpoint returns valid xlsx
        const tplRes = await api('get', '/api/master/import/template?target=parts');
        expect(tplRes.status).toBe(200);

        const book = new ExcelJS.Workbook();
        const sheet = book.addWorksheet('DATABASE');
        sheet.addRow([
            'NO.',
            'CHECK AREA',
            'PART NUMBER',
            'MATERIAL DESCRIPTION',
            'MODEL',
            'PRODUCT TYPE',
            'CUSTOMER',
            'DELIVERY BY',
            'SUPPLIER NAME',
            'SUPPLIER NICK NAME',
            'UNIQUE CODE',
        ]);
        sheet.addRow([1, 'DCT', '8011C013XA', 'PANEL RHD', 'MODEL 1', 'FG', 'MMKI', 'KIIC', 'SUP A', 'SA', '8011C013XA (DCT) || PANEL RHD || MODEL 1']);
        sheet.addRow([2, 'DCT', '8011C013XA', 'PANEL LHD', 'MODEL 2', 'FG', 'MMKI', 'KIIC', 'SUP A', 'SA', '8011C013XA (DCT) || PANEL LHD || MODEL 2']);
        sheet.addRow([3, 'AS1', '=1+1', 'FORMULA INJECTION', 'BAD', 'FG', 'MMKI', 'KIIC', 'SUP A', 'SA', 'BAD-FORMULA']);
        sheet.addRow([4, 'AS1', 'DUP-PN', 'DESC 1', 'M1', 'FG', 'C1', 'K1', 'S1', 'S1', 'SAME-UC']);
        sheet.addRow([5, 'AS1', 'DUP-PN', 'DESC 2', 'M2', 'FG', 'C1', 'K1', 'S1', 'S1', 'SAME-UC']);

        const buffer = Buffer.from(await book.xlsx.writeBuffer());
        const countBefore = (await db.query('SELECT count(*)::int c FROM part_variants')).rows[0].c;

        const preview = await request(app)
            .post('/api/master/import/preview?target=parts')
            .set('Authorization', 'Bearer ' + saToken)
            .attach('file', buffer, 'parts.xlsx');

        expect(preview.status).toBe(200);
        expect(preview.body.summary).toEqual({ total: 5, create: 2, update: 0, invalid: 3 });
        expect(preview.body.warnings.length).toBeGreaterThanOrEqual(1);
        expect(preview.body.rows[2].errors.join(' ')).toContain('awalan karakter berbahaya');
        expect(preview.body.rows[3].errors.join(' ')).toContain('UNIQUE CODE duplikat');

        // Verify read-only preview performed zero writes
        expect((await db.query('SELECT count(*)::int c FROM part_variants')).rows[0].c).toBe(countBefore);

        const opId = randomUUID();
        const commitPayload = {
            preview_token: preview.body.preview_token,
            selected_rows: [2, 3],
            operation_id: opId,
            filename: 'parts.xlsx',
        };

        // Concurrent commit with same operation_id writes once
        const [r1, r2] = await Promise.all([
            api('post', '/api/master/import/commit', commitPayload),
            api('post', '/api/master/import/commit', commitPayload),
        ]);
        expect(r1.status).toBe(200);
        expect(r2.status).toBe(200);
        expect([r1.body.replayed, r2.body.replayed].sort()).toEqual([false, true]);
        expect((await db.query('SELECT count(*)::int c FROM part_variants')).rows[0].c).toBe(countBefore + 2);

        // Changed payload on same operation_id rejects 409
        const conflict = await api('post', '/api/master/import/commit', {
            ...commitPayload,
            selected_rows: [2],
        });
        expect(conflict.status).toBe(409);

        // Status endpoint returns completed receipt
        const statusRes = await api('get', `/api/master/import/status/${opId}`);
        expect(statusRes.status).toBe(200);
        expect(statusRes.body.status).toBe('completed');
        expect(statusRes.body.receipt.inserted_count).toBe(2);
    });
});
