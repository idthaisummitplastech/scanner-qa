vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import jwt from 'jsonwebtoken';

// Mock pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
    connect: vi.fn(),
  },
  UPLOAD_DIR: 'test-uploads',
}));

import usersRouter from '../routes/users';
import { transactionFixture } from './fixtures/administration';
import { pool } from '../db';
import { JWT_SECRET } from '../config';

vi.mocked(pool.connect).mockImplementation(transactionFixture(pool) as never);
const app = express();
app.use(express.json());

// Inject admin user via middleware
app.use((req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const decoded: any = jwt.verify(authHeader.split(' ')[1], JWT_SECRET);
      (req as any).user = decoded;
    } catch { /* ignore */ }
  }
  next();
});
app.use('/api/users', usersRouter);

const adminToken = jwt.sign(
  { id: 1, username: 'admin', role_id: 1, name: 'Admin' },
  JWT_SECRET,
  { expiresIn: '1h' }
);

describe('BUG-05: support nullable email for user accounts without collision', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should store null email when email is not provided (not a generated @qgate.local)', async () => {
    // Mock duplicate check - no existing user
    (pool.query as any).mockResolvedValueOnce({ rows: [] });
    // Mock insert returning new user
    (pool.query as any).mockResolvedValueOnce({
      rows: [{
        id: 10,
        username: '153001',
        email: null,
        name: 'Operator One',
        role_id: 4, assigned_computer_code: 'LINE-01',
        employee_id: '1530.01',
        assigned_computer_code: null,
        plant: 'KIIC',
        mfa_enabled: false,
        created_at: new Date().toISOString(),
      }],
    });

    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: '153001',
        name: 'Operator One',
        role_id: 4, assigned_computer_code: 'LINE-01',
        employee_id: '1530.01',
        plant: 'KIIC',
        // email intentionally omitted
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);

    // Verify the INSERT query received null for email, not @qgate.local
    const insertCall = (pool.query as any).mock.calls[1]; // second call is INSERT
    const insertParams = insertCall[1];
    // email is $2 in the INSERT query
    expect(insertParams[1]).toBeNull();
  });

  it('should not collide when two users both have null email', async () => {
    // First user: duplicate check returns nothing
    (pool.query as any).mockResolvedValueOnce({ rows: [] });
    (pool.query as any).mockResolvedValueOnce({
      rows: [{
        id: 11, username: 'user_a', email: null, name: 'User A',
        role_id: 4, employee_id: '1530.02', plant: 'KIIC',
        assigned_computer_code: null, mfa_enabled: false,
        created_at: new Date().toISOString(),
      }],
    });

    const res1 = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'user_a',
        name: 'User A',
        role_id: 4, assigned_computer_code: 'LINE-01',
        employee_id: '1530.02',
        plant: 'KIIC',
      });

    expect(res1.status).toBe(201);

    // Second user: duplicate check should NOT match on null email
    (pool.query as any).mockResolvedValueOnce({ rows: [] });
    (pool.query as any).mockResolvedValueOnce({
      rows: [{
        id: 12, username: 'user_b', email: null, name: 'User B',
        role_id: 4, employee_id: '1530.03', plant: 'KIIC',
        assigned_computer_code: null, mfa_enabled: false,
        created_at: new Date().toISOString(),
      }],
    });

    const res2 = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'user_b',
        name: 'User B',
        role_id: 4, assigned_computer_code: 'LINE-01',
        employee_id: '1530.03',
        plant: 'KIIC',
      });

    expect(res2.status).toBe(201);

    // Verify the duplicate check SQL includes IS NOT NULL guard
    const dupCheckCall = (pool.query as any).mock.calls[2]; // 3rd call is second user's check
    const dupCheckSql = dupCheckCall[0] as string;
    expect(dupCheckSql).toMatch(/IS NOT NULL/i);
  });
});

