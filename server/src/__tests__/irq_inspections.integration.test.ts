import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { randomUUID } from 'crypto';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { initDb, pool } from '../db';
import { accessPool } from '../access/repository';
import { runAccessMigration } from '../access/migration';
import { runAdministrationMigration } from '../access/administrationMigration';
import { runMastersMigration } from '../irq/mastersMigration';
import { runInspectionsMigration } from '../irq/inspectionsMigration';
import { JWT_SECRET, getTestDatabaseUrl } from '../config';
import inspectionsRouter from '../routes/inspections';
import irqRouter from '../routes/irq';
import masterRouter from '../routes/master';
import rolesRouter from '../routes/roles';
import meRouter from '../routes/me';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Stage 5 Inspections, Approval Queue, Soft Delete & RBAC integration', () => {
    const schema = 'stage5_' + randomUUID().replaceAll('-', '');
    let admin: Pool;
    let db: Pool;

    let saToken: string;
    let op1Token: string;
    let op2Token: string;
    let supAs1Token: string;
    let supIncToken: string;

    let op1Id: number;
    let supAs1Id: number;
    let as1AreaId: number;
    let incAreaId: number;
    let shiftDayId: number;
    let initInternalTypeId: number;
    let method100Id: number;
    let dustNgId: number;
    let scratchNgId: number;
    let as1PartId: number;
    let incPartId: number;

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/roles', rolesRouter);
    app.use('/api/master', masterRouter);
    app.use('/api/irq', irqRouter);
    app.use('/api/inspections', inspectionsRouter);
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
        await runMastersMigration(db, 'apply');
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

    it('runs migration 006 dry-run, apply, safe empty rollback, re-apply, and updates role permissions', async () => {
        const dryRun = await runInspectionsMigration(db, 'dry-run');
        expect(dryRun.ready).toBe(true);
        expect(dryRun.applied).toBe(false);

        const applied = await runInspectionsMigration(db, 'apply');
        expect(applied.applied).toBe(true);

        // Safe rollback succeeds when 0 batches & 0 edit requests exist
        const rolledBack = await runInspectionsMigration(db, 'down');
        expect(rolledBack.applied).toBe(false);

        // Re-apply cleanly
        const reapplied = await runInspectionsMigration(db, 'apply');
        expect(reapplied.applied).toBe(true);

        // Verify permission grants
        const supPerms = await db.query(
            `SELECT p.key FROM roles r
             JOIN role_permissions rp ON rp.role_id = r.id
             JOIN permissions p ON p.id = rp.permission_id
             WHERE lower(r.name) = 'supervisor'`
        );
        const supKeys = supPerms.rows.map((r: { key: string }) => r.key);
        expect(supKeys).toContain('inspection.approve');
        expect(supKeys).toContain('inspection.delete');

        const qcPerms = await db.query(
            `SELECT p.key FROM roles r
             JOIN role_permissions rp ON rp.role_id = r.id
             JOIN permissions p ON p.id = rp.permission_id
             WHERE lower(r.name) = 'admin qc'`
        );
        expect(qcPerms.rows.map((r: { key: string }) => r.key)).not.toContain('inspection.approve');

        const menusRes = await db.query(
            "SELECT key, is_available FROM menu_registry WHERE key IN ('inspection.form', 'inspection.history') ORDER BY key"
        );
        expect(menusRes.rows).toEqual([
            { key: 'inspection.form', is_available: true },
            { key: 'inspection.history', is_available: true },
        ]);
    });

    it('provisions area-scoped roles, existing users references, and sample parts', async () => {
        const areas = (await db.query('SELECT id, name FROM inspection_working_areas')).rows as {
            id: number;
            name: string;
        }[];
        as1AreaId = areas.find((a) => a.name === 'KIIC Assembly 1st Floor')!.id;
        incAreaId = areas.find((a) => a.name === 'KIIC Incoming Floor')!.id;

        shiftDayId = (await db.query("SELECT id FROM inspection_shifts WHERE code = 'DAY'")).rows[0]
            .id;
        initInternalTypeId = (
            await db.query("SELECT id FROM inspection_types WHERE code = 'INIT_INTERNAL'")
        ).rows[0].id;
        method100Id = (
            await db.query("SELECT id FROM inspection_methods WHERE code = '100_PCT'")
        ).rows[0].id;
        dustNgId = (await db.query("SELECT id FROM ng_types WHERE code = 'DUST'")).rows[0].id;
        scratchNgId = (await db.query("SELECT id FROM ng_types WHERE code = 'SCRATCH'")).rows[0].id;

        const p1 = await api('post', '/api/master/parts', {
            part_number: '00421-AS1-A',
            check_area_code: 'AS1',
            material_description: 'Headlamp Outer Lens RH',
            model: 'D55L',
            product_type: 'Headlamp',
            manufactured_by: 'KIIC',
            customer: 'ADM',
            unique_code: '00421-AS1-A_AS1',
            working_area_ids: [as1AreaId],
            barcode_aliases: ['00421AS1A'],
        });
        expect(p1.status).toBe(201);
        as1PartId = p1.body.item.id;

        const p2 = await api('post', '/api/master/parts', {
            part_number: '99810-INC-Z',
            check_area_code: 'INC',
            material_description: 'Incoming Bracket Sub-Assy',
            model: 'KS',
            product_type: 'Bracket',
            manufactured_by: 'Supplier',
            customer: 'HPM',
            unique_code: '99810-INC-Z_INC',
            working_area_ids: [incAreaId],
        });
        expect(p2.status).toBe(201);
        incPartId = p2.body.item.id;

        // Create scoped Operator AS1 role + Supervisor AS1 role + Supervisor INC role via /api/roles
        const opAs1Role = await api('post', '/api/roles', {
            name: 'Operator AS1 QA',
            description: 'Operator area AS1',
            workstation_bound: true,
            requires_employee_id: true,
            permissions: ['inspection.create', 'inspection.view_own', 'inspection.edit_own'],
            menus: ['inspection.form', 'inspection.history'],
            area_scopes: ['KIIC Assembly 1st Floor'],
        });
        expect(opAs1Role.status).toBe(201);

        const supAs1Role = await api('post', '/api/roles', {
            name: 'Supervisor AS1 QA',
            description: 'Supervisor area AS1',
            workstation_bound: false,
            requires_employee_id: false,
            permissions: [
                'inspection.view_all',
                'inspection.edit_all',
                'inspection.approve',
                'inspection.delete',
            ],
            menus: ['inspection.history'],
            area_scopes: ['KIIC Assembly 1st Floor'],
        });
        expect(supAs1Role.status).toBe(201);

        const supIncRole = await api('post', '/api/roles', {
            name: 'Supervisor INC QA',
            description: 'Supervisor area INC',
            workstation_bound: false,
            requires_employee_id: false,
            permissions: [
                'inspection.view_all',
                'inspection.edit_all',
                'inspection.approve',
                'inspection.delete',
            ],
            menus: ['inspection.history'],
            area_scopes: ['KIIC Incoming Floor'],
        });
        expect(supIncRole.status).toBe(201);

        // Insert users into existing users table referencing those roles
        const createUser = async (username: string, name: string, roleId: number, empId?: string) => {
            const res = await db.query(
                `INSERT INTO users (username, email, password_hash, name, role, role_id, employee_id, is_active)
                 VALUES ($1, $2, 'hash', $3, 'operator', $4, $5, true)
                 RETURNING id`,
                [username, `${username}@local.test`, name, roleId, empId || null]
            );
            return res.rows[0].id as number;
        };

        op1Id = await createUser('op.as1.1', 'Budi Santoso', opAs1Role.body.role.id, 'EMP001');
        const op2Id = await createUser('op.as1.2', 'Siti Aminah', opAs1Role.body.role.id, 'EMP002');
        supAs1Id = await createUser('sup.as1', 'Supervisor AS1', supAs1Role.body.role.id);
        const supIncId = await createUser('sup.inc', 'Supervisor INC', supIncRole.body.role.id);

        op1Token = jwt.sign({ id: op1Id }, JWT_SECRET);
        op2Token = jwt.sign({ id: op2Id }, JWT_SECRET);
        supAs1Token = jwt.sign({ id: supAs1Id }, JWT_SECRET);
        supIncToken = jwt.sign({ id: supIncId }, JWT_SECRET);
    });

    it('enforces strict NG validation, area scopes, inspector lock, and atomic idempotency', async () => {
        const opUuid = randomUUID();

        // 1. Mismatch NG detail sum -> 400 with fieldErrors
        const badNgRes = await api(
            'post',
            '/api/inspections',
            {
                operation_id: opUuid,
                working_date: '2026-12-02',
                working_area_id: as1AreaId,
                shift_id: shiftDayId,
                inspection_type_id: initInternalTypeId,
                lines: [
                    {
                        method_id: method100Id,
                        part_variant_id: as1PartId,
                        total_ok: 95,
                        total_ng: 5,
                        total_instant_repair: 2,
                        defects: [
                            { ng_type_id: dustNgId, ng_qty: 3, repair_ok_qty: 1 },
                            { ng_type_id: scratchNgId, ng_qty: 1, repair_ok_qty: 1 }, // sum NG=4 != 5
                        ],
                    },
                ],
            },
            op1Token
        );
        expect(badNgRes.status).toBe(400);
        expect(Array.isArray(badNgRes.body.fieldErrors)).toBe(true);
        expect(badNgRes.body.fieldErrors.some((e: { field: string }) => e.field === 'defects')).toBe(
            true
        );

        // 2. Cross-area working_area_id -> 403 Forbidden
        const wrongAreaRes = await api(
            'post',
            '/api/inspections',
            {
                operation_id: opUuid,
                working_date: '2026-12-02',
                working_area_id: incAreaId,
                shift_id: shiftDayId,
                inspection_type_id: initInternalTypeId,
                lines: [
                    {
                        method_id: method100Id,
                        part_variant_id: incPartId,
                        total_ok: 10,
                        total_ng: 0,
                        total_instant_repair: 0,
                        defects: [],
                    },
                ],
            },
            op1Token
        );
        expect(wrongAreaRes.status).toBe(403);

        // 3. Valid payload succeeds, ignores spoofed inspector_user_id, and supports idempotent replay
        const validPayload = {
            operation_id: opUuid,
            inspector_user_id: 1, // attempted spoof - must be ignored
            working_date: '2026-12-02',
            working_area_id: as1AreaId,
            shift_id: shiftDayId,
            inspection_type_id: initInternalTypeId,
            notes: 'Batch normal shift 1',
            lines: [
                {
                    method_id: method100Id,
                    part_variant_id: as1PartId,
                    total_ok: 95,
                    total_ng: 5,
                    total_instant_repair: 2,
                    remarks: 'Line 1 OK',
                    defects: [
                        { ng_type_id: dustNgId, ng_qty: 3, repair_ok_qty: 1, specified_ng_part: 'Sisi kiri' },
                        { ng_type_id: scratchNgId, ng_qty: 2, repair_ok_qty: 1 },
                    ],
                },
            ],
        };

        const created = await api('post', '/api/inspections', validPayload, op1Token);
        expect(created.status).toBe(201);
        expect(created.body.idempotent_replay).toBe(false);
        expect(created.body.batch.inspector_user_id).toBe(op1Id);
        expect(created.body.batch.receipt_code).toMatch(/^INSP-20261202-\d{4}$/);

        // Replay exact same operation_id + payload -> 200 replay with same receipt_code
        const replay = await api('post', '/api/inspections', validPayload, op1Token);
        expect(replay.status).toBe(200);
        expect(replay.body.idempotent_replay).toBe(true);
        expect(replay.body.batch.receipt_code).toBe(created.body.batch.receipt_code);

        // Reuse same operation_id with different payload -> 409 Conflict
        const conflict = await api(
            'post',
            '/api/inspections',
            { ...validPayload, notes: 'Changed notes' },
            op1Token
        );
        expect(conflict.status).toBe(409);

        // Operation status lookup works
        const statusRes = await api('get', `/api/inspections/operations/${opUuid}`, undefined, op1Token);
        expect(statusRes.status).toBe(200);
        expect(statusRes.body.exists).toBe(true);
        expect(statusRes.body.batch.id).toBe(created.body.batch.id);

        // Safe rollback guard must refuse 006 down once batches exist
        await expect(runInspectionsMigration(db, 'down')).rejects.toThrow(/inspection batches/i);
    });

    it('protects live data during operator edit requests and enforces supervisor approval/rejection RBAC', async () => {
        const batchRes = await api('get', '/api/inspections', undefined, op1Token);
        expect(batchRes.status).toBe(200);
        expect(batchRes.body.items.length).toBe(1);
        const batchId = batchRes.body.items[0].id as number;

        // op2 cannot see op1's batch
        const op2List = await api('get', '/api/inspections', undefined, op2Token);
        expect(op2List.status).toBe(200);
        expect(op2List.body.items.length).toBe(0);
        expect((await api('get', `/api/inspections/${batchId}`, undefined, op2Token)).status).toBe(403);

        // Operator cannot direct edit, approve, or delete
        expect(
            (await api('put', `/api/inspections/${batchId}`, {}, op1Token)).status
        ).toBe(403);
        expect(
            (await api('delete', `/api/inspections/${batchId}`, { reason: 'Coba hapus paksa' }, op1Token))
                .status
        ).toBe(403);

        const proposedPayload = {
            working_date: '2026-12-02',
            working_area_id: as1AreaId,
            shift_id: shiftDayId,
            inspection_type_id: initInternalTypeId,
            notes: 'Perbaikan jumlah NG',
            lines: [
                {
                    method_id: method100Id,
                    part_variant_id: as1PartId,
                    total_ok: 94,
                    total_ng: 6,
                    total_instant_repair: 2,
                    defects: [
                        { ng_type_id: dustNgId, ng_qty: 4, repair_ok_qty: 1 },
                        { ng_type_id: scratchNgId, ng_qty: 2, repair_ok_qty: 1 },
                    ],
                },
            ],
        };

        // Operator submits edit request
        const req1 = await api(
            'post',
            `/api/inspections/${batchId}/edit-requests`,
            {
                operation_id: randomUUID(),
                reason: 'Salah hitung qty Dust tadi malam',
                proposed_payload: proposedPayload,
            },
            op1Token
        );
        expect(req1.status).toBe(201);
        const req1Id = req1.body.edit_request.id as number;

        // Second concurrent pending request for same batch -> 409
        const dupReq = await api(
            'post',
            `/api/inspections/${batchId}/edit-requests`,
            {
                reason: 'Ajukan ulang ganda',
                proposed_payload: proposedPayload,
            },
            op1Token
        );
        expect(dupReq.status).toBe(409);

        // Live batch totals MUST still be unchanged (OK 95, NG 5) while pending
        const liveWhilePending = await api('get', `/api/inspections/${batchId}`, undefined, op1Token);
        expect(liveWhilePending.body.item.totals.total_ok).toBe(95);
        expect(liveWhilePending.body.item.totals.total_ng).toBe(5);
        expect(liveWhilePending.body.item.pending_edit_request.id).toBe(req1Id);

        // Operator calling approve -> 403
        expect(
            (await api('post', `/api/inspections/edit-requests/${req1Id}/approve`, {}, op1Token)).status
        ).toBe(403);

        // Cross-area Supervisor (supInc) trying to approve AS1 request -> 403
        expect(
            (await api('post', `/api/inspections/edit-requests/${req1Id}/approve`, {}, supIncToken))
                .status
        ).toBe(403);

        // Self-approval test: if Supervisor AS1 submits a request on a batch, supAs1 CANNOT approve own request (403)
        // Verify rejection flow first on req1
        const badReject = await api(
            'post',
            `/api/inspections/edit-requests/${req1Id}/reject`,
            { review_note: 'no' },
            supAs1Token
        );
        expect(badReject.status).toBe(400);

        const goodReject = await api(
            'post',
            `/api/inspections/edit-requests/${req1Id}/reject`,
            { review_note: 'Cek ulang aktual box di line sebelum koreksi' },
            supAs1Token
        );
        expect(goodReject.status).toBe(200);

        // Live batch remains OK 95 / NG 5 after rejection
        const liveAfterReject = await api('get', `/api/inspections/${batchId}`, undefined, op1Token);
        expect(liveAfterReject.body.item.totals.total_ok).toBe(95);
        expect(liveAfterReject.body.item.totals.total_ng).toBe(5);

        // Re-submit edit request and approve by supAs1
        const req2 = await api(
            'post',
            `/api/inspections/${batchId}/edit-requests`,
            {
                operation_id: randomUUID(),
                reason: 'Sudah dicek ulang, Dust aktual memang 4 pcs',
                proposed_payload: proposedPayload,
            },
            op1Token
        );
        expect(req2.status).toBe(201);
        const req2Id = req2.body.edit_request.id as number;

        const approved = await api(
            'post',
            `/api/inspections/edit-requests/${req2Id}/approve`,
            { review_note: 'Terverifikasi dengan check sheet fisik' },
            supAs1Token
        );
        expect(approved.status).toBe(200);
        expect(approved.body.batch.totals.total_ok).toBe(94);
        expect(approved.body.batch.totals.total_ng).toBe(6);

        // Verify audit_logs recorded approval with before/after snapshots
        const auditRes = await db.query(
            "SELECT before_value, after_value, actor_user_id FROM audit_logs WHERE action = 'inspection.edit_request.approve' AND entity_id = $1",
            [String(batchId)]
        );
        expect(auditRes.rowCount).toBe(1);
        expect(auditRes.rows[0].actor_user_id).toBe(supAs1Id);
        expect(auditRes.rows[0].before_value.batch.totals.total_ng).toBe(5);
        expect(auditRes.rows[0].after_value.batch.totals.total_ng).toBe(6);

        // Self-approval block check for non-Super Admin Supervisor
        const supBatch = await api(
            'post',
            '/api/inspections',
            {
                operation_id: randomUUID(),
                working_date: '2026-12-02',
                working_area_id: as1AreaId,
                shift_id: shiftDayId,
                inspection_type_id: initInternalTypeId,
                lines: [
                    {
                        method_id: method100Id,
                        part_variant_id: as1PartId,
                        total_ok: 10,
                        total_ng: 0,
                        total_instant_repair: 0,
                        defects: [],
                    },
                ],
            },
            op1Token
        );
        expect(supBatch.status).toBe(201);
        const supCreated = await db.query(
            `INSERT INTO inspection_edit_requests (batch_id, requested_by, reason, before_snapshot, proposed_payload, status)
             VALUES ($1, $2, 'Pengajuan internal supervisor', '{}'::jsonb, $3::jsonb, 'pending')
             RETURNING id`,
            [supBatch.body.batch.id, supAs1Id, JSON.stringify(proposedPayload)]
        );
        const selfApproveRes = await api(
            'post',
            `/api/inspections/edit-requests/${supCreated.rows[0].id}/approve`,
            {},
            supAs1Token
        );
        expect(selfApproveRes.status).toBe(403);

        // Super Admin CAN approve that request
        const saApproveSelf = await api(
            'post',
            `/api/inspections/edit-requests/${supCreated.rows[0].id}/approve`,
            {},
            saToken
        );
        expect(saApproveSelf.status).toBe(200);
    });

    it('enforces 24h edit window for operators, supervisor soft delete, and super admin restore', async () => {
        // Create old batch (>24h ago) for op1
        const oldBatchRes = await api(
            'post',
            '/api/inspections',
            {
                operation_id: randomUUID(),
                working_date: '2026-12-01',
                working_area_id: as1AreaId,
                shift_id: shiftDayId,
                inspection_type_id: initInternalTypeId,
                lines: [
                    {
                        method_id: method100Id,
                        part_variant_id: as1PartId,
                        total_ok: 50,
                        total_ng: 0,
                        total_instant_repair: 0,
                        defects: [],
                    },
                ],
            },
            op1Token
        );
        expect(oldBatchRes.status).toBe(201);
        const batchId = oldBatchRes.body.batch.id as number;

        // Simulate batch older than 24 hours
        await db.query(
            "UPDATE inspection_batches SET created_at = now() - interval '25 hours' WHERE id = $1",
            [batchId]
        );

        const expiredEditReq = await api(
            'post',
            `/api/inspections/${batchId}/edit-requests`,
            {
                reason: 'Terlambat lebih dari 24 jam',
                proposed_payload: {
                    working_date: '2026-12-01',
                    working_area_id: as1AreaId,
                    shift_id: shiftDayId,
                    inspection_type_id: initInternalTypeId,
                    lines: [
                        {
                            method_id: method100Id,
                            part_variant_id: as1PartId,
                            total_ok: 49,
                            total_ng: 0,
                            total_instant_repair: 0,
                            defects: [],
                        },
                    ],
                },
            },
            op1Token
        );
        expect(expiredEditReq.status).toBe(403);

        // Supervisor can still direct-edit it
        const directEdit = await api(
            'put',
            `/api/inspections/${batchId}`,
            {
                working_date: '2026-12-01',
                working_area_id: as1AreaId,
                shift_id: shiftDayId,
                inspection_type_id: initInternalTypeId,
                reason: 'Koreksi supervisor setelah 24 jam',
                lines: [
                    {
                        method_id: method100Id,
                        part_variant_id: as1PartId,
                        total_ok: 48,
                        total_ng: 0,
                        total_instant_repair: 0,
                        defects: [],
                    },
                ],
            },
            supAs1Token
        );
        expect(directEdit.status).toBe(200);
        expect(directEdit.body.batch.totals.total_ok).toBe(48);

        // Cross-area supervisor cannot delete AS1 batch
        expect(
            (
                await api(
                    'delete',
                    `/api/inspections/${batchId}`,
                    { reason: 'Hapus lintas area' },
                    supIncToken
                )
            ).status
        ).toBe(403);

        // Supervisor deletes with mandatory reason
        expect(
            (await api('delete', `/api/inspections/${batchId}`, { reason: 'no' }, supAs1Token)).status
        ).toBe(400);

        const delRes = await api(
            'delete',
            `/api/inspections/${batchId}`,
            { reason: 'Batch duplikat uji coba' },
            supAs1Token
        );
        expect(delRes.status).toBe(200);

        // Deleted batch hidden from Supervisor & Operator even with include_deleted=true
        const supList = await api(
            'get',
            '/api/inspections?include_deleted=true&status=all',
            undefined,
            supAs1Token
        );
        expect(supList.body.items.some((r: { id: number }) => r.id === batchId)).toBe(false);
        expect((await api('get', `/api/inspections/${batchId}`, undefined, supAs1Token)).status).toBe(
            404
        );

        // Supervisor cannot restore -> 403
        expect((await api('post', `/api/inspections/${batchId}/restore`, {}, supAs1Token)).status).toBe(
            403
        );

        // Super Admin CAN see deleted batch and restore it
        const saDeleted = await api('get', '/api/inspections?status=deleted', undefined, saToken);
        expect(saDeleted.status).toBe(200);
        expect(saDeleted.body.items.some((r: { id: number }) => r.id === batchId)).toBe(true);

        const restored = await api(
            'post',
            `/api/inspections/${batchId}/restore`,
            { reason: 'Data ternyata valid' },
            saToken
        );
        expect(restored.status).toBe(200);
        expect(restored.body.batch.status).toBe('active');
        expect((await api('get', `/api/inspections/${batchId}`, undefined, supAs1Token)).status).toBe(
            200
        );
    });
});
