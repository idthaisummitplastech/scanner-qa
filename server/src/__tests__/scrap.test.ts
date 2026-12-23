import { describe, it, expect, vi, beforeEach } from 'vitest';
import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import type { AccessUser } from '../access/repository';

let currentMockUser: AccessUser | null = null;

const mockPoolQuery = vi.fn();
const mockClientQuery = vi.fn();
const mockClientRelease = vi.fn();
const mockPoolConnect = vi.fn();
const mockAudit = vi.fn();

vi.mock('../db', () => ({
    pool: {
        query: (...args: unknown[]) => mockPoolQuery(...args),
        connect: (...args: unknown[]) => mockPoolConnect(...args),
    },
}));

vi.mock('../middleware/auth', () => ({
    requireAuth: (req: Request, res: Response, next: NextFunction) => {
        if (!currentMockUser) {
            return res.status(401).json({ success: false, message: 'Unauthorized' });
        }
        req.user = currentMockUser;
        return next();
    },
}));

vi.mock('../irq/phase3Bootstrap', () => ({
    ensurePhase3Bootstrap: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../access/administration', async () => {
    const actual = await vi.importActual<typeof import('../access/administration')>(
        '../access/administration'
    );
    return {
        ...actual,
        audit: (...args: unknown[]) => mockAudit(...args),
    };
});

import scrapRouter, {
    canAdjustScrapDate,
    canCreateScrap,
    canDeleteScrap,
    canDeleteScrapRow,
    canEditScrap,
    canEditScrapRow,
    canExportScrap,
    canViewOwnScrapHistory,
    canViewScrap,
    getJakartaTodayIso,
    isWithinScrapEditWindow,
    parseScrapCreatePayload,
} from '../routes/scrap';

function makeUser(overrides: Partial<AccessUser> = {}): AccessUser {
    return {
        id: 10,
        username: 'leader_qc',
        name: 'Budi Leader',
        email: 'budi@example.com',
        employee_id: 'EMP-10',
        role: 'admin',
        role_id: 4,
        role_name: 'Leader',
        role_is_system: true,
        workstation_bound: false,
        requires_employee_id: false,
        is_active: true,
        must_change_password: false,
        plant: 'KIIC',
        customer_working_area_id: null,
        customer_working_area_name: null,
        permissions: ['scrap.create', 'scrap.view', 'scrap.edit', 'scrap.delete', 'scrap.export'],
        menus: [],
        area_scopes: [],
        landing_route: '/scrap',
        ...overrides,
    };
}

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use('/api/scrap', scrapRouter);
    return app;
}

describe('Scrap module permissions & validation helpers', () => {
    it('allows Operator to create, view own history, and edit own report within 24h while blocking delete/export/date adjust', () => {
        const operator = makeUser({
            id: 2,
            role: 'operator',
            role_name: 'Operator',
            workstation_bound: true,
            permissions: ['scrap.create', 'scrap.view', 'scrap.edit', 'scrap.delete', 'scrap.export'],
        });
        const now = new Date('2026-12-23T10:00:00Z');

        expect(canCreateScrap(operator)).toBe(true);
        expect(canViewOwnScrapHistory(operator)).toBe(true);
        expect(canViewScrap(operator)).toBe(false); // cannot view all
        expect(canAdjustScrapDate(operator)).toBe(false);
        expect(canDeleteScrap(operator)).toBe(false);
        expect(canExportScrap(operator)).toBe(false);

        // Own row created 2 hours ago -> editable
        expect(isWithinScrapEditWindow('2026-12-23T08:00:00Z', now)).toBe(true);
        expect(canEditScrapRow(operator, { created_by: 2, created_at: '2026-12-23T08:00:00Z' }, now)).toBe(true);
        // Own row created 25 hours ago -> locked
        expect(isWithinScrapEditWindow('2026-12-22T09:00:00Z', now)).toBe(false);
        expect(canEditScrapRow(operator, { created_by: 2, created_at: '2026-12-22T09:00:00Z' }, now)).toBe(false);
        // Someone else's row created 1 hour ago -> blocked
        expect(canEditScrapRow(operator, { created_by: 99, created_at: '2026-12-23T09:00:00Z' }, now)).toBe(false);
    });

    it('enforces granular CRUD + Export permissions for non-operator custom roles', () => {
        const readOnly = makeUser({ id: 14, role_name: 'Auditor', permissions: ['scrap.view'] });
        const readExport = makeUser({
            id: 15,
            role_name: 'GM',
            permissions: ['scrap.view', 'scrap.export'],
        });
        const editOnly = makeUser({
            id: 16,
            role_name: 'QC Editor',
            permissions: ['scrap.view', 'scrap.edit'],
        });
        const legacyManageLeader = makeUser({
            id: 10,
            role_name: 'Leader',
            permissions: ['scrap.manage'],
        });

        expect(canViewScrap(readOnly)).toBe(true);
        expect(canEditScrap(readOnly)).toBe(false);
        expect(canDeleteScrap(readOnly)).toBe(false);
        expect(canExportScrap(readOnly)).toBe(false);

        expect(canViewScrap(readExport)).toBe(true);
        expect(canExportScrap(readExport)).toBe(true);
        expect(canEditScrap(readExport)).toBe(false);

        expect(canEditScrap(editOnly)).toBe(true);
        expect(canDeleteScrap(editOnly)).toBe(false);
        // Non-operator with scrap.edit can edit even after 24h
        expect(
            canEditScrapRow(
                editOnly,
                { created_by: 2, created_at: '2025-01-01T00:00:00Z' },
                new Date('2026-12-23T10:00:00Z')
            )
        ).toBe(true);

        expect(canDeleteScrapRow(legacyManageLeader, 10)).toBe(true);
        expect(canDeleteScrapRow(legacyManageLeader, 99)).toBe(false);
    });

    it('validates create payload and locks report_date to today when allowAdjustDate is false', () => {
        const fixedNow = new Date('2026-12-23T02:00:00Z');
        const parsedNonOp = parseScrapCreatePayload(
            { part_number: '83110-BZ010', qty: '15', report_date: '2026-12-20', notes: 'Crack saat handling' },
            { now: fixedNow, allowAdjustDate: true }
        );
        expect(parsedNonOp).toEqual({
            part_variant_id: null,
            part_number: '83110-BZ010',
            qty: 15,
            report_date: '2026-12-20',
            plant: null,
            notes: 'Crack saat handling',
        });

        const parsedOp = parseScrapCreatePayload(
            { part_number: '83110-BZ010', qty: '5', report_date: '2025-01-01' },
            { now: fixedNow, allowAdjustDate: false }
        );
        expect(parsedOp.report_date).toBe('2026-12-23');

        expect(() => parseScrapCreatePayload({ part_number: '83110-BZ010', qty: 0 })).toThrow();
        expect(() => parseScrapCreatePayload({ qty: 5 })).toThrow();
        expect(() =>
            parseScrapCreatePayload({ part_number: '83110-BZ010', qty: 5, report_date: '23-12-2026' })
        ).toThrow();
    });
});

describe('Scrap API routes', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        currentMockUser = makeUser();
        mockPoolConnect.mockResolvedValue({
            query: mockClientQuery,
            release: mockClientRelease,
        });
    });

    it('scopes GET /api/scrap to own rows for Operator and blocks export/delete', async () => {
        currentMockUser = makeUser({
            id: 2,
            name: 'Andi Operator',
            username: 'andi_op',
            role: 'operator',
            role_name: 'Operator',
            workstation_bound: true,
            permissions: ['scrap.create'],
        });
        const app = buildApp();

        expect((await request(app).get('/api/scrap/export')).status).toBe(403);
        expect((await request(app).delete('/api/scrap/501')).status).toBe(403);

        const recentIso = new Date(Date.now() - 3600_000).toISOString();
        const oldIso = new Date(Date.now() - 26 * 3600_000).toISOString();
        mockPoolQuery
            .mockResolvedValueOnce({
                rows: [{ total_reports: 2, total_qty: 14, today_reports: 1, today_qty: 4 }],
            })
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 502,
                        plant: 'KIIC',
                        report_date: getJakartaTodayIso(),
                        part_variant_id: 77,
                        part_number: '83110-BZ010',
                        part_name: 'LAMP ASSY HEAD LH',
                        model: 'D26A',
                        product_type: 'HEADLAMP',
                        customer: 'ADM',
                        manufactured_by: 'KIIC',
                        check_area_code: 'AS1',
                        qty: 4,
                        notes: '',
                        created_by: 2,
                        created_by_name: 'Andi Operator',
                        created_at: recentIso,
                        updated_at: recentIso,
                    },
                    {
                        id: 500,
                        plant: 'KIIC',
                        report_date: '2026-12-21',
                        part_variant_id: 77,
                        part_number: '83110-BZ010',
                        part_name: 'LAMP ASSY HEAD LH',
                        model: 'D26A',
                        product_type: 'HEADLAMP',
                        customer: 'ADM',
                        manufactured_by: 'KIIC',
                        check_area_code: 'AS1',
                        qty: 10,
                        notes: '',
                        created_by: 2,
                        created_by_name: 'Andi Operator',
                        created_at: oldIso,
                        updated_at: oldIso,
                    },
                ],
            });

        const listRes = await request(app).get('/api/scrap');
        expect(listRes.status).toBe(200);
        expect(listRes.body.scope).toBe('own');
        expect(listRes.body.can_export).toBe(false);
        expect(listRes.body.items[0].can_edit).toBe(true);
        expect(listRes.body.items[1].can_edit).toBe(false);
        // Verify SQL WHERE filters by s.created_by = $1 with actor.id = 2
        const summarySql = String(mockPoolQuery.mock.calls[0][0]);
        expect(summarySql).toContain('s.created_by =');
        expect(mockPoolQuery.mock.calls[0][1]).toContain(2);
    });

    it('allows Operator to edit own report within 24h while preserving original date, and blocks edits after 24h or on other users', async () => {
        currentMockUser = makeUser({
            id: 2,
            name: 'Andi Operator',
            username: 'andi_op',
            role: 'operator',
            role_name: 'Operator',
            workstation_bound: true,
            permissions: ['scrap.create'],
        });
        const app = buildApp();

        // 1. Within 24h & owned by Operator -> 200 and original report_date preserved
        const recentIso = new Date(Date.now() - 2 * 3600_000).toISOString();
        mockPoolQuery.mockResolvedValueOnce({
            rows: [
                {
                    id: 77,
                    part_number: '83110-BZ010',
                    material_description: 'LAMP ASSY HEAD LH',
                    model: 'D26A',
                    product_type: 'HEADLAMP',
                    customer: 'ADM',
                    manufactured_by: 'KIIC',
                    check_area_code: 'AS1',
                    plant: 'KIIC',
                },
            ],
        });
        mockClientQuery
            .mockResolvedValueOnce({}) // BEGIN
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 502,
                        plant: 'KIIC',
                        report_date: '2026-12-23',
                        part_variant_id: 77,
                        part_number: '83110-BZ010',
                        qty: 4,
                        notes: '',
                        created_by: 2,
                        created_by_name: 'Andi Operator',
                        created_at: recentIso,
                    },
                ],
            }) // SELECT FOR UPDATE
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 502,
                        plant: 'KIIC',
                        report_date: '2026-12-23',
                        part_variant_id: 77,
                        part_number: '83110-BZ010',
                        part_name: 'LAMP ASSY HEAD LH',
                        model: 'D26A',
                        product_type: 'HEADLAMP',
                        customer: 'ADM',
                        manufactured_by: 'KIIC',
                        check_area_code: 'AS1',
                        qty: 7,
                        notes: 'Koreksi qty',
                        created_by: 2,
                        created_by_name: 'Andi Operator',
                        created_at: recentIso,
                        updated_at: new Date().toISOString(),
                    },
                ],
            }) // UPDATE
            .mockResolvedValueOnce({}); // COMMIT

        const okEdit = await request(app).put('/api/scrap/502').send({
            part_variant_id: 77,
            qty: 7,
            report_date: '2024-01-01', // must be ignored for Operator
            notes: 'Koreksi qty',
        });
        expect(okEdit.status).toBe(200);
        expect(okEdit.body.item.qty).toBe(7);
        const updateParams = mockClientQuery.mock.calls[2][1] as unknown[];
        expect(updateParams[1]).toBe('2026-12-23');

        // 2. Past 24h -> 403
        vi.clearAllMocks();
        mockPoolConnect.mockResolvedValue({ query: mockClientQuery, release: mockClientRelease });
        mockPoolQuery.mockResolvedValueOnce({
            rows: [
                {
                    id: 77,
                    part_number: '83110-BZ010',
                    material_description: 'LAMP ASSY HEAD LH',
                    model: 'D26A',
                    product_type: 'HEADLAMP',
                    customer: 'ADM',
                    manufactured_by: 'KIIC',
                    check_area_code: 'AS1',
                    plant: 'KIIC',
                },
            ],
        });
        mockClientQuery
            .mockResolvedValueOnce({}) // BEGIN
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 500,
                        plant: 'KIIC',
                        report_date: '2026-12-21',
                        part_variant_id: 77,
                        part_number: '83110-BZ010',
                        qty: 10,
                        created_by: 2,
                        created_by_name: 'Andi Operator',
                        created_at: new Date(Date.now() - 26 * 3600_000).toISOString(),
                    },
                ],
            })
            .mockResolvedValueOnce({}); // ROLLBACK

        const expiredEdit = await request(app)
            .put('/api/scrap/500')
            .send({ part_variant_id: 77, qty: 9 });
        expect(expiredEdit.status).toBe(403);
        expect(expiredEdit.body.message).toContain('24 jam');

        // 3. Another user's report -> 403
        vi.clearAllMocks();
        mockPoolConnect.mockResolvedValue({ query: mockClientQuery, release: mockClientRelease });
        mockPoolQuery.mockResolvedValueOnce({
            rows: [
                {
                    id: 77,
                    part_number: '83110-BZ010',
                    material_description: 'LAMP ASSY HEAD LH',
                    model: 'D26A',
                    product_type: 'HEADLAMP',
                    customer: 'ADM',
                    manufactured_by: 'KIIC',
                    check_area_code: 'AS1',
                    plant: 'KIIC',
                },
            ],
        });
        mockClientQuery
            .mockResolvedValueOnce({}) // BEGIN
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 509,
                        plant: 'KIIC',
                        report_date: '2026-12-23',
                        part_variant_id: 77,
                        part_number: '83110-BZ010',
                        qty: 5,
                        created_by: 99,
                        created_by_name: 'User Lain',
                        created_at: recentIso,
                    },
                ],
            })
            .mockResolvedValueOnce({}); // ROLLBACK

        const otherEdit = await request(app)
            .put('/api/scrap/509')
            .send({ part_variant_id: 77, qty: 8 });
        expect(otherEdit.status).toBe(403);
    });

    it('updates a scrap report via PUT /api/scrap/:id with adjusted date for non-operator with scrap.edit', async () => {
        currentMockUser = makeUser({
            id: 21,
            name: 'Rina Admin QC',
            username: 'rina_qc',
            role_name: 'Admin QC',
            permissions: ['scrap.view', 'scrap.edit'],
        });

        mockPoolQuery.mockResolvedValueOnce({
            rows: [
                {
                    id: 88,
                    part_number: '83120-BZ020',
                    material_description: 'LAMP ASSY HEAD RH',
                    model: 'D26A',
                    product_type: 'HEADLAMP',
                    customer: 'ADM',
                    manufactured_by: 'KIIC',
                    check_area_code: 'AS2',
                    plant: 'GIIC',
                },
            ],
        });

        mockClientQuery
            .mockResolvedValueOnce({})
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 501,
                        plant: 'KIIC',
                        report_date: '2026-12-23',
                        part_variant_id: 77,
                        part_number: '83110-BZ010',
                        part_name: 'LAMP ASSY HEAD LH',
                        qty: 12,
                        notes: 'Lama',
                        created_by: 2,
                        created_by_name: 'Andi Operator',
                        created_at: '2025-01-01T00:00:00.000Z',
                    },
                ],
            })
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 501,
                        plant: 'GIIC',
                        report_date: '2026-12-21',
                        part_variant_id: 88,
                        part_number: '83120-BZ020',
                        part_name: 'LAMP ASSY HEAD RH',
                        model: 'D26A',
                        product_type: 'HEADLAMP',
                        customer: 'ADM',
                        manufactured_by: 'KIIC',
                        check_area_code: 'AS2',
                        qty: 20,
                        notes: 'Revisi qty',
                        created_by: 2,
                        created_by_name: 'Andi Operator',
                        created_at: '2025-01-01T00:00:00.000Z',
                        updated_at: '2026-12-23T09:00:00.000Z',
                    },
                ],
            })
            .mockResolvedValueOnce({});

        const app = buildApp();
        const res = await request(app).put('/api/scrap/501').send({
            part_variant_id: 88,
            qty: 20,
            report_date: '2026-12-21',
            plant: 'GIIC',
            notes: 'Revisi qty',
        });

        expect(res.status).toBe(200);
        expect(res.body.item.part_number).toBe('83120-BZ020');
        expect(res.body.item.report_date).toBe('2026-12-21');
        expect(mockAudit).toHaveBeenCalledTimes(1);
    });

    it('blocks non-operator without scrap.export from exporting Excel', async () => {
        currentMockUser = makeUser({
            id: 31,
            name: 'Viewer Only',
            role_name: 'QC Viewer',
            permissions: ['scrap.view'],
        });

        const app = buildApp();
        const res = await request(app).get('/api/scrap/export');
        expect(res.status).toBe(403);
    });
});
