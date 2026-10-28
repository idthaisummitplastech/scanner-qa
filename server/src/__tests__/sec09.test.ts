import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
  UPLOAD_DIR: 'test-uploads',
}));

import authRouter from '../routes/auth';
import usersRouter from '../routes/users';
import { pool } from '../db';
import { JWT_SECRET } from '../config';

const app = express();
app.use(express.json());
app.use('/api/auth', authRouter);
app.use('/api/users', usersRouter);

const testUserToken = jwt.sign(
  { id: 99, username: 'operator1', role: 'operator', name: 'Operator 1' },
  JWT_SECRET,
  { expiresIn: '1h' }
);

const adminToken = jwt.sign(
  { id: 1, username: 'admin', role: 'admin', name: 'Administrator' },
  JWT_SECRET,
  { expiresIn: '1h' }
);

describe('SEC-09: Password complexity and password reuse prevention', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('should reject weak new password on /change-password', async () => {
    const res = await request(app)
      .put('/api/auth/change-password')
      .set('Authorization', `Bearer ${testUserToken}`)
      .send({
        current_password: 'OldSecureP@ss1',
        new_password: 'weakpassword', // No uppercase, no numbers, no special chars
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/uppercase|number|special character/i);
    // DB should not even be queried for weak password
    expect((pool.query as any).mock.calls.length).toBe(0);
  });

  it('should reject new password if it is identical to the current password', async () => {
    const currentHash = await bcrypt.hash('SecureP@ssword2026', 10);

    (pool.query as any).mockResolvedValueOnce({
      rows: [{ id: 99, password_hash: currentHash }],
    });

    const res = await request(app)
      .put('/api/auth/change-password')
      .set('Authorization', `Bearer ${testUserToken}`)
      .send({
        current_password: 'SecureP@ssword2026',
        new_password: 'SecureP@ssword2026', // Reused identical password
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/different from.*current|cannot be.*same/i);
  });

  it('should accept a valid strong new password that differs from current', async () => {
    const currentHash = await bcrypt.hash('OldSecureP@ss1', 10);

    (pool.query as any).mockResolvedValueOnce({
      rows: [{ id: 99, password_hash: currentHash }],
    });
    (pool.query as any).mockResolvedValueOnce({ rows: [] }); // UPDATE users

    const res = await request(app)
      .put('/api/auth/change-password')
      .set('Authorization', `Bearer ${testUserToken}`)
      .send({
        current_password: 'OldSecureP@ss1',
        new_password: 'NewStrongP@ss2026',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toMatch(/success/i);
  });

  it('should allow existing user with simple legacy password to log in without being locked out', async () => {
    const legacyHash = await bcrypt.hash('simple', 10);

    (pool.query as any).mockResolvedValueOnce({
      rows: [
        {
          id: 50,
          username: 'legacy_user',
          email: null,
          name: 'Legacy User',
          password_hash: legacyHash,
          role: 'operator',
          employee_id: 'EMP-050',
          plant: 'KIIC',
          assigned_computer_code: null,
          mfa_enabled: false,
          mfa_secret: null,
        },
      ],
    });

    const res = await request(app)
      .post('/api/auth/login')
      .send({
        username: 'legacy_user',
        password: 'simple',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeDefined();
  });

  it('should reject weak password when creating a user in users route', async () => {
    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'New Operator',
        role: 'operator',
        employee_id: 'EMP-999',
        plant: 'KIIC',
        password: 'weakpassword123', // missing uppercase and special char
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/uppercase|special character/i);
  });

  it('should reject weak password when resetting password in users route', async () => {
    const res = await request(app)
      .put('/api/users/99/reset-password')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        new_password: '12345678password', // missing uppercase and special char
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/uppercase|special character/i);
  });
});
