import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { randomUUID } from 'crypto';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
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
import { runPlantPlacementMigration } from '../irq/plantPlacementMigration';
import { runBarcodeMenuMigration } from '../irq/barcodeMenuMigration';
import { runAdminQcUserManageMigration } from '../irq/adminQcUserManageMigration';
import { runDefectTroubleRolesMigration } from '../irq/defectTroubleRolesMigration';
import { runLivePresenceApiStudioMigration } from '../irq/livePresenceApiStudioMigration';
import { runOperatorMigrasiInspectionMigration } from '../irq/operatorMigrasiInspectionMigration';
import { runAppServerConfigMigration } from '../irq/appServerConfigMigration';
import { JWT_SECRET, getTestDatabaseUrl } from '../config';
import inspectionsRouter from '../routes/inspections';
import inspectionDashboardRouter from '../routes/inspectionDashboard';
import irqRouter from '../routes/irq';
import masterRouter from '../routes/master';
import meRouter from '../routes/me';
import troubleRouter from '../routes/trouble';
import presenceRouter from '../routes/presence';
import sopRouter from '../routes/sop';
import appConfigRouter from '../routes/appConfig';
import { apiStudioAdminRouter, externalApiConsumerRouter } from '../routes/apiStudio';

const url = process.env.TEST_DATABASE_URL;

// Minimal valid 1x1 PNG buffer for photo upload tests
const TINY_PNG = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
);

describe.skipIf(!url)('Phase 2 Features: Per-NG Photos, Spesifik Part NG, Offline Sync, Trouble, Leader/GM, Hard Delete, Presence & API Studio', () => {
    const schema = 'phase2_' + randomUUID().replaceAll('-', '');
    let admin: Pool;
    let db: Pool;

    let saToken: string;
    let opToken: string;
    let leaderToken: string;
    let gmToken: string;

    let areaId: number;
    let qgateId: number;
    let qgateCode: string;
    let methodId: number;
    let ngType1Id: number;
    let ngType2Id: number;
    let partUsedId: number;
    let partUnusedId: number;
    let spUsedId: number;
    let spUnusedId: number;
    let firstBatchId: number;

    const createdDirs: string[] = [];

    const app = express();
    app.use(express.json());
    app.use('/api/me', meRouter);
    app.use('/api/irq', irqRouter);
    app.use('/api/inspections', inspectionsRouter);
    app.use('/api/inspection-dashboard', inspectionDashboardRouter);
    app.use('/api/master', masterRouter);
    app.use('/api/trouble', troubleRouter);
    app.use('/api/presence', presenceRouter);
    app.use('/api/sop', sopRouter);
    app.use('/api/app-config', appConfigRouter);
    app.use('/api/studio', apiStudioAdminRouter);
    app.use('/api/external/v1', externalApiConsumerRouter);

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
        await runPlantPlacementMigration(db, 'apply');
        await runBarcodeMenuMigration(db, 'apply');
        await runAdminQcUserManageMigration(db, 'apply');

        vi.spyOn(pool, 'connect').mockImplementation(() => db.connect() as never);
        vi.spyOn(pool, 'query').mockImplementation((...args: unknown[]) =>
            (db.query as (...a: unknown[]) => unknown)(...args) as never
        );
        vi.spyOn(accessPool, 'query').mockImplementation((...args: unknown[]) =>
            (db.query as (...a: unknown[]) => unknown)(...args) as never
        );

        // Apply 014 & 015 + idempotent re-apply
        const d14 = await runDefectTroubleRolesMigration(db, 'dry-run');
        expect(d14.ready).toBe(true);
        const a14 = await runDefectTroubleRolesMigration(db, 'apply');
        expect(a14.applied).toBe(true);
        const re14 = await runDefectTroubleRolesMigration(db, 'apply');
        expect(re14.applied).toBe(true);

        const d15 = await runLivePresenceApiStudioMigration(db, 'dry-run');
        expect(d15.ready).toBe(true);
        const a15 = await runLivePresenceApiStudioMigration(db, 'apply');
        expect(a15.applied).toBe(true);
        const re15 = await runLivePresenceApiStudioMigration(db, 'apply');
        expect(re15.applied).toBe(true);

        const d16 = await runOperatorMigrasiInspectionMigration(db, 'dry-run');
        expect(d16.ready).toBe(true);
        const a16 = await runOperatorMigrasiInspectionMigration(db, 'apply');
        expect(a16.applied).toBe(true);
        const re16 = await runOperatorMigrasiInspectionMigration(db, 'apply');
        expect(re16.applied).toBe(true);

        const d17 = await runAppServerConfigMigration(db, 'dry-run');
        expect(d17.ready).toBe(true);
        const a17 = await runAppServerConfigMigration(db, 'apply');
        expect(a17.applied).toBe(true);
        const re17 = await runAppServerConfigMigration(db, 'apply');
        expect(re17.applied).toBe(true);

        const saRow = (await db.query("SELECT id FROM users WHERE username = 'admin' LIMIT 1")).rows[0];
        saToken = jwt.sign({ id: saRow.id, role: 'admin', must_change_password: false }, JWT_SECRET);

        await db.query(
            `INSERT INTO computers (computer_code, name, plant, is_active) VALUES ('PC-P2-01', 'Line P2', 'KIIC', true) ON CONFLICT DO NOTHING`
        );

        const opRole = (await db.query("SELECT id FROM roles WHERE lower(name) = 'operator' LIMIT 1")).rows[0];
        const leaderRole = (await db.query("SELECT id FROM roles WHERE lower(name) = 'leader' LIMIT 1")).rows[0];
        const gmRole = (await db.query("SELECT id FROM roles WHERE lower(name) = 'gm' LIMIT 1")).rows[0];
        expect(leaderRole).toBeDefined();
        expect(gmRole).toBeDefined();

        const opIns = await db.query(
            `INSERT INTO users (username, name, role, role_id, employee_id, assigned_computer_code, plant, password_hash, is_active, must_change_password)
             VALUES ('p2_operator', 'Operator P2', 'operator', $1, 'EMP-P2-OP', 'PC-P2-01', 'KIIC', 'hash', true, false) RETURNING id`,
            [opRole.id]
        );
        opToken = jwt.sign({ id: opIns.rows[0].id, role: 'operator', must_change_password: false }, JWT_SECRET);

        const ldIns = await db.query(
            `INSERT INTO users (username, name, role, role_id, employee_id, plant, password_hash, is_active, must_change_password)
             VALUES ('p2_leader', 'Leader P2', 'operator', $1, 'EMP-P2-LD', 'KIIC', 'hash', true, false) RETURNING id`,
            [leaderRole.id]
        );
        leaderToken = jwt.sign({ id: ldIns.rows[0].id, role: 'operator', must_change_password: false }, JWT_SECRET);

        const gmIns = await db.query(
            `INSERT INTO users (username, name, role, role_id, plant, password_hash, is_active, must_change_password)
             VALUES ('p2_gm', 'General Manager P2', 'admin', $1, 'KIIC', 'hash', true, false) RETURNING id`,
            [gmRole.id]
        );
        gmToken = jwt.sign({ id: gmIns.rows[0].id, role: 'admin', must_change_password: false }, JWT_SECRET);

        const areaRow = (
            await db.query("SELECT id FROM inspection_working_areas WHERE area_type = 'internal' AND is_active ORDER BY id ASC LIMIT 1")
        ).rows[0];
        areaId = areaRow.id;

        // Create QGate explicitly bound to areaId
        const qgRes = await request(app)
            .post('/api/master/qgates')
            .set('Authorization', `Bearer ${saToken}`)
            .send({ code: 'QGATE_P2_A', name: 'QGate P2 Auto Area', plant: 'KIIC', working_area_id: areaId });
        expect(qgRes.status).toBe(201);
        qgateId = qgRes.body.item.id;
        qgateCode = qgRes.body.item.code;

        const mRow = (
            await db.query("SELECT id FROM inspection_methods WHERE upper(code) <> 'SME' ORDER BY id ASC LIMIT 1")
        ).rows[0];
        methodId = mRow.id;

        const ngs = (await db.query('SELECT id FROM ng_types WHERE is_active ORDER BY id ASC LIMIT 2')).rows;
        ngType1Id = ngs[0].id;
        ngType2Id = ngs[1].id;

        // Create 2 parts & 2 Spesifik Part NG (1 used, 1 unused for hard-delete & bulk-delete test)
        const p1 = await request(app)
            .post('/api/master/parts')
            .set('Authorization', `Bearer ${saToken}`)
            .send({
                part_number: 'P2-USED-001',
                check_area_code: 'AS1',
                plant: 'KIIC',
                material_description: 'Part P2 Digunakan',
                working_area_ids: [areaId],
            });
        expect(p1.status).toBe(201);
        partUsedId = p1.body.item.id;
        createdDirs.push(path.join(UPLOAD_DIR, 'KIIC', 'P2-USED-001'));

        const p2 = await request(app)
            .post('/api/master/parts')
            .set('Authorization', `Bearer ${saToken}`)
            .send({
                part_number: 'P2-UNUSED-002',
                check_area_code: 'AS1',
                plant: 'KIIC',
                material_description: 'Part P2 Belum Dipakai',
                working_area_ids: [areaId],
            });
        expect(p2.status).toBe(201);
        partUnusedId = p2.body.item.id;
        createdDirs.push(path.join(UPLOAD_DIR, 'KIIC', 'P2-UNUSED-002'));

        const sp1 = await request(app)
            .post('/api/master/subparts')
            .set('Authorization', `Bearer ${saToken}`)
            .send({
                code: 'SP_P2_BRACKET',
                name: 'Bracket Cover LH',
                plant: 'KIIC',
                part_variant_ids: [partUsedId],
            });
        expect(sp1.status).toBe(201);
        spUsedId = sp1.body.item.id;

        const sp2 = await request(app)
            .post('/api/master/subparts')
            .set('Authorization', `Bearer ${saToken}`)
            .send({
                code: 'SP_P2_UNUSED',
                name: 'Clip Unused',
                plant: 'KIIC',
                part_variant_ids: [partUnusedId],
            });
        expect(sp2.status).toBe(201);
        spUnusedId = sp2.body.item.id;
    }, 30000);

    afterAll(async () => {
        vi.restoreAllMocks();
        await db?.end();
        await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
        await admin?.end();
        for (const dir of createdDirs) {
            try {
                fs.rmSync(dir, { recursive: true, force: true });
            } catch {
                // ignore
            }
        }
    });

    it('1. GM role strictly receives ONLY inspection.dashboard menu and lands on /inspection-dashboard', async () => {
        const res = await request(app).get('/api/me/menus').set('Authorization', `Bearer ${gmToken}`);
        expect(res.status).toBe(200);
        const keys = (res.body.menus as Array<{ key: string }>).map((m) => m.key);
        expect(keys).toEqual(['inspection.dashboard']);
        expect(res.body.landing_route).toBe('/inspection-dashboard');

        // GM allowed on dashboard, blocked on master/trouble/studio/presence
        const dashRes = await request(app)
            .get('/api/inspection-dashboard/summary')
            .set('Authorization', `Bearer ${gmToken}`);
        expect(dashRes.status).toBe(200);

        const masterRes = await request(app).get('/api/master/parts').set('Authorization', `Bearer ${gmToken}`);
        expect(masterRes.status).toBe(403);

        const troubleRes = await request(app).get('/api/trouble').set('Authorization', `Bearer ${gmToken}`);
        expect(troubleRes.status).toBe(403);
    });

    it('2. Scanning QGate barcode automatically resolves QGate AND linked Area Kerja', async () => {
        const res = await request(app)
            .get(`/api/irq/areas/resolve-barcode?barcode=${encodeURIComponent(qgateCode)}`)
            .set('Authorization', `Bearer ${opToken}`);
        expect(res.status).toBe(200);
        expect(res.body.kind).toBe('qgate');
        expect(res.body.qgate.id).toBe(qgateId);
        expect(res.body.area).toBeTruthy();
        expect(res.body.area.id).toBe(areaId);
    });

    it('3. Operator submits inspection with per-NG Spesifik Part NG, per-NG photos (2 separate NG rows), and offline timestamp preserving off-hours H-1 date', async () => {
        // Compute yesterday & today in Jakarta (+07:00) dynamically so test is clock-proof
        const jakartaToday = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date());
        const dParts = jakartaToday.split('-').map(Number);
        const yesterdayIso = new Date(Date.UTC(dParts[0], dParts[1] - 1, dParts[2] - 1))
            .toISOString()
            .slice(0, 10);
        const twoDaysAgoIso = new Date(Date.UTC(dParts[0], dParts[1] - 1, dParts[2] - 2))
            .toISOString()
            .slice(0, 10);

        // Batch 1: Submitted offline at twoDaysAgo 21:30 WIB -> Night Shift, working_date = twoDaysAgo
        const payload1 = {
            operation_id: randomUUID(),
            plant: 'KIIC',
            auto_schedule: true,
            working_area_id: areaId,
            qgate_id: qgateId,
            client_submitted_at: `${twoDaysAgoIso}T21:30:00+07:00`,
            lines: [
                {
                    method_id: methodId,
                    part_variant_id: partUsedId,
                    total_ok: 95,
                    total_ng: 5,
                    total_instant_repair: 2,
                    defects: [
                        {
                            ng_type_id: ngType1Id,
                            subpart_id: spUsedId,
                            ng_qty: 3,
                            repair_ok_qty: 1,
                            specified_ng_part: 'Sisi kiri atas',
                        },
                        {
                            ng_type_id: ngType2Id,
                            subpart_id: spUsedId,
                            ng_qty: 2,
                            repair_ok_qty: 1,
                            specified_ng_part: 'Sudut kanan',
                        },
                    ],
                },
            ],
        };

        const create1 = await request(app)
            .post('/api/inspections')
            .set('Authorization', `Bearer ${opToken}`)
            .field('payload', JSON.stringify(payload1))
            .attach('defect_photos_0_0', TINY_PNG, 'ng1_a.png')
            .attach('defect_photos_0_0', TINY_PNG, 'ng1_b.png')
            .attach('defect_photos_0_1', TINY_PNG, 'ng2_a.png');
        expect(create1.status).toBe(201);
        firstBatchId = create1.body.batch.id;
        expect(create1.body.batch.working_date).toBe(twoDaysAgoIso);
        expect(create1.body.batch.lines[0].defects).toHaveLength(2);
        expect(create1.body.batch.lines[0].defects[0].subpart_name).toBe('Bracket Cover LH');
        expect(create1.body.batch.lines[0].defects[0].photos).toHaveLength(2);
        expect(create1.body.batch.lines[0].defects[1].photos).toHaveLength(1);

        // Batch 2: Submitted offline during Shift 2 overtime at yesterday 06:30 WIB -> still working_date = twoDaysAgo (H-1!)
        const payload2 = {
            operation_id: randomUUID(),
            plant: 'KIIC',
            auto_schedule: true,
            working_area_id: areaId,
            qgate_id: qgateId,
            client_submitted_at: `${yesterdayIso}T06:30:00+07:00`,
            lines: [
                {
                    method_id: methodId,
                    part_variant_id: partUsedId,
                    total_ok: 48,
                    total_ng: 2,
                    total_instant_repair: 0,
                    defects: [
                        {
                            ng_type_id: ngType1Id,
                            subpart_id: spUsedId,
                            ng_qty: 2,
                            repair_ok_qty: 0,
                            specified_ng_part: 'Sisi kiri atas',
                        },
                    ],
                },
            ],
        };
        const create2 = await request(app)
            .post('/api/inspections')
            .set('Authorization', `Bearer ${opToken}`)
            .field('payload', JSON.stringify(payload2))
            .attach('defect_photos_0_0', TINY_PNG, 'repeat_ng.png');
        expect(create2.status).toBe(201);
        expect(create2.body.batch.working_date).toBe(twoDaysAgoIso);
        expect(create2.body.batch.client_submitted_at).toBeTruthy();
    });

    it('4. Trouble Registration blocks Operator (403) and works end-to-end for Leader (toggle, list, update, export CSV/XLSX/JSON, bulk-delete)', async () => {
        // Operator blocked
        const opBlock = await request(app)
            .post('/api/trouble/toggle')
            .set('Authorization', `Bearer ${opToken}`)
            .send({ batch_id: firstBatchId, register: true });
        expect(opBlock.status).toBe(403);

        // Leader registers batch to Trouble Registration
        const ldReg = await request(app)
            .post('/api/trouble/toggle')
            .set('Authorization', `Bearer ${leaderToken}`)
            .send({ batch_id: firstBatchId, register: true, severity: 'high' });
        expect(ldReg.status).toBe(201);
        expect(ldReg.body.registered).toBe(true);
        const troubleId = ldReg.body.item.id;

        // Leader lists and updates follow-up details
        const listRes = await request(app).get('/api/trouble').set('Authorization', `Bearer ${leaderToken}`);
        expect(listRes.status).toBe(200);
        expect(listRes.body.items.length).toBeGreaterThanOrEqual(1);

        const updRes = await request(app)
            .put(`/api/trouble/${troubleId}`)
            .set('Authorization', `Bearer ${leaderToken}`)
            .send({
                status: 'countermeasure',
                severity: 'critical',
                pic_name: 'Budi QA',
                root_cause: 'Jig longgar di pos AS1',
                countermeasure: 'Pengencangan jig & kalibrasi harian',
            });
        expect(updRes.status).toBe(200);
        expect(updRes.body.item.status).toBe('countermeasure');

        // Export CSV, JSON, XLSX
        const csvRes = await request(app)
            .get('/api/trouble/export?format=csv')
            .set('Authorization', `Bearer ${leaderToken}`);
        expect(csvRes.status).toBe(200);
        expect(csvRes.text).toContain('P2-USED-001');

        const jsonRes = await request(app)
            .get('/api/trouble/export?format=json')
            .set('Authorization', `Bearer ${leaderToken}`);
        expect(jsonRes.status).toBe(200);
        expect(jsonRes.body.items[0].pic_name).toBe('Budi QA');

        const xlsxRes = await request(app)
            .get('/api/trouble/export?format=xlsx')
            .set('Authorization', `Bearer ${leaderToken}`);
        expect(xlsxRes.status).toBe(200);
        expect(xlsxRes.headers['content-type']).toContain('spreadsheetml');

        // Bulk delete
        const bulkRes = await request(app)
            .post('/api/trouble/bulk-delete')
            .set('Authorization', `Bearer ${leaderToken}`)
            .send({ ids: [troubleId] });
        expect(bulkRes.status).toBe(200);
        expect(bulkRes.body.deleted_count).toBe(1);
    });

    it('5. Dashboard Repeat-NG detects recurring Part + Spesifik Part NG and serves detail popup incidents with photos', async () => {
        const sumRes = await request(app)
            .get('/api/inspection-dashboard/summary?all_dates=true')
            .set('Authorization', `Bearer ${gmToken}`);
        expect(sumRes.status).toBe(200);
        const repeats = sumRes.body.repeat_spesifik_ng as Array<{
            part_number: string;
            spesifik_part_ng: string;
            occurrence_count: number;
            total_ng_qty: number;
        }>;
        const match = repeats.find(
            (r) => r.part_number === 'P2-USED-001' && r.spesifik_part_ng === 'Bracket Cover LH'
        );
        expect(match).toBeDefined();
        expect(match!.occurrence_count).toBe(2);
        expect(match!.total_ng_qty).toBe(7);

        const detRes = await request(app)
            .get(
                `/api/inspection-dashboard/repeat-ng-detail?part_number=P2-USED-001&spesifik_part_ng=${encodeURIComponent(
                    'Bracket Cover LH'
                )}`
            )
            .set('Authorization', `Bearer ${gmToken}`);
        expect(detRes.status).toBe(200);
        expect(detRes.body.incidents.length).toBeGreaterThanOrEqual(2);
        expect(detRes.body.incidents[0].photos.length).toBeGreaterThanOrEqual(1);
    });

    it('6. Master Data Hard Delete & Bulk Delete protect referenced records and permanently delete unused ones', async () => {
        // Used part must be blocked (409) with plain-Indonesian reason
        const blk = await request(app)
            .delete(`/api/master/parts/${partUsedId}`)
            .set('Authorization', `Bearer ${saToken}`);
        expect(blk.status).toBe(409);
        expect(String(blk.body.message)).toMatch(/dipakai/i);

        // Bulk delete mix: 1 used + 1 unused
        const bulk = await request(app)
            .post('/api/master/parts/bulk-delete')
            .set('Authorization', `Bearer ${saToken}`)
            .send({ ids: [partUsedId, partUnusedId] });
        expect(bulk.status).toBe(200);
        expect(bulk.body.deleted_count).toBe(1);
        expect(bulk.body.blocked_count).toBe(1);

        // Verify unused part is truly gone (hard delete, not soft delete)
        const checkUnused = await db.query('SELECT id FROM part_variants WHERE id = $1', [partUnusedId]);
        expect(checkUnused.rowCount).toBe(0);

        // Verify Spesifik Part NG bulk delete: used blocked, unused permanently deleted
        const spBulk = await request(app)
            .post('/api/master/subparts/bulk-delete')
            .set('Authorization', `Bearer ${saToken}`)
            .send({ ids: [spUsedId, spUnusedId] });
        expect(spBulk.status).toBe(200);
        expect(spBulk.body.deleted_count).toBe(1);
        expect(spBulk.body.blocked_count).toBe(1);
    });

    it('7. Live Active Users monitor tracks Web & Android APK sessions for Super Admin and blocks Operator', async () => {
        const hb = await request(app)
            .post('/api/presence/heartbeat')
            .set('Authorization', `Bearer ${opToken}`)
            .send({
                session_key: 'sess-eda52-test-001',
                platform: 'android_apk',
                device_label: 'Honeywell EDA52',
                current_route: '/inspections/new',
                plant: 'KIIC',
            });
        expect(hb.status).toBe(200);

        const opDenied = await request(app)
            .get('/api/presence/active')
            .set('Authorization', `Bearer ${opToken}`);
        expect(opDenied.status).toBe(403);

        const saView = await request(app)
            .get('/api/presence/active?online_only=true')
            .set('Authorization', `Bearer ${saToken}`);
        expect(saView.status).toBe(200);
        expect(saView.body.summary.online_apk).toBeGreaterThanOrEqual(1);
        const found = (saView.body.sessions as Array<{ device_label: string }>).find(
            (s) => s.device_label === 'Honeywell EDA52'
        );
        expect(found).toBeDefined();
    });

    it('8. API Studio enforces read-only SQL guard, issues API Keys, serves external endpoint, and logs access', async () => {
        // Block write SQL
        const badWrite = await request(app)
            .post('/api/studio/endpoints/preview')
            .set('Authorization', `Bearer ${saToken}`)
            .send({ sql_query: 'DELETE FROM users' });
        expect(badWrite.status).toBe(400);

        // Block sensitive column access
        const badSecret = await request(app)
            .post('/api/studio/endpoints/preview')
            .set('Authorization', `Bearer ${saToken}`)
            .send({ sql_query: 'SELECT password_hash FROM users' });
        expect(badSecret.status).toBe(400);

        // Create API Key
        const keyRes = await request(app)
            .post('/api/studio/keys')
            .set('Authorization', `Bearer ${saToken}`)
            .send({ name: 'ERP Test Consumer', description: 'Integration test' });
        expect(keyRes.status).toBe(201);
        const rawKey = keyRes.body.raw_api_key as string;
        expect(rawKey.startsWith('qgate_live_')).toBe(true);

        // Invalid key rejected
        const badAuth = await request(app)
            .get('/api/external/v1/ng-rate-harian')
            .set('x-api-key', 'invalid-key');
        expect(badAuth.status).toBe(401);

        // Valid key succeeds
        const extRes = await request(app)
            .get('/api/external/v1/ng-rate-harian?plant=KIIC')
            .set('x-api-key', rawKey);
        expect(extRes.status).toBe(200);
        expect(extRes.body.endpoint).toBe('ng-rate-harian');
        expect(Array.isArray(extRes.body.data)).toBe(true);
        expect(extRes.body.row_count).toBeGreaterThanOrEqual(1);

        // Access logged
        const logsRes = await request(app)
            .get('/api/studio/logs')
            .set('Authorization', `Bearer ${saToken}`);
        expect(logsRes.status).toBe(200);
        expect(logsRes.body.items[0].endpoint_slug).toBe('ng-rate-harian');
    });

    it('9. SOP Portal API restricts SOP listing and download strictly to Super Admin', async () => {
        const deniedList = await request(app).get('/api/sop/list').set('Authorization', `Bearer ${opToken}`);
        expect(deniedList.status).toBe(403);

        const deniedPdf = await request(app)
            .get('/api/sop/download/sop-pengguna?format=pdf')
            .set('Authorization', `Bearer ${opToken}`);
        expect(deniedPdf.status).toBe(403);

        const listRes = await request(app).get('/api/sop/list').set('Authorization', `Bearer ${saToken}`);
        expect(listRes.status).toBe(200);
        const userSop = (listRes.body.items as Array<{ id: string; has_pdf: boolean; has_markdown: boolean }>).find(
            (d) => d.id === 'sop-pengguna'
        );
        expect(userSop).toBeDefined();
        expect(userSop!.has_markdown).toBe(true);
        expect(userSop!.has_pdf).toBe(true);

        const pdfRes = await request(app)
            .get('/api/sop/download/sop-pengguna?format=pdf')
            .set('Authorization', `Bearer ${saToken}`);
        expect(pdfRes.status).toBe(200);
        expect(pdfRes.headers['content-type']).toContain('application/pdf');
    });

    it('10. Migration 016 grants Operator Migrasi accounts full access to Input Inspeksi & Riwayat Input', async () => {
        const opMigRole = (
            await db.query("SELECT id FROM roles WHERE lower(name) = 'operator migrasi' LIMIT 1")
        ).rows[0];
        const opMigIns = await db.query(
            `INSERT INTO users (username, name, role, role_id, employee_id, assigned_computer_code, plant, password_hash, is_active, must_change_password)
             VALUES ('p2_op_migrasi', 'Operator Migrasi P2', 'operator', $1, 'EMP-P2-MIG', 'PC-P2-01', 'KIIC', 'hash', true, false) RETURNING id`,
            [opMigRole.id]
        );
        const opMigToken = jwt.sign(
            { id: opMigIns.rows[0].id, role: 'operator', must_change_password: false },
            JWT_SECRET
        );

        const menusRes = await request(app)
            .get('/api/me/menus')
            .set('Authorization', `Bearer ${opMigToken}`);
        expect(menusRes.status).toBe(200);
        const keys = (menusRes.body.menus as Array<{ key: string }>).map((m) => m.key);
        expect(keys).toContain('inspection.form');
        expect(keys).toContain('inspection.history');

        const optRes = await request(app)
            .get('/api/irq/options')
            .set('Authorization', `Bearer ${opMigToken}`);
        expect(optRes.status).toBe(200);
    });

    it('11. Migration 017 Server & APK Config defaults to 192.168.2.10:3011, switches to Internet HTTPS for Super Admin, and blocks Operator', async () => {
        // Public endpoint defaults to http://192.168.2.10:3011
        const ep1 = await request(app).get('/api/app-config/endpoint');
        expect(ep1.status).toBe(200);
        expect(ep1.body.effective_url).toBe('http://192.168.2.10:3011');
        expect(ep1.body.active_mode).toBe('lan_dev');

        // Operator cannot manage server config
        const opBlock = await request(app)
            .get('/api/app-config')
            .set('Authorization', `Bearer ${opToken}`);
        expect(opBlock.status).toBe(403);

        // Super Admin switches to public HTTPS domain
        const upd = await request(app)
            .put('/api/app-config')
            .set('Authorization', `Bearer ${saToken}`)
            .send({
                primary_server_url: 'http://192.168.2.10:3011',
                public_internet_url: 'https://qgate.example.com',
                active_mode: 'internet',
                force_switch_clients: true,
                apk_version_label: '2.0.0',
            });
        expect(upd.status).toBe(200);
        expect(upd.body.config.effective_url).toBe('https://qgate.example.com');
        expect(upd.body.qr_payload).toBe('QGATE_SERVER::https://qgate.example.com');

        // Public endpoint now broadcasts the Internet URL with LAN fallback
        const ep2 = await request(app).get('/api/app-config/endpoint');
        expect(ep2.status).toBe(200);
        expect(ep2.body.effective_url).toBe('https://qgate.example.com');
        expect(ep2.body.failover_candidates).toContain('http://192.168.2.10:3011');
    });
});
