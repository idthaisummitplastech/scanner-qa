import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';
import { JWT_SECRET, getTestDatabaseUrl } from '../config';
vi.mock('../db', () => ({ pool: { query: vi.fn() } }));
import { pool } from '../db';
import { accessPool, getAccessUser } from '../access/repository';
import { requireAuth, requirePermission } from '../middleware/auth';
import logs from '../routes/logs';
import auth from '../routes/auth';
const query = vi.spyOn(accessPool, 'query');
const app = express();
app.use(express.json());
app.use('/api/logs', logs);
app.use('/api/auth', auth);
app.get('/api/users', requireAuth, requirePermission('user.manage','user.manage'), (_req, res) => res.json({ success: true }));
app.get('/private', requireAuth, (req, res) => res.json({ user: req.user }));
const token = jwt.sign({ id: 8, role: 'admin', assigned_computer_code: 'FORGED', must_change_password: false }, JWT_SECRET);
function row(overrides: Record<string, unknown> = {}) { return { id: 8, username: 'db-user', name: 'DB User', email: null, role: 'operator', role_id: 5, role_name: 'Operator Migrasi', workstation_bound: true, requires_employee_id: true, must_change_password: false, assigned_computer_code: 'LINE-01', permissions: ['scan_logs.view_own', 'scan_logs.export'], menus: [{ key: 'scan_logs', route: '/logs', label: 'Export & Logs', required_permission: 'scan_logs.view_own' }], ...overrides }; }
beforeEach(() => { vi.clearAllMocks(); query.mockResolvedValue({ rows: [row()] } as never); vi.mocked(pool.query).mockImplementation(async (sql: string) => ({ rows: sql.includes('COUNT(l.id)') ? [{ total_count: '1' }] : sql.includes('FROM scan_logs l') ? [{ id: 1, computer_code: 'LINE-01', barcode: 'B1', created_at: new Date() }] : [{}] }) as never); });
describe('Stage 2 current DB access', () => {
    it('uses fresh permission reads even when an existing token claims admin', async () => {
        expect((await request(app).get('/api/users').set('Authorization', 'Bearer ' + token)).status).toBe(403);
        query.mockResolvedValue({ rows: [row({ permissions: ['user.manage'], menus: [{ key: 'user.manage', route: '/users', required_permission: 'user.manage' }] })] } as never);
        expect((await request(app).get('/api/users').set('Authorization', 'Bearer ' + token)).status).toBe(200);
        query.mockResolvedValue({ rows: [row({ permissions: [], menus: [] })] } as never);
        expect((await request(app).get('/api/users').set('Authorization', 'Bearer ' + token)).status).toBe(403);
    });
    it('rejects inactive/missing users and roles using the active DB predicates', async () => {
        query.mockResolvedValue({ rows: [] } as never);
        expect((await request(app).get('/private').set('Authorization', 'Bearer ' + token)).status).toBe(401);
        expect(query.mock.calls[0][0]).toContain('u.is_active AND r.is_active');
    });
    it('fails closed on access database errors', async () => { query.mockRejectedValue(new Error('unavailable')); expect((await request(app).get('/private').set('Authorization', 'Bearer ' + token)).status).toBe(503); });
    it('rejects MFA-pending JWTs as full sessions before accessing DB', async () => { const response = await request(app).get('/private').set('Authorization', 'Bearer ' + jwt.sign({ id: 8, stage: 'mfa_pending' }, JWT_SECRET)); expect(response.status).toBe(401); expect(query).not.toHaveBeenCalled(); });
    it('uses DB password-change flag and ignores stale true/false JWT flags', async () => {
        query.mockResolvedValue({ rows: [row({ must_change_password: true })] } as never);
        const result = await request(app).get('/private').set('Authorization', 'Bearer ' + token);
        expect(result.status).toBe(403);
        expect(result.body.code).toBe('must_change_password');
        query.mockResolvedValue({ rows: [row({ must_change_password: false })] } as never);
        expect((await request(app).get('/private').set('Authorization', 'Bearer ' + jwt.sign({ id: 8, must_change_password: true }, JWT_SECRET))).status).toBe(200);
    });
    it('forces own-log filters to the DB workstation, including export', async () => {
        for (const route of ['/api/logs?computer_code=OTHER', '/api/logs/export?computer_code=OTHER']) {
            const res = await request(app).get(route).set('Authorization', 'Bearer ' + token);
            expect(res.status).toBe(200);
        }
        for (const [sql, params] of vi.mocked(pool.query).mock.calls as unknown as [
            string,
            unknown[]
        ][]) {
            if (sql.includes('FROM scan_logs')) {
                expect(params).toContain('LINE-01');
                expect(params).not.toContain('OTHER');
            }
        }
    });
    it('returns empty own logs without a workstation even when a filter is supplied', async () => { query.mockResolvedValue({ rows: [row({ assigned_computer_code: null })] } as never); const result = await request(app).get('/api/logs?computer_code=OTHER').set('Authorization', 'Bearer ' + token); expect(result.body.data).toEqual([]); expect(pool.query).not.toHaveBeenCalled(); });
    it('allows all-log supervisors across stations with export permission', async () => { query.mockResolvedValue({ rows: [row({ permissions: ['scan_logs.view_all', 'scan_logs.export'] })] } as never); expect((await request(app).get('/api/logs/export?computer_code=OTHER').set('Authorization', 'Bearer ' + token)).status).toBe(200); expect(vi.mocked(pool.query).mock.calls[0][1]).toContain('OTHER'); });
    it('denies both export endpoints without export permission', async () => { query.mockResolvedValue({ rows: [row({ permissions: ['scan_logs.view_all'] })] } as never); for (const route of ['/api/logs/export', '/api/logs?export=true'])
        expect((await request(app).get(route).set('Authorization', 'Bearer ' + token)).status).toBe(403); expect(pool.query).not.toHaveBeenCalled(); });
    it('requires menu selection as well as permission for direct access', async () => { query.mockResolvedValue({ rows: [row({ menus: [] })] } as never); expect((await request(app).get('/api/logs').set('Authorization', 'Bearer ' + token)).status).toBe(403); });
    it('filters menu permissions and chooses first available landing or profile', async () => { expect((await getAccessUser(8))!.landing_route).toBe('/logs'); query.mockResolvedValue({ rows: [row({ permissions: [] })] } as never); expect((await getAccessUser(8))!.landing_route).toBe('/profile'); query.mockResolvedValue({ rows: [row({ menus: [] })] } as never); expect((await getAccessUser(8))!.landing_route).toBe('/profile'); query.mockResolvedValue({ rows: [row({ must_change_password: true })] } as never); expect((await getAccessUser(8))!.landing_route).toBe('/profile'); });
    it('rejects disabled account/role during password login and MFA completion', async () => {
        query.mockResolvedValue({ rows: [] } as never);
        vi.mocked(pool.query).mockResolvedValue({ rows: [{ id: 8, password_hash: await bcrypt.hash('StrongPass#2026', 10), mfa_enabled: true, mfa_secret: authenticator.generateSecret() }] } as never);
        expect((await request(app).post('/api/auth/login').send({ username: 'disabled', password: 'StrongPass#2026' })).status).toBe(401);
        expect((await request(app).post('/api/auth/verify-mfa').send({ temp_token: jwt.sign({ id: 8, stage: 'mfa_pending' }, JWT_SECRET), code: '123456' })).status).toBe(401);
    });
    it('uses the same safe landing for successful password and MFA login', async () => {
        const secret = authenticator.generateSecret();
        vi.mocked(pool.query).mockResolvedValue({ rows: [{ id: 8, username: 'active', password_hash: await bcrypt.hash('StrongPass#2026', 10), mfa_enabled: false, mfa_secret: secret }] } as never);
        const password = await request(app).post('/api/auth/login').send({ username: 'active', password: 'StrongPass#2026' });
        expect(password.status).toBe(200);
        expect(password.body.user.landing_route).toBe('/logs');
        vi.mocked(pool.query).mockResolvedValue({ rows: [{ id: 8, username: 'active', mfa_enabled: true, mfa_secret: secret }] } as never);
        const mfa = await request(app).post('/api/auth/verify-mfa').send({ temp_token: jwt.sign({ id: 8, stage: 'mfa_pending' }, JWT_SECRET), code: authenticator.generate(secret) });
        expect(mfa.status).toBe(200);
        expect(mfa.body.user.landing_route).toBe('/logs');
    });
    it('never uses application DATABASE_URL for tests and rejects unsafe test targets', () => { const previous = process.env.TEST_DATABASE_URL; try {
        delete process.env.TEST_DATABASE_URL;
        expect(getTestDatabaseUrl()).toContain('127.0.0.1:1/qgate_unit_test');
        process.env.TEST_DATABASE_URL = 'postgresql://unit:unit@localhost/app';
        expect(() => getTestDatabaseUrl()).toThrow(/_test/);
    }
    finally {
        if (previous)
            process.env.TEST_DATABASE_URL = previous;
        else
            delete process.env.TEST_DATABASE_URL;
    } });
});
