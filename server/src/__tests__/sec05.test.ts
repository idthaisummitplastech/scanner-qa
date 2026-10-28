import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { authenticator } from 'otplib';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
  UPLOAD_DIR: '/tmp/test-uploads',
}));

import { pool } from '../db';
import authRouter from '../routes/auth';

const app = express();
app.use(express.json());
app.use('/api/auth', authRouter);

describe('SEC-05: Rate limiting on authentication and TOTP window reduction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('TOTP window must be reduced from 4 to 1', () => {
    expect(authenticator.options.window).toBe(1);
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
});
