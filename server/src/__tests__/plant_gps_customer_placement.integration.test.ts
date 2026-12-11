import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { randomUUID } from 'crypto';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import { initDb, pool, UPLOAD_DIR } from '../db';
import { accessPool, getAccessUser } from '../access/repository';
import { runAccessMigration } from '../access/migration';
import { runAdministrationMigration } from '../access/administrationMigration';
import { runMastersMigration } from '../irq/mastersMigration';
import { runInspectionsMigration } from '../irq/inspectionsMigration';
import { runImportsMigration } from '../irq/importsMigration';
import { runDashboardMigration } from '../irq/dashboardMigration';
import { runAuditUiMigration } from '../irq/auditMigration';
import { runOperatorSimplificationMigration } from '../irq/operatorSimplificationMigration';
import { runPlantPlacementMigration } from '../irq/plantPlacementMigration';
import { runBarcodeMenuMigration } from '../irq/barcodeMenuMigration';
import { runAdminQcUserManageMigration } from '../irq/adminQcUserManageMigration';
import { ensureBarcodeFolderForPart } from '../utils/barcodeFolder';
import { JWT_SECRET, getTestDatabaseUrl } from '../config';
import inspectionsRouter from '../routes/inspections';
import irqRouter from '../routes/irq';
import usersRouter from '../routes/users';
import computersRouter from '../routes/computers';
import scanRouter from '../routes/scan';
import logsRouter from '../routes/logs';
import masterRouter from '../routes/master';
import dashboardRouter from '../routes/dashboard';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Plant GPS Split, Customer Placement & Riwayat Input Export Integration', () => {
    const schema = 'plant_place_' + randomUUID().replaceAll('-', '');
    let admin: Pool;
    let db: Pool;

    let saToken: string;
    let opUserId: number;
    let opToken: string;
    let customerAreaId: number;
    let methodId: number;
    let partVariantId: number;
    let qgateId: number;

    const app = express();
    app.use(express.json());
    app.use('/api/users', usersRouter);
    app.use('/api/computers', computersRouter);
    app.use('/api/scan', scanRouter);
    app.use('/api/logs', logsRouter);
    app.use('/api/irq', irqRouter);
    app.use('/api/inspections', inspectionsRouter);
    app.use('/api/master', masterRouter);
    app.use('/api/dashboard', dashboardRouter);

    const createdDirs: string[] = [];

    beforeAll(async () => {
        const testUrl = getTestDatabaseUrl();
        admin = new Pool({ connectionString: testUrl });
        await admin.query(`CREATE SCHEMA ${schema}`);
        db = new Pool({ connectionString: testUrl, options: `-c search_path=${schema},public` });
        await initDb(db);
        await runAccessMigration(db, 'apply');
        await runAdministrationMigration(db, 'apply');
        await runMastersMigration(db, 'apply');
        await runInspectionsMigration(db, 'apply');
        await runImportsMigration(db, 'apply');
        await runDashboardMigration(db, 'apply');
        await runAuditUiMigration(db, 'apply');
        await runOperatorSimplificationMigration(db, 'apply');

        vi.spyOn(pool, 'connect').mockImplementation(() => db.connect() as never);
        vi.spyOn(pool, 'query').mockImplementation((...args: unknown[]) =>
            (db.query as (...a: unknown[]) => unknown)(...args) as never
        );
        vi.spyOn(accessPool, 'query').mockImplementation((...args: unknown[]) =>
            (db.query as (...a: unknown[]) => unknown)(...args) as never
        );

        const saRow = (await db.query("SELECT id FROM users WHERE username = 'admin' LIMIT 1")).rows[0];
        saToken = jwt.sign({ id: saRow.id, role: 'admin', must_change_password: false }, JWT_SECRET);

        // Apply migration 011
        const dry = await runPlantPlacementMigration(db, 'dry-run');
        expect(dry.ready).toBe(true);
        const applied = await runPlantPlacementMigration(db, 'apply');
        expect(applied.applied).toBe(true);
        // Idempotent reapply
        const reapply = await runPlantPlacementMigration(db, 'apply');
        expect(reapply.applied).toBe(true);

        // Apply migration 012 (Barcode Generator menu) + idempotent reapply
        const dry012 = await runBarcodeMenuMigration(db, 'dry-run');
        expect(dry012.ready).toBe(true);
        const applied012 = await runBarcodeMenuMigration(db, 'apply');
        expect(applied012.applied).toBe(true);
        const reapply012 = await runBarcodeMenuMigration(db, 'apply');
        expect(reapply012.applied).toBe(true);

        // Apply migration 013 (Admin QC User Management) + idempotent reapply
        const dry013 = await runAdminQcUserManageMigration(db, 'dry-run');
        expect(dry013.ready).toBe(true);
        const applied013 = await runAdminQcUserManageMigration(db, 'apply');
        expect(applied013.applied).toBe(true);
        const reapply013 = await runAdminQcUserManageMigration(db, 'apply');
        expect(reapply013.applied).toBe(true);

        // Create operator bound to a station
        await db.query(
            `INSERT INTO computers (computer_code, name, plant, is_active) VALUES ('PC-OP-01', 'Operator Line 1', 'KIIC', true) ON CONFLICT DO NOTHING`
        );
        const opRole = (await db.query("SELECT id FROM roles WHERE lower(name) = 'operator' LIMIT 1")).rows[0];
        const opIns = await db.query(
            `INSERT INTO users (username, name, role, role_id, employee_id, assigned_computer_code, plant, password_hash, is_active, must_change_password)
             VALUES ('op_cust_test', 'Operator Customer Test', 'operator', $1, 'EMP-CUST-01', 'PC-OP-01', 'KIIC', 'hash', true, false)
             RETURNING id`,
            [opRole.id]
        );
        opUserId = opIns.rows[0].id;
        opToken = jwt.sign({ id: opUserId, role: 'operator', must_change_password: false }, JWT_SECRET);

        // Pick an external customer area (updated to site_plant = 'CUSTOMER' by migration 011)
        const custArea = (
            await db.query(
                "SELECT id FROM inspection_working_areas WHERE area_type = 'external' AND site_plant = 'CUSTOMER' ORDER BY id ASC LIMIT 1"
            )
        ).rows[0];
        expect(custArea).toBeDefined();
        customerAreaId = custArea.id;

        const mRow = (
            await db.query("SELECT id FROM inspection_methods WHERE upper(code) <> 'SME' ORDER BY id ASC LIMIT 1")
        ).rows[0];
        methodId = mRow.id;

        const qgRow = (
            await db.query('SELECT id FROM inspection_qgates WHERE is_active ORDER BY id ASC LIMIT 1')
        ).rows[0];
        expect(qgRow).toBeDefined();
        qgateId = qgRow.id;

        // Seed 1 part variant linked to customer area
        const pRes = await request(app)
            .post('/api/master/parts')
            .set('Authorization', `Bearer ${saToken}`)
            .send({
                part_number: 'CUST-PN-001',
                check_area_code: 'AS1',
                plant: 'KIIC',
                material_description: 'Customer Inspection Test Part',
                working_area_ids: [customerAreaId],
            });
        expect(pRes.status).toBe(201);
        partVariantId = pRes.body.item.id;
        createdDirs.push(path.join(UPLOAD_DIR, 'KIIC', 'CUST-PN-001'));
    }, 30000);

    afterAll(async () => {
        vi.restoreAllMocks();
        for (const d of createdDirs) {
            fs.rmSync(d, { recursive: true, force: true });
        }
        if (db) await db.end();
        if (admin) {
            await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
            await admin.end();
        }
    });

    it('registers KIIC/GIIC subnav menus for Videos, Scan Logs, and Workstations', async () => {
        const res = await db.query(
            `SELECT key, route FROM menu_registry
             WHERE key IN ('videos.kiic','videos.giic','scan_logs.kiic','scan_logs.giic','workstations.kiic','workstations.giic')
             ORDER BY key ASC`
        );
        expect(res.rows.map((r: { key: string }) => r.key)).toEqual([
            'scan_logs.giic',
            'scan_logs.kiic',
            'videos.giic',
            'videos.kiic',
            'workstations.giic',
            'workstations.kiic',
        ]);
    });

    it('preserves existing barcode_folders case-insensitively without creating duplicate rows or dirs', async () => {
        const legacyDir = path.join(UPLOAD_DIR, 'legacy-prod-folder-011');
        fs.mkdirSync(legacyDir, { recursive: true });
        createdDirs.push(legacyDir);

        const uniqueLegacyPn = `legacy-case-${randomUUID().slice(0, 8)}`;
        await db.query(
            `INSERT INTO barcode_folders (barcode, plant, part_name, folder_path)
             VALUES ($1, 'KIIC', 'Legacy Prod Name', $2)`,
            [uniqueLegacyPn.toLowerCase(), legacyDir]
        );

        const client = await db.connect();
        try {
            const res = await ensureBarcodeFolderForPart(client, {
                partNumber: uniqueLegacyPn.toUpperCase(),
                plant: 'KIIC',
                partName: 'New Master Name',
            });
            expect(res.created).toBe(false);
        } finally {
            client.release();
        }

        const rows = (
            await db.query('SELECT barcode, part_name, folder_path FROM barcode_folders WHERE lower(barcode) = lower($1)', [uniqueLegacyPn])
        ).rows;
        expect(rows).toHaveLength(1);
        expect(rows[0].part_name).toBe('Legacy Prod Name');
        expect(rows[0].folder_path).toBe(legacyDir);
        expect(fs.existsSync(path.join(UPLOAD_DIR, 'KIIC', uniqueLegacyPn.toUpperCase()))).toBe(false);
    });

    it('splits Workstations and Scan Logs by KIIC/GIIC with GPS plant attribution', async () => {
        const addGiic = await request(app)
            .post('/api/computers')
            .set('Authorization', `Bearer ${saToken}`)
            .send({
                computer_code: 'PC-GIIC-99',
                name: 'GIIC Line 99',
                location: 'Cikarang',
                plant: 'GIIC',
            });
        expect(addGiic.status).toBe(201);
        expect(addGiic.body.computer.plant).toBe('GIIC');

        const giicList = await request(app)
            .get('/api/computers?plant=GIIC')
            .set('Authorization', `Bearer ${saToken}`);
        expect(giicList.status).toBe(200);
        expect(giicList.body.computers.some((c: { computer_code: string }) => c.computer_code === 'PC-GIIC-99')).toBe(true);
        expect(giicList.body.computers.some((c: { computer_code: string }) => c.computer_code === 'PC-OP-01')).toBe(false);

        const scanRes = await request(app)
            .post('/api/scan')
            .send({
                barcode: 'NO-SUCH-PART-GIIC',
                computer_code: 'PC-GIIC-99',
                computer_name: 'GIIC Line 99',
                plant: 'GIIC',
            });
        expect(scanRes.status).toBe(200);

        const logsGiic = await request(app)
            .get('/api/logs?plant=GIIC')
            .set('Authorization', `Bearer ${saToken}`);
        expect(logsGiic.status).toBe(200);
        expect(logsGiic.body.data.some((l: { barcode: string; plant: string }) => l.barcode === 'NO-SUCH-PART-GIIC' && l.plant === 'GIIC')).toBe(true);

        const logsKiic = await request(app)
            .get('/api/logs?plant=KIIC')
            .set('Authorization', `Bearer ${saToken}`);
        expect(logsKiic.status).toBe(200);
        expect(logsKiic.body.data.some((l: { barcode: string }) => l.barcode === 'NO-SUCH-PART-GIIC')).toBe(false);
    });

    it('moves operators to CUSTOMER placement via bulk endpoint, submits CUSTOMER inspection, and exports Excel/CSV/JSON', async () => {
        // Bulk move operator to CUSTOMER with specific customer area
        const moveRes = await request(app)
            .put('/api/users/placement/bulk')
            .set('Authorization', `Bearer ${saToken}`)
            .send({
                user_ids: [opUserId],
                plant: 'CUSTOMER',
                customer_working_area_id: customerAreaId,
            });
        expect(moveRes.status).toBe(200);
        expect(moveRes.body.updated_count).toBe(1);
        expect(moveRes.body.plant).toBe('CUSTOMER');

        // Verify placement board reflects CUSTOMER placement
        const boardRes = await request(app)
            .get('/api/users/placement-board?search=op_cust_test')
            .set('Authorization', `Bearer ${saToken}`);
        expect(boardRes.status).toBe(200);
        expect(boardRes.body.counts.CUSTOMER).toBeGreaterThanOrEqual(1);
        expect(boardRes.body.users[0].plant).toBe('CUSTOMER');
        expect(boardRes.body.users[0].customer_working_area_id).toBe(customerAreaId);

        // Operator placed at CUSTOMER sees assigned area in /irq/options
        const optRes = await request(app)
            .get('/api/irq/options')
            .set('Authorization', `Bearer ${opToken}`);
        expect(optRes.status).toBe(200);
        expect(optRes.body.auto_context.actor_plant).toBe('CUSTOMER');
        expect(optRes.body.auto_context.customer_working_area_id).toBe(customerAreaId);

        // Submitting without qgate_id is rejected when active QGates exist
        const missingQgateRes = await request(app)
            .post('/api/inspections')
            .set('Authorization', `Bearer ${opToken}`)
            .send({
                operation_id: randomUUID(),
                auto_schedule: true,
                working_area_id: customerAreaId,
                plant: 'KIIC',
                lines: [
                    {
                        method_id: methodId,
                        part_variant_id: partVariantId,
                        total_ok: 5,
                        total_ng: 0,
                        total_instant_repair: 0,
                        defects: [],
                    },
                ],
            });
        expect(missingQgateRes.status).toBe(400);
        expect(
            (missingQgateRes.body.fieldErrors || []).some((fe: { field: string }) => fe.field === 'qgate_id')
        ).toBe(true);

        // Operator submits inspection with QGate -> plant is automatically CUSTOMER
        const createRes = await request(app)
            .post('/api/inspections')
            .set('Authorization', `Bearer ${opToken}`)
            .send({
                operation_id: randomUUID(),
                auto_schedule: true,
                working_area_id: customerAreaId,
                qgate_id: qgateId,
                plant: 'KIIC', // Even if client sent KIIC, CUSTOMER operator placement locks to CUSTOMER
                lines: [
                    {
                        method_id: methodId,
                        part_variant_id: partVariantId,
                        total_ok: 15,
                        total_ng: 0,
                        total_instant_repair: 0,
                        defects: [],
                    },
                ],
            });
        expect(createRes.status).toBe(201);
        expect(createRes.body.batch.plant).toBe('CUSTOMER');
        expect(createRes.body.batch.qgate_id).toBe(qgateId);

        // Export Excel (.xlsx) filtered to CUSTOMER
        const xlsxRes = await request(app)
            .get('/api/inspections/export?format=xlsx&plant=CUSTOMER')
            .set('Authorization', `Bearer ${saToken}`)
            .buffer(true)
            .parse((res, cb) => {
                const chunks: Buffer[] = [];
                res.on('data', (chunk: Buffer) => chunks.push(chunk));
                res.on('end', () => cb(null, Buffer.concat(chunks)));
            });
        expect(xlsxRes.status).toBe(200);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(xlsxRes.body as unknown as ExcelJS.Buffer);
        expect(wb.getWorksheet('Riwayat Batch')).toBeDefined();
        expect(wb.getWorksheet('Detail Part & NG')).toBeDefined();
        expect(wb.getWorksheet('Riwayat Batch')!.rowCount).toBeGreaterThanOrEqual(2);

        // Export CSV (.csv) filtered to CUSTOMER
        const csvRes = await request(app)
            .get('/api/inspections/export?format=csv&plant=CUSTOMER')
            .set('Authorization', `Bearer ${saToken}`);
        expect(csvRes.status).toBe(200);
        expect(csvRes.text).toContain('CUST-PN-001');
        expect(csvRes.text).toContain('CUSTOMER');

        // Export JSON (for PDF) filtered to CUSTOMER
        const jsonRes = await request(app)
            .get('/api/inspections/export?format=json&plant=CUSTOMER')
            .set('Authorization', `Bearer ${saToken}`);
        expect(jsonRes.status).toBe(200);
        expect(jsonRes.body.batches.length).toBeGreaterThanOrEqual(1);
        expect(jsonRes.body.lines[0].part_number).toBe('CUST-PN-001');
    });

    it('grants Super Admin both KIIC and GIIC menus while scoping dashboard stats with plant_summary', async () => {
        const saRow = (await db.query("SELECT id FROM users WHERE username = 'admin' LIMIT 1")).rows[0];
        const saAccess = await getAccessUser(saRow.id);
        expect(saAccess).not.toBeNull();
        const menuKeys = new Set((saAccess?.menus || []).map((m) => m.key));
        expect(menuKeys.has('videos.kiic')).toBe(true);
        expect(menuKeys.has('videos.giic')).toBe(true);
        expect(menuKeys.has('master.kiic')).toBe(true);
        expect(menuKeys.has('master.giic')).toBe(true);
        expect(menuKeys.has('barcodes.kiic')).toBe(true);
        expect(menuKeys.has('barcodes.giic')).toBe(true);

        const opAccess = await getAccessUser(opUserId);
        expect(opAccess).not.toBeNull();
        expect(opAccess?.plant).toBe('CUSTOMER');
        const opKeys = new Set((opAccess?.menus || []).map((m) => m.key));
        expect(opKeys.has('videos.kiic')).toBe(false);
        expect(opKeys.has('videos.giic')).toBe(false);
        expect(opKeys.has('barcodes.kiic')).toBe(false);
        expect(opKeys.has('barcodes.giic')).toBe(false);

        const dashRes = await request(app)
            .get('/api/dashboard/stats?plant=GIIC')
            .set('Authorization', `Bearer ${saToken}`);
        expect(dashRes.status).toBe(200);
        expect(dashRes.body.data.plant).toBe('GIIC');
        expect(dashRes.body.data.plant_summary).toBeDefined();
        expect(dashRes.body.data.plant_summary.GIIC.total_computers).toBeGreaterThanOrEqual(1);
        expect(typeof dashRes.body.data.plant_summary.KIIC.total_folders).toBe('number');
    });

    it('supports master barcode lookup, area part linking, subpart parts listing, and Admin QC user creation without privilege escalation', async () => {
        // 1. Lookup part by barcode/part number
        const lookupRes = await request(app)
            .get('/api/master/lookup-code?kind=part&code=CUST-PN-001&plant=KIIC')
            .set('Authorization', `Bearer ${saToken}`);
        expect(lookupRes.status).toBe(200);
        expect(lookupRes.body.match_type).toBe('exact');
        expect(lookupRes.body.items[0].id).toBe(partVariantId);

        // 2. Link & list parts on an area incrementally
        const areaPartsBefore = await request(app)
            .get(`/api/master/areas/${customerAreaId}/parts?search=CUST-PN-001`)
            .set('Authorization', `Bearer ${saToken}`);
        expect(areaPartsBefore.status).toBe(200);
        expect(areaPartsBefore.body.total).toBeGreaterThanOrEqual(1);

        const unlinkRes = await request(app)
            .post(`/api/master/areas/${customerAreaId}/parts`)
            .set('Authorization', `Bearer ${saToken}`)
            .send({ remove_part_ids: [partVariantId] });
        expect(unlinkRes.status).toBe(200);
        expect(unlinkRes.body.removed_count).toBe(1);

        const relinkRes = await request(app)
            .post(`/api/master/areas/${customerAreaId}/parts`)
            .set('Authorization', `Bearer ${saToken}`)
            .send({ add_part_ids: [partVariantId] });
        expect(relinkRes.status).toBe(200);
        expect(relinkRes.body.added_count).toBe(1);

        // 3. Subpart returns linked parts array accurately
        const spCreate = await request(app)
            .post('/api/master/subparts')
            .set('Authorization', `Bearer ${saToken}`)
            .send({
                code: 'SP_LINK_TEST',
                name: 'Subpart Link Test',
                plant: 'KIIC',
                part_variant_ids: [partVariantId],
            });
        expect(spCreate.status).toBe(201);
        expect(spCreate.body.item.parts).toHaveLength(1);
        expect(spCreate.body.item.parts[0].part_number).toBe('CUST-PN-001');

        // 4. Admin QC can manage & add Operators, but cannot create Super Admin
        const adminQcRole = (await db.query("SELECT id FROM roles WHERE lower(name) = 'admin qc' LIMIT 1")).rows[0];
        const opRole = (await db.query("SELECT id FROM roles WHERE lower(name) = 'operator' LIMIT 1")).rows[0];
        const saRole = (await db.query("SELECT id FROM roles WHERE lower(name) = 'super admin' LIMIT 1")).rows[0];

        const aqcIns = await db.query(
            `INSERT INTO users (username, name, role, role_id, plant, password_hash, is_active, must_change_password)
             VALUES ('admin_qc_um_test', 'Admin QC User Mgr', 'operator', $1, 'KIIC', 'hash', true, false)
             RETURNING id`,
            [adminQcRole.id]
        );
        const aqcToken = jwt.sign({ id: aqcIns.rows[0].id, role: 'operator', must_change_password: false }, JWT_SECRET);

        const rolesRes = await request(app)
            .get('/api/users/roles')
            .set('Authorization', `Bearer ${aqcToken}`);
        expect(rolesRes.status).toBe(200);
        const opRoleEntry = rolesRes.body.roles.find((r: { id: number }) => r.id === opRole.id);
        const saRoleEntry = rolesRes.body.roles.find((r: { id: number }) => r.id === saRole.id);
        expect(opRoleEntry?.assignable).toBe(true);
        expect(saRoleEntry?.assignable).toBe(false);

        const createOpByAqc = await request(app)
            .post('/api/users')
            .set('Authorization', `Bearer ${aqcToken}`)
            .send({
                username: 'op_by_adminqc',
                name: 'Operator Created By Admin QC',
                role_id: opRole.id,
                employee_id: 'EMP-AQC-01',
                assigned_computer_code: 'PC-OP-01',
                plant: 'KIIC',
            });
        expect(createOpByAqc.status).toBe(201);

        const escalateByAqc = await request(app)
            .post('/api/users')
            .set('Authorization', `Bearer ${aqcToken}`)
            .send({
                username: 'fake_sa_by_adminqc',
                name: 'Should Be Blocked',
                role_id: saRole.id,
                plant: 'KIIC',
            });
        expect(escalateByAqc.status).toBe(403);
    });
});
