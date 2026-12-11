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
import { accessPool } from '../access/repository';
import { runAccessMigration } from '../access/migration';
import { runAdministrationMigration } from '../access/administrationMigration';
import { runMastersMigration } from '../irq/mastersMigration';
import { runInspectionsMigration } from '../irq/inspectionsMigration';
import { runImportsMigration } from '../irq/importsMigration';
import { runDashboardMigration } from '../irq/dashboardMigration';
import { runAuditUiMigration } from '../irq/auditMigration';
import { runOperatorSimplificationMigration } from '../irq/operatorSimplificationMigration';
import { computeJakartaShiftAndWorkingDate } from '../irq/shiftSchedule';
import { JWT_SECRET, getTestDatabaseUrl } from '../config';
import inspectionsRouter from '../routes/inspections';
import irqRouter from '../routes/irq';
import masterRouter from '../routes/master';
import rolesRouter from '../routes/roles';
import usersRouter from '../routes/users';
import auditRouter from '../routes/audit';
import inspectionDashboardRouter from '../routes/inspectionDashboard';
import importsRouter from '../routes/imports';

// 1x1 transparent PNG buffer (67 bytes)
const TINY_PNG = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
);

describe('Shift schedule auto-calculation (WIB)', () => {
    it('computes Day Shift [08:00, 20:00) and Night Shift [20:00, 08:00) with previous working_date after midnight', () => {
        // 08:00:00 WIB = 01:00:00 UTC -> Shift 1 Day, same date
        expect(computeJakartaShiftAndWorkingDate(new Date('2026-12-10T01:00:00Z'))).toMatchObject({
            shift_code: 'DAY',
            working_date: '2026-12-10',
            jakarta_date: '2026-12-10',
        });

        // 19:59:59 WIB = 12:59:59 UTC (overtime end) -> Shift 1 Day, same date
        expect(computeJakartaShiftAndWorkingDate(new Date('2026-12-10T12:59:59Z'))).toMatchObject({
            shift_code: 'DAY',
            working_date: '2026-12-10',
        });

        // 20:00:00 WIB = 13:00:00 UTC -> Shift 2 Night, working_date = 2026-12-10
        expect(computeJakartaShiftAndWorkingDate(new Date('2026-12-10T13:00:00Z'))).toMatchObject({
            shift_code: 'NIGHT',
            working_date: '2026-12-10',
        });

        // 04:59:59 WIB on Dec 11 = Dec 10 21:59:59 UTC -> Shift 2 Night, working_date = Dec 10!
        expect(computeJakartaShiftAndWorkingDate(new Date('2026-12-10T21:59:59Z'))).toMatchObject({
            shift_code: 'NIGHT',
            working_date: '2026-12-10',
            jakarta_date: '2026-12-11',
        });

        // 07:59:59 WIB on Dec 11 (overtime until 08:00 WIB) -> Shift 2 Night, working_date = Dec 10!
        expect(computeJakartaShiftAndWorkingDate(new Date('2026-12-11T00:59:59Z'))).toMatchObject({
            shift_code: 'NIGHT',
            working_date: '2026-12-10',
            jakarta_date: '2026-12-11',
        });

        // 08:00:00 WIB on Dec 11 -> Shift 1 Day, working_date = Dec 11
        expect(computeJakartaShiftAndWorkingDate(new Date('2026-12-11T01:00:00Z'))).toMatchObject({
            shift_code: 'DAY',
            working_date: '2026-12-11',
            jakarta_date: '2026-12-11',
        });
    });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Operator Simplification & KIIC/GIIC Separation Integration', () => {
    const schema = 'op_simp_' + randomUUID().replaceAll('-', '');
    let admin: Pool;
    let db: Pool;

    let saToken: string;
    let opToken: string;
    let supToken: string;

    let kiicAreaId: number;
    let giicAreaId: number;
    let kiicQgateId: number;
    let giicQgateId: number;
    let smeMethodId: number;
    let visualMethodId: number;
    let saggingNgId: number;
    let subpartId: number;
    let kiicPartId: number;
    let giicPartId: number;
    const createdDirsToClean: string[] = [];
    const createdBatchIdsForPhotos: number[] = [];

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/roles', rolesRouter);
    app.use('/api/users', usersRouter);
    app.use('/api/master', masterRouter);
    app.use('/api/irq', irqRouter);
    app.use('/api/inspections', inspectionsRouter);
    app.use('/api/inspection-dashboard', inspectionDashboardRouter);
    app.use('/api/audit-logs', auditRouter);
    app.use('/api/imports', importsRouter);

    const api = (
        method: 'get' | 'post' | 'put' | 'delete',
        endpoint: string,
        body?: unknown,
        auth = saToken
    ) => {
        const req = request(app)[method](endpoint).set('Authorization', 'Bearer ' + auth);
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
        await runDashboardMigration(db, 'apply');
        await runAuditUiMigration(db, 'apply');

        // Seed duplicate "Saging" before 010 so we verify 010 merges Saging -> Sagging cleanly
        await db.query(
            "INSERT INTO ng_types (code, name, ng_group, is_active) VALUES ('SAGING', 'Saging', 'Appearance', true) ON CONFLICT DO NOTHING"
        );
        await runOperatorSimplificationMigration(db, 'apply');
        // Verify idempotent re-run
        await runOperatorSimplificationMigration(db, 'apply');

        saToken = jwt.sign({ id: 1 }, JWT_SECRET);

        vi.spyOn(pool, 'query').mockImplementation(
            ((...args: unknown[]) => Reflect.apply(db.query, db, args)) as typeof pool.query
        );
        vi.spyOn(pool, 'connect').mockImplementation((() => db.connect()) as typeof pool.connect);
        vi.spyOn(accessPool, 'query').mockImplementation(
            ((...args: unknown[]) => Reflect.apply(db.query, db, args)) as typeof accessPool.query
        );
    }, 30000);

    afterAll(async () => {
        vi.restoreAllMocks();
        await db?.end();
        if (admin) {
            await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
            await admin.end();
        }
        for (const d of createdDirsToClean) {
            await fs.promises.rm(d, { recursive: true, force: true }).catch(() => undefined);
        }
        for (const bid of createdBatchIdsForPhotos) {
            await fs.promises
                .rm(path.join(UPLOAD_DIR, 'inspection-photos', 'KIIC', String(bid)), {
                    recursive: true,
                    force: true,
                })
                .catch(() => undefined);
            await fs.promises
                .rm(path.join(UPLOAD_DIR, 'inspection-photos', 'GIIC', String(bid)), {
                    recursive: true,
                    force: true,
                })
                .catch(() => undefined);
        }
    });

    it('merges Saging into Sagging, updates shifts, and creates KIIC/GIIC subnav menus in 010', async () => {
        const sagingRes = await db.query("SELECT id FROM ng_types WHERE lower(name) = 'saging'");
        expect(sagingRes.rowCount).toBe(0);

        const saggingRes = await db.query("SELECT id, name FROM ng_types WHERE lower(name) = 'sagging'");
        expect(saggingRes.rowCount).toBe(1);
        saggingNgId = saggingRes.rows[0].id;

        const shiftsRes = await db.query(
            "SELECT code, start_time, end_time FROM inspection_shifts WHERE code IN ('DAY', 'NIGHT') ORDER BY code ASC"
        );
        expect(shiftsRes.rows).toEqual([
            { code: 'DAY', start_time: '08:00', end_time: '17:00' },
            { code: 'NIGHT', start_time: '20:00', end_time: '05:00' },
        ]);

        const subnavRes = await db.query(
            "SELECT key, route FROM menu_registry WHERE key IN ('master.kiic', 'master.giic', 'import.excel.kiic', 'import.excel.giic') ORDER BY key ASC"
        );
        expect(subnavRes.rows.map((r: { key: string }) => r.key)).toEqual([
            'import.excel.giic',
            'import.excel.kiic',
            'master.giic',
            'master.kiic',
        ]);
    });

    it('manages QGate, Subpart, NG-by-part, Area barcode, and auto-creates video folder on Part Master & Import', async () => {
        // Pick areas for KIIC and GIIC
        const kiicAreaRes = await api('post', '/api/master/areas', {
            code: 'KIIC_TEST_AS1',
            name: 'KIIC Assembly Test Floor',
            area_type: 'internal',
            site_plant: 'KIIC',
            source_check_areas: ['AS1'],
        });
        expect(kiicAreaRes.status).toBe(201);
        kiicAreaId = kiicAreaRes.body.item.id;

        const giicAreaRes = await api('post', '/api/master/areas', {
            code: 'GIIC_TEST_AS1',
            name: 'GIIC Assembly Test Floor',
            area_type: 'internal',
            site_plant: 'GIIC',
            source_check_areas: ['GIIC_AS1'],
        });
        expect(giicAreaRes.status).toBe(201);
        giicAreaId = giicAreaRes.body.item.id;

        // Create QGates
        const qgK = await api('post', '/api/master/qgates', {
            code: 'QG_K99',
            name: 'QGate KIIC 99',
            plant: 'KIIC',
        });
        expect(qgK.status).toBe(201);
        kiicQgateId = qgK.body.item.id;

        const qgG = await api('post', '/api/master/qgates', {
            code: 'QG_G99',
            name: 'QGate GIIC 99',
            plant: 'GIIC',
        });
        expect(qgG.status).toBe(201);
        giicQgateId = qgG.body.item.id;

        // Create SME Check method if missing
        const methodsRes = await api('get', '/api/master/methods');
        const visual = methodsRes.body.items.find((m: { code: string }) => m.code !== 'SME') || methodsRes.body.items[0];
        visualMethodId = visual.id;
        const smeCreate = await api('post', '/api/master/methods', {
            code: 'SME',
            name: 'SME Check',
        });
        if (smeCreate.status === 201) {
            smeMethodId = smeCreate.body.item.id;
        } else {
            const m2 = await api('get', '/api/master/methods');
            smeMethodId = m2.body.items.find((m: { code: string }) => m.code === 'SME').id;
        }

        // Create Subpart
        const spRes = await api('post', '/api/master/subparts', {
            code: 'SUB_COVER_LH',
            name: 'Cover LH Upper',
            plant: 'KIIC',
        });
        expect(spRes.status).toBe(201);
        subpartId = spRes.body.item.id;

        // Create Parts with plant, subparts, and NG types mapped
        const uniquePnK = `PN-TEST-${schema.slice(-6)}-K`;
        const uniquePnG = `PN-TEST-${schema.slice(-6)}-G`;
        createdDirsToClean.push(path.join(UPLOAD_DIR, 'KIIC', uniquePnK));
        createdDirsToClean.push(path.join(UPLOAD_DIR, 'GIIC', uniquePnG));

        const pK = await api('post', '/api/master/parts', {
            part_number: uniquePnK,
            check_area_code: 'AS1',
            plant: 'KIIC',
            material_description: 'KIIC Part With Subpart',
            model: 'MMKI Test',
            working_area_ids: [kiicAreaId],
            subpart_ids: [subpartId],
            ng_type_ids: [saggingNgId],
        });
        expect(pK.status).toBe(201);
        kiicPartId = pK.body.item.id;

        const pG = await api('post', '/api/master/parts', {
            part_number: uniquePnG,
            check_area_code: 'GIIC_AS1',
            plant: 'GIIC',
            material_description: 'GIIC Auto Video Folder Part',
            model: 'HPM GIIC',
            working_area_ids: [giicAreaId],
        });
        expect(pG.status).toBe(201);
        giicPartId = pG.body.item.id;

        // Check video barcode_folders & physical folder created automatically!
        const bfRes = await db.query(
            'SELECT plant, barcode, folder_path FROM barcode_folders WHERE barcode = ANY($1::text[])',
            [[uniquePnK, uniquePnG]]
        );
        expect(bfRes.rowCount).toBe(2);
        expect(fs.existsSync(path.join(UPLOAD_DIR, 'KIIC', uniquePnK))).toBe(true);
        expect(fs.existsSync(path.join(UPLOAD_DIR, 'GIIC', uniquePnG))).toBe(true);

        // Also test Master Excel Import auto-creates video folder in GIIC
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('DATABASE');
        ws.addRow(['CHECK AREA', 'PART NUMBER', 'MATERIAL DESCRIPTION', 'MODEL']);
        const impPn = `PN-IMP-${schema.slice(-6)}`;
        createdDirsToClean.push(path.join(UPLOAD_DIR, 'GIIC', impPn));
        ws.addRow(['GIIC_AS1', impPn, 'Imported GIIC Part', 'GIIC-M']);
        const buf = Buffer.from(await wb.xlsx.writeBuffer());

        const prevRes = await request(app)
            .post('/api/master/import/preview?target=parts&plant=GIIC')
            .set('Authorization', 'Bearer ' + saToken)
            .attach('file', buf, 'parts-giic.xlsx');
        expect(prevRes.status).toBe(200);
        expect(prevRes.body.plant).toBe('GIIC');

        const commitRes = await api('post', '/api/master/import/commit', {
            operation_id: randomUUID(),
            preview_token: prevRes.body.preview_token,
            selected_rows: [2],
            plant: 'GIIC',
        });
        expect(commitRes.status).toBe(200);
        expect(fs.existsSync(path.join(UPLOAD_DIR, 'GIIC', impPn))).toBe(true);

        // Area barcode resolution
        const areaBarcodeRes = await api('get', '/api/irq/areas/resolve-barcode?barcode=KIIC_TEST_AS1&plant=KIIC');
        expect(areaBarcodeRes.status).toBe(200);
        expect(areaBarcodeRes.body.area.id).toBe(kiicAreaId);

        // NG types option returns mapped_part_ids & Subparts filtered by part
        const spList = await api('get', `/api/master/subparts?plant=KIIC&part_variant_id=${kiicPartId}`);
        expect(spList.status).toBe(200);
        expect(spList.body.items.some((s: { id: number }) => s.id === subpartId)).toBe(true);
    });

    it('creates users, submits inspections without inspection_type_id/notes, validates SME Check & <=1MB/<=3 photo limits, and sends Supervisor notifications', async () => {
        // Create Operator and Supervisor roles & users
        const opRoleRes = await api('post', '/api/roles', {
            name: 'Operator Simpl Test ' + schema.slice(-4),
            permissions: ['inspection.create', 'inspection.view_own', 'inspection.edit_own'],
            menus: ['inspection.form', 'inspection.history'],
        });
        const supRoleRes = await api('post', '/api/roles', {
            name: 'Supervisor Simpl Test ' + schema.slice(-4),
            permissions: [
                'inspection.create',
                'inspection.view_own',
                'inspection.view_all',
                'inspection.edit_own',
                'inspection.edit_all',
                'inspection.approve',
                'inspection_dashboard.view',
                'audit.view',
            ],
            menus: ['inspection.form', 'inspection.history', 'inspection.dashboard', 'audit.log'],
        });
        expect(opRoleRes.status).toBe(201);
        expect(supRoleRes.status).toBe(201);

        const opUser = await api('post', '/api/users', {
            username: 'op_' + schema.slice(-6),
            name: 'Op Simpl Test',
            role_id: opRoleRes.body.role.id,
            employee_id: 'OP9901',
            plant: 'KIIC',
        });
        const supUser = await api('post', '/api/users', {
            username: 'sup_' + schema.slice(-6),
            name: 'Sup Simpl Test',
            role_id: supRoleRes.body.role.id,
            employee_id: 'SP9901',
            plant: 'KIIC',
        });
        expect(opUser.status).toBe(201);
        expect(supUser.status).toBe(201);

        // Clear must_change_password so tokens can call protected routes cleanly
        await db.query('UPDATE users SET must_change_password = false WHERE id = ANY($1::int[])', [
            [opUser.body.user.id, supUser.body.user.id],
        ]);
        opToken = jwt.sign({ id: opUser.body.user.id }, JWT_SECRET);
        supToken = jwt.sign({ id: supUser.body.user.id }, JWT_SECRET);

        // 1. Submit regular inspection with auto_schedule=true, NO inspection_type_id, qgate_id, subpart_id + valid PNG photo
        const regPayload = {
            operation_id: randomUUID(),
            auto_schedule: true,
            plant: 'KIIC',
            working_area_id: kiicAreaId,
            qgate_id: kiicQgateId,
            lines: [
                {
                    method_id: visualMethodId,
                    part_variant_id: kiicPartId,
                    subpart_id: subpartId,
                    total_ok: 12,
                    total_ng: 1,
                    total_instant_repair: 0,
                    remarks: '',
                    defects: [{ ng_type_id: saggingNgId, ng_qty: 1, repair_ok_qty: 0, specified_ng_part: 'Edge' }],
                },
            ],
        };
        const regRes = await request(app)
            .post('/api/inspections')
            .set('Authorization', 'Bearer ' + opToken)
            .field('payload', JSON.stringify(regPayload))
            .attach('line_photos_0', TINY_PNG, 'evidence.png');
        expect(regRes.status).toBe(201);
        const batchId = regRes.body.batch.id as number;
        createdBatchIdsForPhotos.push(batchId);
        expect(regRes.body.batch.plant).toBe('KIIC');
        expect(regRes.body.batch.inspection_type_id).toBeNull();
        expect(regRes.body.batch.qgate_id).toBe(kiicQgateId);
        expect(regRes.body.batch.lines[0].subpart_id).toBe(subpartId);
        expect(regRes.body.batch.lines[0].photos).toHaveLength(1);

        // Photo stream accessible via signed view_url without Authorization header
        const signedViewUrl = regRes.body.batch.lines[0].photos[0].view_url as string;
        const photoGetRes = await request(app).get(signedViewUrl);
        expect(photoGetRes.status).toBe(200);
        expect(photoGetRes.headers['content-type']).toContain('image/png');

        // 2. Photo limit enforcement: > 1 MB rejected, fake JPG rejected, > 3 photos rejected
        const bigPayload = { ...regPayload, operation_id: randomUUID() };
        const oversizeBuf = Buffer.alloc(1_048_577, 0xff);
        const oversizeRes = await request(app)
            .post('/api/inspections')
            .set('Authorization', 'Bearer ' + opToken)
            .field('payload', JSON.stringify(bigPayload))
            .attach('line_photos_0', oversizeBuf, 'too-big.jpg');
        expect(oversizeRes.status).toBe(400);

        const fakeImgRes = await request(app)
            .post('/api/inspections')
            .set('Authorization', 'Bearer ' + opToken)
            .field('payload', JSON.stringify({ ...regPayload, operation_id: randomUUID() }))
            .attach('line_photos_0', Buffer.from('not-an-image'), 'fake.jpg');
        expect(fakeImgRes.status).toBe(400);

        const fourPhotosRes = await request(app)
            .post('/api/inspections')
            .set('Authorization', 'Bearer ' + opToken)
            .field('payload', JSON.stringify({ ...regPayload, operation_id: randomUUID() }))
            .attach('line_photos_0', TINY_PNG, 'p1.png')
            .attach('line_photos_0', TINY_PNG, 'p2.png')
            .attach('line_photos_0', TINY_PNG, 'p3.png')
            .attach('line_photos_0', TINY_PNG, 'p4.png');
        expect(fourPhotosRes.status).toBe(400);

        // 3. SME Check mode: rejected without photo, accepted with photo and zero OK/NG
        const smePayloadNoPhoto = {
            operation_id: randomUUID(),
            auto_schedule: true,
            plant: 'GIIC',
            working_area_id: giicAreaId,
            qgate_id: giicQgateId,
            lines: [
                {
                    method_id: smeMethodId,
                    part_variant_id: giicPartId,
                    total_ok: 0,
                    total_ng: 0,
                    defects: [],
                },
            ],
        };
        const smeMissingRes = await api('post', '/api/inspections', smePayloadNoPhoto, supToken);
        expect(smeMissingRes.status).toBe(400);

        const smeOkRes = await request(app)
            .post('/api/inspections')
            .set('Authorization', 'Bearer ' + supToken)
            .field('payload', JSON.stringify({ ...smePayloadNoPhoto, operation_id: randomUUID() }))
            .attach('line_photos_0', TINY_PNG, 'sme.png');
        expect(smeOkRes.status).toBe(201);
        createdBatchIdsForPhotos.push(smeOkRes.body.batch.id);
        expect(smeOkRes.body.batch.plant).toBe('GIIC');
        expect(smeOkRes.body.batch.lines[0].is_sme_check).toBe(true);
        expect(smeOkRes.body.batch.lines[0].total_ok).toBe(0);
        expect(smeOkRes.body.batch.lines[0].total_ng).toBe(0);

        // 4. Supervisor Notification check after Operator edit request
        const notifBefore = await api('get', '/api/inspections/notifications', undefined, supToken);
        expect(notifBefore.status).toBe(200);
        expect(notifBefore.body.enabled).toBe(true);
        expect(notifBefore.body.pending_count).toBe(0);

        const opNotif = await api('get', '/api/inspections/notifications', undefined, opToken);
        expect(opNotif.body.enabled).toBe(false);

        const editReqRes = await api(
            'post',
            `/api/inspections/${batchId}/edit-requests`,
            {
                reason: 'Salah input total OK oleh operator',
                proposed_payload: {
                    ...regPayload,
                    lines: [
                        {
                            ...regPayload.lines[0],
                            total_ok: 15,
                            keep_photo_ids: [regRes.body.batch.lines[0].photos[0].id],
                        },
                    ],
                },
            },
            opToken
        );
        expect(editReqRes.status).toBe(201);

        const notifAfter = await api('get', '/api/inspections/notifications', undefined, supToken);
        expect(notifAfter.body.pending_count).toBe(1);
        expect(notifAfter.body.items[0].batch_id).toBe(batchId);

        // 5. KIIC vs GIIC filters across History, Dashboard (including batches with null inspection_type_id!), Audit Log
        const histGiic = await api('get', '/api/inspections?plant=GIIC', undefined, supToken);
        expect(histGiic.status).toBe(200);
        expect(histGiic.body.items.every((i: { plant: string }) => i.plant === 'GIIC')).toBe(true);
        expect(histGiic.body.items.some((i: { id: number }) => i.id === smeOkRes.body.batch.id)).toBe(true);

        const dashKiic = await api('get', '/api/inspection-dashboard/summary?plant=KIIC&all_dates=true', undefined, supToken);
        expect(dashKiic.status).toBe(200);
        expect(dashKiic.body.kpis.total_ok).toBe(12); // batch without inspection_type_id MUST still be counted!

        const auditGiic = await api('get', '/api/audit-logs?plant=GIIC', undefined, supToken);
        expect(auditGiic.status).toBe(200);
        expect(auditGiic.body.items.length).toBeGreaterThan(0);
        expect(auditGiic.body.items.every((r: { plant: string }) => r.plant === 'GIIC')).toBe(true);
    });
});
