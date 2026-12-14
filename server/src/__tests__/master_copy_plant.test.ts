import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import { randomUUID } from 'crypto';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { initDb, pool } from '../db';
import { accessPool } from '../access/repository';
import { runAccessMigration } from '../access/migration';
import { runAdministrationMigration } from '../access/administrationMigration';
import { runMastersMigration } from '../irq/mastersMigration';
import { runOperatorSimplificationMigration } from '../irq/operatorSimplificationMigration';
import {
    copyMasterItemsToPlant,
    getOperatorLockedPlant,
    resolveBarcodeForActor,
    resolveWorkingAreaBarcodeForActor,
    searchPartsForActor,
} from '../irq/masters';
import { validateAndResolveInspectionPayload } from '../irq/validation';
import type { AccessUser } from '../access/repository';
import { JWT_SECRET, getTestDatabaseUrl } from '../config';
import masterRouter from '../routes/master';

describe('copyMasterItemsToPlant unit logic', () => {
    it('promotes opposite-plant ng_types to ALL and skips ones already active in ALL or target', async () => {
        const queries: Array<{ sql: string; params?: unknown[] }> = [];
        const mockDb = {
            query: async (sql: string, params?: unknown[]) => {
                queries.push({ sql, params });
                if (sql.includes('to_regclass')) {
                    return { rowCount: 1, rows: [{ qg: 'inspection_qgates', sp: 'subparts', pnt: 'part_ng_types' }] };
                }
                if (sql.includes('FROM ng_types WHERE id = ANY')) {
                    return {
                        rowCount: 3,
                        rows: [
                            { id: 1, code: 'NG_K', name: 'Crack KIIC', ng_group: 'Appearance', plant: 'KIIC' },
                            { id: 2, code: 'NG_ALL', name: 'Dent', ng_group: 'Appearance', plant: 'ALL' },
                            { id: 3, code: 'NG_G', name: 'Scratch GIIC', ng_group: 'Appearance', plant: 'GIIC' },
                        ],
                    };
                }
                return { rowCount: 1, rows: [] };
            },
        } as unknown as PoolClient;

        const res = await copyMasterItemsToPlant(mockDb, 1, {
            entity: 'ng_types',
            ids: [1, 2, 3],
            target_plant: 'GIIC',
        });

        expect(res.copied_count).toBe(1);
        expect(res.promoted_count).toBe(1);
        expect(res.copied_ids).toEqual([1]);
        expect(res.skipped_count).toBe(2);
        expect(res.skipped.map((s) => s.id)).toEqual([2, 3]);
        expect(queries.some((q) => q.sql.includes("UPDATE ng_types SET plant = 'ALL'"))).toBe(true);
    });

    it('copies unambiguous Location working area mapping and skips duplicate Location codes in target plant', async () => {
        const mockDb = {
            query: async (sql: string, params?: unknown[]) => {
                if (sql.includes('to_regclass')) {
                    return { rowCount: 1, rows: [{ qg: 'inspection_qgates', sp: 'subparts', pnt: 'part_ng_types' }] };
                }
                if (sql.includes('FROM inspection_qgates q')) {
                    return {
                        rowCount: 2,
                        rows: [
                            {
                                id: 10,
                                code: 'QG_AS1',
                                name: 'Location AS1',
                                plant: 'KIIC',
                                working_area_id: 5,
                                is_active: true,
                                sort_order: 1,
                                working_area_check_areas: ['AS1'],
                            },
                            {
                                id: 11,
                                code: 'QG_DUP',
                                name: 'Location Dup',
                                plant: 'KIIC',
                                working_area_id: null,
                                is_active: true,
                                sort_order: 2,
                                working_area_check_areas: null,
                            },
                        ],
                    };
                }
                if (sql.includes("FROM inspection_working_areas") && sql.includes("site_plant = $1")) {
                    return {
                        rowCount: 1,
                        rows: [{ id: 55, code: 'GIIC_AS1', name: 'GIIC AS1 Line', source_check_areas: ['AS1'] }],
                    };
                }
                if (sql.includes('SELECT id FROM inspection_qgates WHERE plant = $1')) {
                    const code = String(params?.[1] || '');
                    return code === 'QG_DUP' ? { rowCount: 1, rows: [{ id: 99 }] } : { rowCount: 0, rows: [] };
                }
                if (sql.includes('INSERT INTO inspection_qgates')) {
                    expect(params?.[2]).toBe('GIIC');
                    expect(params?.[3]).toBe(55);
                    return { rowCount: 1, rows: [{ id: 101 }] };
                }
                return { rowCount: 1, rows: [] };
            },
        } as unknown as PoolClient;

        const res = await copyMasterItemsToPlant(mockDb, 1, {
            entity: 'qgates',
            ids: [10, 11],
            target_plant: 'GIIC',
        });

        expect(res.copied_count).toBe(1);
        expect(res.copied_ids).toEqual([101]);
        expect(res.skipped_count).toBe(1);
        expect(res.skipped[0].id).toBe(11);
    });

    it('copies parts to target plant with collision-free unique_code, subparts, barcode aliases, NG promotion, and duplicate skip', async () => {
        const sqlLog: string[] = [];
        let uniqueCheckCount = 0;
        const mockDb = {
            query: async (sql: string, params?: unknown[]) => {
                sqlLog.push(sql);
                if (sql.includes('to_regclass')) {
                    return { rowCount: 1, rows: [{ qg: 'inspection_qgates', sp: 'subparts', pnt: 'part_ng_types' }] };
                }
                if (sql.includes('FROM part_variants') && sql.includes('WHERE id = ANY')) {
                    return {
                        rowCount: 2,
                        rows: [
                            {
                                id: 21,
                                plant: 'KIIC',
                                part_number: '68100B021P',
                                check_area_code: 'AS1',
                                material_description: 'FLOOR PANEL',
                                model: 'Y4A',
                                product_type: 'FG',
                                manufactured_by: 'MMKI',
                                customer: 'MMKI',
                                delivery_by: 'KIIC',
                                supplier_name: 'SUP',
                                supplier_nick_name: 'SP',
                                is_active: true,
                                sort_order: 1,
                            },
                            {
                                id: 22,
                                plant: 'GIIC',
                                part_number: 'ALREADY-G',
                                check_area_code: 'DCT',
                                material_description: 'DESC',
                                model: 'M',
                                product_type: '',
                                manufactured_by: '',
                                customer: '',
                                delivery_by: '',
                                supplier_name: '',
                                supplier_nick_name: '',
                                is_active: true,
                                sort_order: 2,
                            },
                        ],
                    };
                }
                if (sql.includes('FROM inspection_working_areas') && sql.includes("site_plant = $1")) {
                    return { rowCount: 1, rows: [{ id: 88, code: 'GIIC_AS1', name: 'GIIC AS1', source_check_areas: ['AS1'] }] };
                }
                if (sql.includes('SELECT id FROM part_variants WHERE plant = $1')) {
                    return { rowCount: 0, rows: [] };
                }
                if (sql.includes('SELECT 1 FROM part_variants WHERE lower(unique_code)')) {
                    uniqueCheckCount += 1;
                    return uniqueCheckCount === 1 ? { rowCount: 1, rows: [{ exists: 1 }] } : { rowCount: 0, rows: [] };
                }
                if (sql.includes('INSERT INTO part_variants(')) {
                    expect(params?.[2]).toBe('GIIC');
                    expect(String(params?.[11])).toContain('|| GIIC #21');
                    return { rowCount: 1, rows: [{ id: 301 }] };
                }
                if (sql.includes('SELECT id FROM inspection_working_areas WHERE $1 = ANY')) {
                    return { rowCount: 1, rows: [{ id: 88 }] };
                }
                if (sql.includes('FROM part_variant_areas pva')) {
                    return { rowCount: 0, rows: [] };
                }
                if (sql.includes('FROM part_barcode_aliases')) {
                    return { rowCount: 1, rows: [{ barcode_value: 'BC-68100' }] };
                }
                if (sql.includes('FROM part_variant_subparts pvs')) {
                    return { rowCount: 1, rows: [{ id: 7, code: 'SP_BOLT', name: 'Bolt M6', is_active: true, sort_order: 1, link_sort: 0 }] };
                }
                if (sql.includes('SELECT id FROM subparts WHERE plant = $1')) {
                    return { rowCount: 0, rows: [] };
                }
                if (sql.includes('INSERT INTO subparts(')) {
                    expect(params?.[2]).toBe('GIIC');
                    return { rowCount: 1, rows: [{ id: 77 }] };
                }
                if (sql.includes('FROM part_ng_types pnt')) {
                    return { rowCount: 1, rows: [{ id: 9, plant: 'KIIC', link_sort: 0 }] };
                }
                return { rowCount: 1, rows: [] };
            },
        } as unknown as PoolClient;

        const res = await copyMasterItemsToPlant(mockDb, 1, {
            entity: 'parts',
            ids: [21, 22],
            target_plant: 'GIIC',
        });

        expect(res.copied_count).toBe(1);
        expect(res.copied_ids).toEqual([301]);
        expect(res.skipped_count).toBe(1);
        expect(res.skipped[0].id).toBe(22);
        expect(sqlLog.some((s) => s.includes('INSERT INTO part_barcode_aliases'))).toBe(true);
        expect(sqlLog.some((s) => s.includes('INSERT INTO subparts('))).toBe(true);
        expect(sqlLog.some((s) => s.includes("UPDATE ng_types SET plant = 'ALL'"))).toBe(true);
    });
});

describe('Strict plant isolation in searchPartsForActor and resolveBarcodeForActor', () => {
    const supervisorActor: AccessUser = {
        id: 2,
        username: 'qa.sup',
        name: 'QA Sup',
        role: 'Supervisor',
        role_id: 3,
        role_name: 'Supervisor',
        permissions: ['inspection.create', 'inspection.edit_all'],
        plant: 'KIIC',
        is_active: true,
        mfa_enabled: false,
        must_change_password: false,
    };

    const kiicOperatorActor: AccessUser = {
        id: 5,
        username: 'qa.op.kiic',
        name: 'QA Op KIIC',
        role: 'operator',
        role_id: 2,
        role_name: 'Operator',
        permissions: ['inspection.create'],
        plant: 'KIIC',
        is_active: true,
        mfa_enabled: false,
        must_change_password: false,
    };

    const customerOperatorActor: AccessUser = {
        id: 6,
        username: 'qa.op.cust',
        name: 'QA Op Customer',
        role: 'operator',
        role_id: 2,
        role_name: 'Operator',
        permissions: ['inspection.create'],
        plant: 'CUSTOMER',
        is_active: true,
        mfa_enabled: false,
        must_change_password: false,
    };

    it('infers plant GIIC from qgate_id for non-operator roles even when plant query param is omitted', async () => {
        const capturedParams: unknown[][] = [];
        const mockDb = {
            query: async (sql: string, params?: unknown[]) => {
                if (params) capturedParams.push(params);
                if (sql.includes('FROM inspection_working_areas') && !sql.includes('site_plant FROM')) {
                    return {
                        rowCount: 1,
                        rows: [{ id: 12, code: 'GIIC_AS1', name: 'GIIC AS1', source_check_areas: ['AS1'], part_scope_mode: 'mapped' }],
                    };
                }
                if (sql.includes('SELECT site_plant FROM inspection_working_areas WHERE id = $1')) {
                    return { rowCount: 1, rows: [{ site_plant: 'GIIC' }] };
                }
                if (sql.includes('to_regclass') && sql.includes('inspection_qgates')) {
                    return { rowCount: 1, rows: [{ qg: 'inspection_qgates', sp: 'subparts', pnt: 'part_ng_types' }] };
                }
                if (sql.includes('SELECT plant FROM inspection_qgates WHERE id = $1')) {
                    return { rowCount: 1, rows: [{ plant: 'GIIC' }] };
                }
                if (sql.includes("to_regclass(current_schema() || '.inspection_lines')")) {
                    return { rowCount: 1, rows: [{ tbl: 'inspection_lines' }] };
                }
                if (sql.includes('FROM part_variants p')) {
                    return { rowCount: 0, rows: [] };
                }
                return { rowCount: 1, rows: [] };
            },
        } as unknown as PoolClient;

        expect(getOperatorLockedPlant(supervisorActor)).toBeNull();
        await searchPartsForActor(supervisorActor, { qgate_id: '6', working_area_id: '12', q: '21579' }, mockDb);
        expect(capturedParams.some((p) => p.includes('GIIC'))).toBe(true);

        capturedParams.length = 0;
        await resolveBarcodeForActor(supervisorActor, { qgate_id: '6', working_area_id: '12', barcode: '21579W010P' }, mockDb);
        expect(capturedParams.some((p) => p.includes('GIIC'))).toBe(true);
    });

    it('locks KIIC Operator strictly to KIIC (blocks GIIC Location scan with 403 and preserves CUSTOMER exception)', async () => {
        expect(getOperatorLockedPlant(kiicOperatorActor)).toBe('KIIC');
        expect(getOperatorLockedPlant(customerOperatorActor)).toBe('CUSTOMER');

        const mockDb = {
            query: async (sql: string) => {
                if (sql.includes('to_regclass') && sql.includes('inspection_qgates')) {
                    return { rowCount: 1, rows: [{ qg: 'inspection_qgates', sp: 'subparts', pnt: 'part_ng_types' }] };
                }
                if (sql.includes('FROM pg_attribute')) {
                    return { rowCount: 1, rows: [{ cnt: 3 }] };
                }
                if (sql.includes('FROM role_area_scopes')) {
                    return { rowCount: 0, rows: [] };
                }
                if (sql.includes('FROM inspection_working_areas WHERE is_active')) {
                    return {
                        rowCount: 1,
                        rows: [{ id: 2, code: 'KIIC_AS1', name: 'KIIC AS1', site_plant: 'KIIC', source_check_areas: ['AS1'], part_scope_mode: 'mapped' }],
                    };
                }
                if (sql.includes('FROM inspection_qgates')) {
                    return {
                        rowCount: 1,
                        rows: [{ id: 6, code: 'QGATE_GIIC_1', name: 'QGate GIIC 1', plant: 'GIIC', working_area_id: 12 }],
                    };
                }
                return { rowCount: 0, rows: [] };
            },
        } as unknown as PoolClient;

        await expect(
            resolveWorkingAreaBarcodeForActor(kiicOperatorActor, { barcode: 'QGATE_GIIC_1', plant: 'GIIC' }, mockDb)
        ).rejects.toMatchObject({ status: 403 });
    });

    it('rejects KIIC Operator submission with 403 when GPS detects GIIC, while exempting CUSTOMER Operator', async () => {
        const mockDb = {
            query: async (sql: string) => {
                if (sql.includes('to_regclass') && sql.includes('inspection_qgates')) {
                    return { rowCount: 1, rows: [{ qg: 'inspection_qgates', sp: 'subparts', pnt: 'part_ng_types' }] };
                }
                if (sql.includes('FROM inspection_working_areas WHERE id = $1')) {
                    return { rowCount: 0, rows: [] };
                }
                return { rowCount: 0, rows: [] };
            },
        } as unknown as PoolClient;

        const basePayload = {
            auto_schedule: true,
            working_area_id: 999,
            gps_detected_plant: 'GIIC',
            gps_accuracy_m: 35,
            lines: [],
        };

        await expect(
            validateAndResolveInspectionPayload(kiicOperatorActor, basePayload, mockDb, {
                enforceAreaScope: false,
            })
        ).rejects.toMatchObject({ status: 403 });

        // CUSTOMER operator must not be blocked by KIIC/GIIC GPS lock (proceeds past GPS guard)
        await expect(
            validateAndResolveInspectionPayload(customerOperatorActor, basePayload, mockDb, {
                enforceAreaScope: false,
            })
        ).rejects.toMatchObject({ status: 400 });
    });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Cross-plant copy POST /api/master/copy-to-plant integration', () => {
    const schema = 'copy_plant_' + randomUUID().replaceAll('-', '');
    let admin: Pool;
    let db: Pool;
    let saToken: string;

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/master', masterRouter);

    beforeAll(async () => {
        getTestDatabaseUrl();
        admin = new Pool({ connectionString: url });
        await admin.query('CREATE SCHEMA ' + schema);
        db = new Pool({ connectionString: url, options: '-c search_path=' + schema });

        await initDb(db);
        await runAccessMigration(db, 'apply');
        await runAdministrationMigration(db, 'apply');
        await runMastersMigration(db, 'apply');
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
            await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
            await admin.end();
        }
    });

    it('copies parts and Locations from KIIC to GIIC cleanly without unique constraint collisions', async () => {
        const spRes = await request(app)
            .post('/api/master/subparts')
            .set('Authorization', 'Bearer ' + saToken)
            .send({ code: 'SP_FLANGE', name: 'Flange', plant: 'KIIC' });
        expect(spRes.status).toBe(201);

        const ngRes = await request(app)
            .post('/api/master/ng-types')
            .set('Authorization', 'Bearer ' + saToken)
            .send({ code: 'NG_ONLY_KIIC', name: 'Burr KIIC', ng_group: 'Appearance', plant: 'KIIC' });
        expect(ngRes.status).toBe(201);

        const partRes = await request(app)
            .post('/api/master/parts')
            .set('Authorization', 'Bearer ' + saToken)
            .send({
                part_number: 'CP-1001-ABC',
                check_area_code: 'AS1',
                plant: 'KIIC',
                material_description: 'Bracket Assy',
                model: 'Y4A',
                barcode_aliases: ['BC-CP-1001'],
                subpart_ids: [spRes.body.item.id],
                ng_type_ids: [ngRes.body.item.id],
            });
        expect(partRes.status).toBe(201);

        const copyPartRes = await request(app)
            .post('/api/master/copy-to-plant')
            .set('Authorization', 'Bearer ' + saToken)
            .send({ entity: 'parts', ids: [partRes.body.item.id], target_plant: 'GIIC' });
        expect(copyPartRes.status).toBe(200);
        expect(copyPartRes.body.copied_count).toBe(1);
        expect(copyPartRes.body.skipped_count).toBe(0);

        // Copying same part again must skip cleanly instead of failing 500
        const copyAgainRes = await request(app)
            .post('/api/master/copy-to-plant')
            .set('Authorization', 'Bearer ' + saToken)
            .send({ entity: 'parts', ids: [partRes.body.item.id], target_plant: 'GIIC' });
        expect(copyAgainRes.status).toBe(200);
        expect(copyAgainRes.body.copied_count).toBe(0);
        expect(copyAgainRes.body.skipped_count).toBe(1);
    });
});
