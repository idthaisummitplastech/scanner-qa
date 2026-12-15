import { describe, expect, it, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../config';
import * as accessRepo from '../access/repository';
import * as validation from '../irq/validation';
import sopRouter from '../routes/sop';

describe('SOP Asset Delivery & Super Admin Access Guard', () => {
    const app = express();
    app.use('/api/sop', sopRouter);

    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('rejects unauthenticated requests to /api/sop/asset/:filename with 401', async () => {
        const res = await request(app).get('/api/sop/asset/01-login-screen.png');
        expect(res.status).toBe(401);
    });

    it('rejects non-Super-Admin requests with 403', async () => {
        const token = jwt.sign({ id: 7 }, JWT_SECRET, { expiresIn: '1h' });
        vi.spyOn(accessRepo, 'getAccessUser').mockResolvedValueOnce({
            id: 7,
            username: 'qa.qc',
            email: 'qa.qc@qa.local',
            name: 'QA Admin QC',
            role: 'admin',
            plant: 'KIIC',
            role_id: 2,
            role_name: 'Admin QC',
            workstation_bound: false,
            requires_employee_id: false,
            must_change_password: false,
            permissions: ['sop.view', 'master.manage'],
            menus: [],
        });
        vi.spyOn(validation, 'isSystemSuperAdmin').mockResolvedValueOnce(false);

        const res = await request(app)
            .get('/api/sop/asset/01-login-screen.png')
            .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(403);
    });

    it('serves annotated SOP PNG for Super Admin and blocks disallowed extensions', async () => {
        const token = jwt.sign({ id: 1 }, JWT_SECRET, { expiresIn: '1h' });
        const superUser: accessRepo.AccessUser = {
            id: 1,
            username: 'admin',
            email: 'admin@qgate.local',
            name: 'System Administrator',
            role: 'admin',
            plant: 'KIIC',
            role_id: 1,
            role_name: 'Super Admin',
            workstation_bound: false,
            requires_employee_id: false,
            must_change_password: false,
            permissions: ['sop.view'],
            menus: [
                {
                    key: 'sop.guide',
                    label: 'Panduan & SOP',
                    route: '/sop',
                    parent_key: null,
                    required_permission: 'sop.view',
                    selected: true,
                    has_children: false,
                },
            ],
        };

        vi.spyOn(accessRepo, 'getAccessUser').mockResolvedValue(superUser);
        vi.spyOn(validation, 'isSystemSuperAdmin').mockResolvedValue(true);

        const okRes = await request(app)
            .get('/api/sop/asset/01-login-screen.png')
            .set('Authorization', `Bearer ${token}`);
        expect(okRes.status).toBe(200);
        expect(okRes.headers['content-type']).toContain('image/png');
        expect(okRes.body.length).toBeGreaterThan(1000);

        const badExtRes = await request(app)
            .get('/api/sop/asset/SOP-Pengguna-System-QGate.md')
            .set('Authorization', `Bearer ${token}`);
        expect(badExtRes.status).toBe(400);

        const missingRes = await request(app)
            .get('/api/sop/asset/99-does-not-exist.png')
            .set('Authorization', `Bearer ${token}`);
        expect(missingRes.status).toBe(404);
    });
});
