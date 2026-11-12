vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../config';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
    connect: vi.fn(),
  },
  UPLOAD_DIR: './uploads',
}));

import videosRouter from '../routes/videos';
import usersRouter from '../routes/users';
import { pool } from '../db';
import { transactionFixture } from './fixtures/administration';
import computersRouter from '../routes/computers';

const adminToken = jwt.sign(
  { id: 1, username: 'admin', role_id: 1, email: 'admin@qgate.local' },
  JWT_SECRET
);

vi.mocked(pool.connect).mockImplementation(transactionFixture(pool) as never);
const app = express();
app.use(express.json());
app.use('/api/videos', videosRouter);
app.use('/api/users', usersRouter);
app.use('/api/computers', computersRouter);

describe('BUG-06 Remainder: Field length bounds across folders, users, and computers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('FAIL BEFORE FIX: should reject folder barcode exceeding 100 chars with 400', async () => {
    const longBarcode = 'A'.repeat(105);
    const res = await request(app)
      .post('/api/videos/folders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ barcode: longBarcode, plant: 'KIIC' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/exceeds maximum allowed length of 100 characters/i);
  });

  it('FAIL BEFORE FIX: should reject folder part_name exceeding 150 chars with 400', async () => {
    const longPartName = 'P'.repeat(160);
    const res = await request(app)
      .post('/api/videos/folders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ barcode: 'VALID-BARCODE', part_name: longPartName, plant: 'KIIC' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/exceeds maximum allowed length of 150 characters/i);
  });

  it('FAIL BEFORE FIX: should reject user with username exceeding 50 chars with 400', async () => {
    const longUsername = 'u'.repeat(55);
    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: longUsername,
        name: 'Valid Name',
        role_id: 1,
        password: 'Password123!',
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/username.*terlalu panjang|exceeds maximum allowed length of 50 characters/i);
  });

  it('FAIL BEFORE FIX: should reject computer_code exceeding 50 chars on POST /api/computers with 400', async () => {
    const longCode = 'C'.repeat(55);
    const res = await request(app)
      .post('/api/computers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        computer_code: longCode,
        name: 'Valid Name',
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/exceeds maximum allowed length of 50 characters/i);
  });
});
