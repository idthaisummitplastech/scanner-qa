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
  },
  UPLOAD_DIR: 'D:/Rifqi/kerja/scanner-quality/server/uploads_test_mock',
}));

import videosRouter from '../routes/videos';

const app = express();
app.use(express.json());
app.use('/api/videos', videosRouter);

const adminToken = jwt.sign(
  { id: 1, username: 'admin', role: 'admin' },
  JWT_SECRET
);

describe('Item 4: Blacklist Windows reserved device names for barcode folder creation and update', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const reservedNames = ['CON', 'con', 'PRN', 'prn', 'AUX', 'aux', 'NUL', 'nul', 'COM1', 'com5', 'LPT1', 'lpt9', 'CON.txt', 'nul.log'];

  for (const name of reservedNames) {
    it(`FAIL BEFORE FIX: POST /api/videos/folders should reject reserved name '${name}' with 400`, async () => {
      const res = await request(app)
        .post('/api/videos/folders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          barcode: name,
          plant: 'KIIC',
          part_name: 'Test Part',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/reserved/i);
    });
  }

  it('FAIL BEFORE FIX: PUT /api/videos/folders/:id should reject reserved name in update with 400', async () => {
    const { pool } = await import('../db');
    (pool.query as any).mockResolvedValue({
      rows: [{ id: 1, barcode: 'OLD-BARCODE', plant: 'KIIC', folder_path: '/fake/path' }],
    });

    const res = await request(app)
      .put('/api/videos/folders/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        barcode: 'AUX',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/reserved/i);
  });
});
