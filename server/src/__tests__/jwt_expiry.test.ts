vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
}));

import { pool } from '../db';
import authRouter from '../routes/auth';

const app = express();
app.use(express.json());
app.use('/api/auth', authRouter);

describe('Item 5: Reduce JWT session lifetime from 12 hours to 8 hours', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('FAIL BEFORE FIX: login issues token with 8-hour lifetime (exp - iat = 28800s)', async () => {
    const passwordHash = await bcrypt.hash('StrongPass123!', 10);
    (pool.query as any).mockResolvedValue({
      rows: [
        {
          id: 1,
          username: 'test_user',
          email: 'test@example.com',
          name: 'Test User',
          password_hash: passwordHash,
          role: 'operator',
          employee_id: '1530.01.01',
          plant: 'KIIC',
          assigned_computer_code: 'LINE-01',
          mfa_enabled: false,
          mfa_secret: null,
          must_change_password: false,
        },
      ],
    });

    const res = await request(app)
      .post('/api/auth/login')
      .send({
        username: 'test_user',
        password: 'StrongPass123!',
      });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeDefined();

    const decoded = jwt.decode(res.body.token) as any;
    expect(decoded).toBeDefined();
    expect(decoded.exp).toBeDefined();
    expect(decoded.iat).toBeDefined();

    const lifetimeSeconds = decoded.exp - decoded.iat;
    // 8 hours = 8 * 60 * 60 = 28800 seconds (was 12 hours = 43200s)
    expect(lifetimeSeconds).toBe(28800);
  });
});
