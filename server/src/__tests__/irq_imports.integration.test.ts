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
import { JWT_SECRET, getTestDatabaseUrl } from '../config';
import importsRouter from '../routes/imports';
import masterRouter from '../routes/master';
import rolesRouter from '../routes/roles';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Stage 6 Historical Excel Import, Reconciliation & Inspector Alias integration', () => {
    const schema = 'stage6_' + randomUUID().replaceAll('-', '');
    let admin: Pool;
    let db: Pool;
    let saToken: string;
    let opToken: string;
    let qcToken: string;
    let as1AreaId: number;

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/roles', rolesRouter);
    app.use('/api/master', masterRouter);
    app.use('/api/imports', importsRouter);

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

    it('runs migration 007 dry-run, apply, safe rollback, re-apply, and activates import.excel menu', async () => {
        const dry = await runImportsMigration(db, 'dry-run');
        expect(dry.ready).toBe(true);
        expect(dry.applied).toBe(false);

        const appRes = await runImportsMigration(db, 'apply');
        expect(appRes.applied).toBe(true);

        const downRes = await runImportsMigration(db, 'down');
        expect(downRes.applied).toBe(false);

        const reapplyRes = await runImportsMigration(db, 'apply');
        expect(reapplyRes.applied).toBe(true);

        const menu = await db.query("SELECT is_available FROM menu_registry WHERE key = 'import.excel'");
        expect(menu.rows[0].is_available).toBe(true);
    });

    it('enforces RBAC on /api/imports and previews/commits record_irq without double counting OK/NG', async () => {
        as1AreaId = (
            await db.query("SELECT id FROM inspection_working_areas WHERE code = 'KIIC_AS1'")
        ).rows[0].id;

        const qcRoleId = (await db.query("SELECT id FROM roles WHERE lower(name) = 'admin qc'")).rows[0]
            .id;
        const opRoleId = (await db.query("SELECT id FROM roles WHERE lower(name) = 'operator'")).rows[0]
            .id;

        const opRes = await db.query(
            `INSERT INTO users (username, email, password_hash, name, role, role_id, employee_id, is_active)
             VALUES ('op.hist', 'op.hist@test.local', 'hash', 'Operator Hist', 'operator', $1, 'OPH1', true) RETURNING id`,
            [opRoleId]
        );
        const qcRes = await db.query(
            `INSERT INTO users (username, email, password_hash, name, role, role_id, is_active)
             VALUES ('qc.hist', 'qc.hist@test.local', 'hash', 'Admin QC Hist', 'admin', $1, true) RETURNING id`,
            [qcRoleId]
        );
        opToken = jwt.sign({ id: opRes.rows[0].id }, JWT_SECRET);
        qcToken = jwt.sign({ id: qcRes.rows[0].id }, JWT_SECRET);

        // Operator rejected with 403
        const opDeny = await request(app)
            .get('/api/imports/jobs')
            .set('Authorization', 'Bearer ' + opToken);
        expect(opDeny.status).toBe(403);

        // Create known part in AS1
        await request(app)
            .post('/api/master/parts')
            .set('Authorization', 'Bearer ' + saToken)
            .send({
                part_number: '68100B011P',
                check_area_code: 'AS1',
                material_description: 'PANEL ASSY',
                model: 'MMKI',
                product_type: 'FG',
                manufactured_by: 'KIIC',
                customer: 'MMKI',
                unique_code: '68100B011P_AS1',
                working_area_ids: [as1AreaId],
            });

        // Build consolidated Record IRQ workbook with:
        // Row 2: Clean row with 2 defect blocks (Total OK=100, Total NG=5, Repair=2; Defects: Dust 3, Scratch 2)
        // Row 3: Historical anomaly row (repair > NG: OK=50, NG=2, Repair=4; plus future date 2028-01-01 + unknown part + empty method)
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('01. Internal and Supplier');
        ws.addRow([
            'Timestamp',
            'Working Date',
            'Working Shift',
            'Inspector Name',
            'Inspection Type',
            'Working Area',
            'Method Checking',
            'Part Number',
            'Total OK',
            'Total NG',
            'Total OK Instant Repair',
            'Remarks',
            'Specified NG Parts',
            'NG Type',
            'Qty',
            'OK Instant Repair',
            'Specified NG Parts',
            'NG Type',
            'Qty',
            'OK Instant Repair',
        ]);
        ws.addRow([
            '2026-10-01 08:00:00',
            '2026-10-01',
            'Day shift',
            'Galih',
            'Initial Check at Internal KIIC',
            'KIIC Assembly 1st Floor',
            '100% Check',
            '68100B011P',
            100,
            5,
            2,
            'Clean historical',
            'Sisi A',
            'Dust',
            3,
            1,
            'Sisi B',
            'Scratch',
            2,
            1,
        ]);
        ws.addRow([
            '2028-01-01 10:00:00',
            '2028-01-01',
            'Night shift',
            'Galih Dhea',
            'Initial Check at Internal KIIC',
            'KIIC Assembly 1st Floor',
            '',
            'LEGACY-UNMAPPED-99',
            50,
            2,
            4,
            'Repair > NG historical anomaly',
            '',
            'Dust',
            2,
            4,
        ]);
        const buf = Buffer.from(await wb.xlsx.writeBuffer());

        const prevRes = await request(app)
            .post('/api/imports/preview')
            .set('Authorization', 'Bearer ' + qcToken)
            .attach('file', buf, 'record_irq_test.xlsx');

        expect(prevRes.status).toBe(200);
        expect(prevRes.body.job.source_format).toBe('record_irq');
        expect(prevRes.body.job.total_rows).toBe(2);
        expect(prevRes.body.job.anomaly_rows).toBe(1);
        expect(prevRes.body.job.summary_totals.source.total_ok).toBe(150);
        expect(prevRes.body.job.summary_totals.source.total_ng).toBe(7);
        expect(prevRes.body.job.summary_totals.source.total_instant_repair).toBe(6);
        expect(prevRes.body.job.summary_totals.anomaly_breakdown.REPAIR_GT_NG).toBe(1);
        expect(prevRes.body.job.summary_totals.anomaly_breakdown.UNKNOWN_PART).toBe(1);
        expect(prevRes.body.job.summary_totals.anomaly_breakdown.MISSING_METHOD).toBe(1);
        expect(prevRes.body.job.summary_totals.anomaly_breakdown.DATE_OUT_OF_RANGE).toBe(1);

        const commitOp = randomUUID();
        const commitRes = await request(app)
            .post('/api/imports/commit')
            .set('Authorization', 'Bearer ' + qcToken)
            .send({ job_id: prevRes.body.job.id, operation_id: commitOp, include_anomalies: true });

        expect(commitRes.status).toBe(200);
        expect(commitRes.body.job.imported_batches).toBe(2);
        expect(commitRes.body.job.imported_lines).toBe(2);

        // Idempotent replay with same commit operation_id
        const replayRes = await request(app)
            .post('/api/imports/commit')
            .set('Authorization', 'Bearer ' + qcToken)
            .send({ job_id: prevRes.body.job.id, operation_id: commitOp, include_anomalies: true });
        expect(replayRes.status).toBe(200);
        expect(replayRes.body.idempotent_replay).toBe(true);

        // Re-uploading exact same file must detect 2 duplicates and import 0 new batches
        const prevDup = await request(app)
            .post('/api/imports/preview')
            .set('Authorization', 'Bearer ' + qcToken)
            .attach('file', buf, 'record_irq_test.xlsx');
        expect(prevDup.status).toBe(200);
        expect(prevDup.body.job.duplicate_rows).toBe(2);
        expect(prevDup.body.job.valid_rows).toBe(0);

        // Verify raw DB sums did NOT multiply OK/NG by 2 defect rows
        const sumDb = await db.query(
            "SELECT SUM(total_ok)::int AS ok, SUM(total_ng)::int AS ng, SUM(total_instant_repair)::int AS rep FROM inspection_lines l JOIN inspection_batches b ON b.id = l.batch_id WHERE b.source_type = 'excel_import'"
        );
        expect(sumDb.rows[0]).toEqual({ ok: 150, ng: 7, rep: 6 });

        // Safe rollback guard must block 007 down once excel_import batches exist
        await expect(runImportsMigration(db, 'down')).rejects.toThrow(/committed Excel import/i);
    });

    it('imports responses_wide multi-part format and reconciles inspector aliases to existing users', async () => {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('Form Responses 3');
        ws.addRow([
            'Timestamp',
            'Working Date',
            'Working Shift',
            'Inspector Name',
            'Inspection Type',
            'Working Area',
            'Method Checking',
            'Part Number',
            'Total OK',
            'Total NG',
            'Total OK Instant Repair',
            'Remarks',
            'Ada Tambahan ?',
            'Method Checking 2',
            'Part Number 2',
            'Total OK 2',
            'Total NG 2',
            'Total OK Instant Repair 2',
            'Remarks 2',
        ]);
        ws.addRow([
            '2026-10-05 09:00:00',
            '2026-10-05',
            'Day Shift',
            'Galih',
            'Re-Check at Customer',
            'PT. Senopati',
            '100% Check',
            '68100B011P',
            20,
            1,
            0,
            'Slot 1',
            'Ya',
            'Sampling Check',
            'UNLISTED-WIDE-2',
            30,
            0,
            0,
            'Slot 2',
        ]);
        const buf = Buffer.from(await wb.xlsx.writeBuffer());

        const prevWide = await request(app)
            .post('/api/imports/preview')
            .set('Authorization', 'Bearer ' + qcToken)
            .attach('file', buf, 'responses_wide.xlsx');

        expect(prevWide.status).toBe(200);
        expect(prevWide.body.job.source_format).toBe('responses_wide');
        expect(prevWide.body.job.summary_totals.source.part_lines).toBe(2);
        expect(prevWide.body.job.summary_totals.source.total_ok).toBe(50);

        const commitWide = await request(app)
            .post('/api/imports/commit')
            .set('Authorization', 'Bearer ' + qcToken)
            .send({ job_id: prevWide.body.job.id, operation_id: randomUUID(), include_anomalies: true });

        expect(commitWide.status).toBe(200);
        expect(commitWide.body.job.imported_batches).toBe(1);
        expect(commitWide.body.job.imported_lines).toBe(2);

        // Inspector reconciliation lists 'Galih' & 'Galih Dhea', lets Admin link 'Galih' -> existing user without overwriting raw snapshots
        const inspList = await request(app)
            .get('/api/imports/inspectors?q=Galih')
            .set('Authorization', 'Bearer ' + qcToken);
        expect(inspList.status).toBe(200);
        const galihAlias = inspList.body.items.find(
            (x: { historical_name: string }) => x.historical_name === 'Galih'
        );
        expect(galihAlias).toBeTruthy();

        const targetUserId = inspList.body.users[0].id;
        const mapRes = await request(app)
            .put(`/api/imports/inspectors/${galihAlias.id}`)
            .set('Authorization', 'Bearer ' + qcToken)
            .send({
                mapped_user_id: targetUserId,
                merged_into_label: 'Galih Dhea',
                notes: 'Nama panggilan di Excel lama',
            });
        expect(mapRes.status).toBe(200);
        expect(mapRes.body.item.mapped_user_id).toBe(targetUserId);
        expect(mapRes.body.item.merged_into_label).toBe('Galih Dhea');

        // Verify historical raw snapshot on batch stays 'Galih' untouched
        const batchSnapshot = await db.query(
            "SELECT inspector_name_snapshot FROM inspection_batches WHERE inspector_name_snapshot = 'Galih'"
        );
        expect(batchSnapshot.rowCount).toBeGreaterThanOrEqual(2);
    });
});
