vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
    connect: vi.fn(),
  },
  UPLOAD_DIR: '/tmp/test-uploads',
}));

import { pool } from '../db';
import authRouter from '../routes/auth';
import usersRouter from '../routes/users';
import { transactionFixture } from './fixtures/administration';
import { JWT_SECRET } from '../config';

vi.mocked(pool.connect).mockImplementation(transactionFixture(pool) as never);
const app = express();
app.use(express.json());
app.use('/api/auth', authRouter);
app.use('/api/users', usersRouter);

describe('Admin reset login rate limit & lockout', () => {
  const adminToken = jwt.sign(
    { id: 1, username: 'admin', role_id: 1 },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('allows Admin to reset user lockout so user can log in immediately without waiting 5 minutes', async () => {
    (pool.query as any).mockResolvedValue({ rows: [] });

    const clientIp = '198.51.100.99';

    // 1. Simulate 5 failed login attempts from this IP for user 'operator01'
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', clientIp)
        .send({ username: 'operator01', password: 'wrongpassword' });
      expect(res.status).toBe(401);
    }

    // 2. 6th attempt must be blocked with 429 Too Many Requests
    const blockedRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', clientIp)
      .send({ username: 'operator01', password: 'wrongpassword' });

    expect(blockedRes.status).toBe(429);
    expect(blockedRes.body.message).toMatch(/too many.*attempt|rate limit/i);

    // 3. Mock database response for the target user lookup in users route
    (pool.query as any).mockResolvedValueOnce({
      rows: [
        {
          id: 42,
          username: 'operator01',
          email: 'op01@thaisummit.co.id',
          employee_id: 'OPR-01',
          assigned_computer_code: 'LINE-01',
          ip_address: clientIp,
        },
      ],
    });

    // 4. Admin clicks reset lockout button for user 42
    const resetRes = await request(app)
      .post('/api/users/42/reset-lockout')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ip_address: clientIp });

    expect(resetRes.status).toBe(200);
    expect(resetRes.body.success).toBe(true);
    expect(resetRes.body.message).toMatch(/berhasil direset/i);

    // 5. User tries to log in again immediately - should NOT be blocked by 429
    const afterResetRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', clientIp)
      .send({ username: 'operator01', password: 'wrongpassword' });

    // Should return 401 (invalid credentials processed by auth), NOT 429 (rate-limited)!
    expect(afterResetRes.status).toBe(401);
  });

  it('allows Admin to reset all lockouts globally', async () => {
    (pool.query as any).mockResolvedValue({ rows: [] });

    const clientIp2 = '198.51.100.102';

    // 5 failed attempts
    for (let i = 0; i < 5; i++) {
      await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', clientIp2)
        .send({ username: 'operator02', password: 'wrongpassword' });
    }

    // 6th is 429
    const blockedRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', clientIp2)
      .send({ username: 'operator02', password: 'wrongpassword' });
    expect(blockedRes.status).toBe(429);

    // Reset all lockouts
    const resetAllRes = await request(app)
      .post('/api/users/reset-all-lockouts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send();

    expect(resetAllRes.status).toBe(200);
    expect(resetAllRes.body.success).toBe(true);

    // Login allowed again immediately
    const retryRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', clientIp2)
      .send({ username: 'operator02', password: 'wrongpassword' });
    expect(retryRes.status).toBe(401);
  });
});
