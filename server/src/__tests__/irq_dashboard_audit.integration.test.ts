import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { runInspectionsMigration } from '../irq/inspectionsMigration';
import { runImportsMigration } from '../irq/importsMigration';
import { runDashboardMigration } from '../irq/dashboardMigration';
import { runAuditUiMigration } from '../irq/auditMigration';
import { JWT_SECRET, getTestDatabaseUrl } from '../config';
import inspectionDashboardRouter from '../routes/inspectionDashboard';
import inspectionsRouter from '../routes/inspections';
import masterRouter from '../routes/master';
import rolesRouter from '../routes/roles';
import auditRouter from '../routes/audit';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Stage 7 Dashboard KPI/Export & Stage 8 Audit Log integration', () => {
    const schema = 'stage78_' + randomUUID().replaceAll('-', '');
    let admin: Pool;
    let db: Pool;
    let saToken: string;
    let opToken: string;
    let supAs1Token: string;
    let supNoExpToken: string;

    let as1AreaId: number;
    let incAreaId: number;
    let shiftDayId: number;
    let initTypeId: number;
    let method100Id: number;
    let dustNgId: number;
    let scratchNgId: number;
    let silverNgId: number;
    let as1PartId: number;
    let incPartId: number;

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/roles', rolesRouter);
    app.use('/api/master', masterRouter);
    app.use('/api/inspections', inspectionsRouter);
    app.use('/api/inspection-dashboard', inspectionDashboardRouter);
    app.use('/api/audit-logs', auditRouter);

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
        await runMastersMigration(db, 'apply');
        await runInspectionsMigration(db, 'apply');
        await runImportsMigration(db, 'apply');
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

    it('runs migrations 008 and 009 cleanly and activates dashboard + audit menus', async () => {
        expect((await runDashboardMigration(db, 'dry-run')).ready).toBe(true);
        expect((await runDashboardMigration(db, 'apply')).applied).toBe(true);
        expect((await runDashboardMigration(db, 'down')).applied).toBe(false);
        expect((await runDashboardMigration(db, 'apply')).applied).toBe(true);

        expect((await runAuditUiMigration(db, 'dry-run')).ready).toBe(true);
        expect((await runAuditUiMigration(db, 'apply')).applied).toBe(true);
        expect((await runAuditUiMigration(db, 'down')).applied).toBe(false);
        expect((await runAuditUiMigration(db, 'apply')).applied).toBe(true);

        const menus = await db.query(
            "SELECT key, is_available FROM menu_registry WHERE key IN ('inspection.dashboard', 'audit.log') ORDER BY key"
        );
        expect(menus.rows).toEqual([
            { key: 'audit.log', is_available: true },
            { key: 'inspection.dashboard', is_available: true },
        ]);
    });

    it('computes exact KPIs without defect-join multiplication, excludes deleted batches, and enforces area/export/audit RBAC', async () => {
        const areas = (await db.query('SELECT id, code FROM inspection_working_areas')).rows as {
            id: number;
            code: string;
        }[];
        as1AreaId = areas.find((a) => a.code === 'KIIC_AS1')!.id;
        incAreaId = areas.find((a) => a.code === 'KIIC_INC')!.id;
        shiftDayId = (await db.query("SELECT id FROM inspection_shifts WHERE code = 'DAY'")).rows[0]
            .id;
        initTypeId = (
            await db.query("SELECT id FROM inspection_types WHERE code = 'INIT_INTERNAL'")
        ).rows[0].id;
        method100Id = (
            await db.query("SELECT id FROM inspection_methods WHERE code = '100_PCT'")
        ).rows[0].id;
        dustNgId = (await db.query("SELECT id FROM ng_types WHERE code = 'DUST'")).rows[0].id;
        scratchNgId = (await db.query("SELECT id FROM ng_types WHERE code = 'SCRATCH'")).rows[0].id;
        silverNgId = (await db.query("SELECT id FROM ng_types WHERE code = 'SILVER_MARK'")).rows[0]
            .id;

        const p1 = await api('post', '/api/master/parts', {
            part_number: '111-AS1-DASH',
            check_area_code: 'AS1',
            material_description: 'Part AS1',
            model: 'M1',
            product_type: 'FG',
            manufactured_by: 'KIIC',
            customer: 'ADM',
            unique_code: '111-AS1-DASH_AS1',
            working_area_ids: [as1AreaId],
        });
        as1PartId = p1.body.item.id;

        const p2 = await api('post', '/api/master/parts', {
            part_number: '222-INC-DASH',
            check_area_code: 'INC',
            material_description: 'Part INC',
            model: 'M2',
            product_type: 'RM',
            manufactured_by: 'PT Supplier',
            customer: 'HPM',
            unique_code: '222-INC-DASH_INC',
            working_area_ids: [incAreaId],
        });
        incPartId = p2.body.item.id;

        // Scoped roles: Supervisor AS1 WITH export, Supervisor AS1 WITHOUT export, Operator
        const supExpRole = await api('post', '/api/roles', {
            name: 'Sup Dash Export AS1',
            permissions: [
                'inspection_dashboard.view',
                'inspection_dashboard.export',
                'inspection.view_all',
                'inspection.delete',
            ],
            menus: ['inspection.dashboard', 'inspection.history'],
            area_scopes: ['KIIC Assembly 1st Floor'],
        });
        const supNoExpRole = await api('post', '/api/roles', {
            name: 'Sup Dash ViewOnly AS1',
            permissions: ['inspection_dashboard.view'],
            menus: ['inspection.dashboard'],
            area_scopes: ['KIIC Assembly 1st Floor'],
        });
        const opRoleId = (await db.query("SELECT id FROM roles WHERE lower(name) = 'operator'")).rows[0]
            .id;

        const uOp = (
            await db.query(
                `INSERT INTO users (username, email, password_hash, name, role, role_id, employee_id, is_active)
                 VALUES ('op.d', 'op.d@t.local', 'h', 'Op Dash', 'operator', $1, 'OPD1', true) RETURNING id`,
                [opRoleId]
            )
        ).rows[0].id;
        const uSupExp = (
            await db.query(
                `INSERT INTO users (username, email, password_hash, name, role, role_id, is_active)
                 VALUES ('sup.d1', 'sup.d1@t.local', 'h', 'Sup Dash 1', 'admin', $1, true) RETURNING id`,
                [supExpRole.body.role.id]
            )
        ).rows[0].id;
        const uSupNoExp = (
            await db.query(
                `INSERT INTO users (username, email, password_hash, name, role, role_id, is_active)
                 VALUES ('sup.d2', 'sup.d2@t.local', 'h', 'Sup Dash 2', 'admin', $1, true) RETURNING id`,
                [supNoExpRole.body.role.id]
            )
        ).rows[0].id;

        opToken = jwt.sign({ id: uOp }, JWT_SECRET);
        supAs1Token = jwt.sign({ id: uSupExp }, JWT_SECRET);
        supNoExpToken = jwt.sign({ id: uSupNoExp }, JWT_SECRET);

        // Submit AS1 batch with 1 line & 3 distinct defect rows + formula-like remarks '=CMD|test
        const bAs1 = await api(
            'post',
            '/api/inspections',
            {
                operation_id: randomUUID(),
                working_date: '2026-12-03',
                working_area_id: as1AreaId,
                shift_id: shiftDayId,
                inspection_type_id: initTypeId,
                lines: [
                    {
                        method_id: method100Id,
                        part_variant_id: as1PartId,
                        total_ok: 90,
                        total_ng: 10,
                        total_instant_repair: 4,
                        remarks: '=1+1',
                        defects: [
                            { ng_type_id: dustNgId, ng_qty: 5, repair_ok_qty: 2 },
                            { ng_type_id: scratchNgId, ng_qty: 3, repair_ok_qty: 1 },
                            { ng_type_id: silverNgId, ng_qty: 2, repair_ok_qty: 1 },
                        ],
                    },
                ],
            },
            saToken
        );
        expect(bAs1.status).toBe(201);

        // Submit 2nd AS1 batch that will be soft-deleted
        const bDeleted = await api(
            'post',
            '/api/inspections',
            {
                operation_id: randomUUID(),
                working_date: '2026-12-03',
                working_area_id: as1AreaId,
                shift_id: shiftDayId,
                inspection_type_id: initTypeId,
                lines: [
                    {
                        method_id: method100Id,
                        part_variant_id: as1PartId,
                        total_ok: 500,
                        total_ng: 0,
                        total_instant_repair: 0,
                        defects: [],
                    },
                ],
            },
            saToken
        );
        expect(bDeleted.status).toBe(201);
        await api(
            'delete',
            `/api/inspections/${bDeleted.body.batch.id}`,
            { reason: 'Batch batal untuk tes dashboard' },
            supAs1Token
        );

        // Submit INC batch (must NOT appear in AS1 Supervisor dashboard)
        await api(
            'post',
            '/api/inspections',
            {
                operation_id: randomUUID(),
                working_date: '2026-12-03',
                working_area_id: incAreaId,
                shift_id: shiftDayId,
                inspection_type_id: initTypeId,
                lines: [
                    {
                        method_id: method100Id,
                        part_variant_id: incPartId,
                        total_ok: 200,
                        total_ng: 20,
                        total_instant_repair: 5,
                        defects: [{ ng_type_id: dustNgId, ng_qty: 20, repair_ok_qty: 5 }],
                    },
                ],
            },
            saToken
        );

        // Operator cannot access inspection dashboard or audit logs
        expect(
            (await api('get', '/api/inspection-dashboard/summary', undefined, opToken)).status
        ).toBe(403);
        expect((await api('get', '/api/audit-logs', undefined, opToken)).status).toBe(403);

        // Supervisor AS1 sees exact unmultiplied AS1 KPIs (90 OK + 10 NG = 100 checked, 4 repair, 6 final_ng), EXCLUDING both deleted batch and INC batch
        const supSummary = await api(
            'get',
            '/api/inspection-dashboard/summary?all_dates=true',
            undefined,
            supAs1Token
        );
        expect(supSummary.status).toBe(200);
        expect(supSummary.body.kpis.total_ok).toBe(90);
        expect(supSummary.body.kpis.total_ng).toBe(10);
        expect(supSummary.body.kpis.total_checked).toBe(100);
        expect(supSummary.body.kpis.ng_rate).toBe(10);
        expect(supSummary.body.kpis.total_instant_repair).toBe(4);
        expect(supSummary.body.kpis.final_ng).toBe(6);
        expect(supSummary.body.kpis.batch_count).toBe(1);
        expect(supSummary.body.pareto.map((p: { ng_qty: number }) => p.ng_qty)).toEqual([5, 3, 2]);

        // Cross-area filter blocked for AS1 Supervisor
        expect(
            (
                await api(
                    'get',
                    `/api/inspection-dashboard/summary?working_area_id=${incAreaId}`,
                    undefined,
                    supAs1Token
                )
            ).status
        ).toBe(403);

        // Zero division returns ng_rate: null
        const emptyPeriod = await api(
            'get',
            '/api/inspection-dashboard/summary?from=2024-01-01&to=2024-01-31',
            undefined,
            supAs1Token
        );
        expect(emptyPeriod.status).toBe(200);
        expect(emptyPeriod.body.kpis.total_checked).toBe(0);
        expect(emptyPeriod.body.kpis.ng_rate).toBeNull();

        // Export permission check: view-only gets 403, export-allowed gets 200 valid xlsx with formula neutralized
        expect(
            (await api('get', '/api/inspection-dashboard/export?all_dates=true', undefined, supNoExpToken))
                .status
        ).toBe(403);

        const expRes = await request(app)
            .get('/api/inspection-dashboard/export?all_dates=true')
            .set('Authorization', 'Bearer ' + supAs1Token)
            .buffer(true)
            .parse((res, cb) => {
                const chunks: Buffer[] = [];
                res.on('data', (c) => chunks.push(c));
                res.on('end', () => cb(null, Buffer.concat(chunks)));
            });
        expect(expRes.status).toBe(200);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(expRes.body);
        const detailSheet = wb.getWorksheet('Data Detail Inspeksi')!;
        // Row 2 column 20 is Remarks ('=1+1' must be neutralized with leading ')
        expect(detailSheet.getRow(2).getCell(20).text).toBe("'=1+1");

        // Super Admin can query audit logs filtered by action
        const auditRes = await api(
            'get',
            '/api/audit-logs?action=inspection.delete',
            undefined,
            saToken
        );
        expect(auditRes.status).toBe(200);
        expect(auditRes.body.items.length).toBeGreaterThanOrEqual(1);
    });
});
