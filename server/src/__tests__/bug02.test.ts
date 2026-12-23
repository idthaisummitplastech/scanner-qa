vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import jwt from 'jsonwebtoken';
import { generateSecret, generateSync } from 'otplib';

// Mock pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
  UPLOAD_DIR: 'test-uploads',
}));

import authRouter from '../routes/auth';
import { pool } from '../db';
import { JWT_SECRET } from '../config';

const app = express();
app.use(express.json());
app.use('/api/auth', authRouter);

describe('BUG-02: verify-mfa missing plant in query, JWT payload, and response', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should include plant in SQL SELECT, JWT payload, and response user object', async () => {
    const mockMfaSecret = generateSecret();
    const validCode = generateSync({ secret: mockMfaSecret });

    const tempToken = jwt.sign(
      { id: 42, stage: 'mfa_pending' },
      JWT_SECRET,
      { expiresIn: '10m' }
    );

    (pool.query as any).mockResolvedValueOnce({
      rows: [
        {
          id: 42,
          username: 'plant_operator',
          email: 'op@example.com',
          name: 'Plant Operator',
          role: 'operator',
          employee_id: 'EMP-042',
          plant: 'GIIC',
          assigned_computer_code: 'WS-01',
          mfa_enabled: true,
          mfa_secret: mockMfaSecret,
        },
      ],
    });

    const res = await request(app)
      .post('/api/auth/verify-mfa')
      .send({
        temp_token: tempToken,
        code: validCode,
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    // Verify SQL query contains plant
    const queryCalls = (pool.query as any).mock.calls;
    expect(queryCalls.length).toBeGreaterThan(0);
    const sqlQuery = queryCalls[0][0];
    expect(sqlQuery).toMatch(/\bplant\b/i);

    // Verify response user object has plant
    expect(res.body.user).toBeDefined();
    expect(res.body.user.plant).toBe('GIIC');

    // Verify decoded JWT token contains plant
    const decodedToken: any = jwt.verify(res.body.token, JWT_SECRET);
    expect(decodedToken.plant).toBe('GIIC');
  });
});

