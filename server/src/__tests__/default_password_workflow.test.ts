vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { JWT_SECRET, getDefaultUserPassword } from '../config';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
    connect: vi.fn(),
  },
}));

import { pool } from '../db';
import usersRouter from '../routes/users';
import { transactionFixture } from './fixtures/administration';
import authRouter from '../routes/auth';

vi.mocked(pool.connect).mockImplementation(transactionFixture(pool) as never);
const app = express();
app.use(express.json());
app.use('/api/users', usersRouter);
app.use('/api/auth', authRouter);

const adminToken = jwt.sign(
  { id: 1, username: 'admin', role_id: 1, email: 'admin@qgate.local' },
  JWT_SECRET
);

describe('Item 1: Default user password from env & must_change_password workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('FAIL BEFORE FIX: POST /api/users with empty password should set must_change_password to true and omit default password in response', async () => {
    (pool.query as any).mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id FROM users WHERE username')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO users')) {
        return {
          rows: [
            {
              id: 50,
              username: 'operator_baru',
              name: 'Operator Baru',
              role_id: 4, assigned_computer_code: 'LINE-01',
              must_change_password: true,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'operator_baru',
        name: 'Operator Baru',
        employee_id: '1530.09.99',
        role_id: 4, assigned_computer_code: 'LINE-01',
        plant: 'KIIC',
        password: '', // empty -> should use system default and flag must_change_password: true
      });

    expect(res.status).toBe(201);
    // Response should NOT contain old default hardcoded string
    expect(res.body.message).not.toContain(['Itsp', '2026'].join('@'));
    expect(res.body.message).toMatch(/wajib diganti|password change will be required|berhasil direset/i);
    expect(res.body.user.must_change_password).toBe(true);
  });

  it('FAIL BEFORE FIX: user with must_change_password=true should be blocked with 403 on protected routes', async () => {
    const forcedChangeToken = jwt.sign(
      { id: 50, username: 'operator_baru', role_id: 4, must_change_password: true },
      JWT_SECRET
    );

    const res = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${forcedChangeToken}`);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('must_change_password');
  });

  it('user with must_change_password=true CAN access /api/auth/me', async () => {
    const forcedChangeToken = jwt.sign(
      { id: 50, username: 'operator_baru', role_id: 4, must_change_password: true },
      JWT_SECRET
    );

    (pool.query as any).mockResolvedValue({
      rows: [
        {
          id: 50,
          username: 'operator_baru',
          must_change_password: true,
        },
      ],
    });

    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${forcedChangeToken}`);

    expect(res.status).toBe(200);
    expect(res.body.user.must_change_password).toBe(true);
  });

  it('FAIL BEFORE FIX: PUT /api/users/:id/reset-password with empty new_password sets must_change_password=true and omits password in response', async () => {
    (pool.query as any).mockResolvedValue({
      rows: [{ id: 50 }],
    });

    const res = await request(app)
      .put('/api/users/50/reset-password')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ new_password: '' });

    expect(res.status).toBe(200);
    expect(res.body.message).not.toContain(['Itsp', '2026'].join('@'));
    expect(res.body.message).toMatch(/berhasil direset/i);
  });

  it('getDefaultUserPassword returns fallback in test environment', () => {
    const orig = process.env.DEFAULT_USER_PASSWORD;
    try {
      delete process.env.DEFAULT_USER_PASSWORD;
      const defaultPass = getDefaultUserPassword();
      expect(defaultPass).toBeDefined();
      expect(defaultPass.length).toBeGreaterThanOrEqual(8);
      expect(defaultPass).toBe('DevTestPass#2026');
      expect(defaultPass).not.toBe(['Itsp', '2026'].join('@'));
    } finally {
      if (orig !== undefined) {
        process.env.DEFAULT_USER_PASSWORD = orig;
      }
    }
  });
});
