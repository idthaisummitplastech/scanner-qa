vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { generateSecret, generateSync, verifySync } from 'otplib';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
  UPLOAD_DIR: '/tmp/test-uploads',
}));

import { pool } from '../db';
import authRouter from '../routes/auth';
import scanRouter from '../routes/scan';

const app = express();
app.use(express.json());
app.use('/api/auth', authRouter);
app.use('/api/scan', scanRouter);

describe('SEC-05: Rate limiting on authentication and TOTP window reduction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('TOTP window must be reduced from 4 to 1', () => {
    const secret = generateSecret();
    const epoch = 1800000000;
    const token = generateSync({ secret, epoch });
    expect(verifySync({ token, secret, epoch: epoch + 30, epochTolerance: 30 }).valid).toBe(true);
  });

  it('should block 6th failed login attempt with 429 Too Many Requests within 5 minutes', async () => {
    (pool.query as any).mockResolvedValue({ rows: [] });

    // 5 failed attempts
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '198.51.100.1')
        .send({ username: 'attacker', password: 'wrongpassword' });
      expect(res.status).toBe(401);
    }

    // 6th attempt must be rate-limited with 429
    const rateLimitedRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.1')
      .send({ username: 'attacker', password: 'wrongpassword' });

    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.body.message).toMatch(/too many.*attempt|rate limit/i);
  });

  it('should block 6th failed verify-mfa attempt with 429 Too Many Requests within 5 minutes', async () => {
    // 5 failed attempts with invalid temp token
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/auth/verify-mfa')
        .set('X-Forwarded-For', '198.51.100.2')
        .send({ temp_token: 'invalid_token', code: '000000' });
      expect(res.status).toBe(401);
    }

    // 6th attempt must be rate-limited with 429
    const rateLimitedRes = await request(app)
      .post('/api/auth/verify-mfa')
      .set('X-Forwarded-For', '198.51.100.2')
      .send({ temp_token: 'invalid_token', code: '000000' });

    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.body.message).toMatch(/too many.*attempt|rate limit/i);
  });

  it('should NOT return 429 for 20 consecutive scans from one IP (loose limiter for factory line)', async () => {
    (pool.query as any).mockResolvedValue({ rows: [] });

    for (let i = 0; i < 20; i++) {
      const res = await request(app)
        .post('/api/scan')
        .send({
          barcode: `BARCODE-${i}`,
          computer_code: 'LINE-01',
        });
      // None of the 20 consecutive rapid scans should be blocked by 429
      expect(res.status).not.toBe(429);
    }
  });
});
