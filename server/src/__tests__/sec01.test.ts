vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import path from 'path';
import fs from 'fs';

// Mock DB pool
vi.mock('../db', () => {
  const testUploadDir = path.resolve(__dirname, '../../test-uploads');
  return {
    pool: {
      query: vi.fn(),
    },
    UPLOAD_DIR: testUploadDir,
  };
});

import { pool, UPLOAD_DIR } from '../db';
import videosRouter from '../routes/videos';

const JWT_SECRET = process.env.JWT_SECRET || 'system-qgate-enterprise-super-secret-key-2026-secure';
const adminToken = jwt.sign(
  { id: 1, username: 'admin', role: 'admin', email: 'admin@qgate.local' },
  JWT_SECRET
);

const app = express();
app.use(express.json());
app.use('/api/videos', videosRouter);

describe('SEC-01: Path traversal via barcode and folder deletion boundary check', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
  });

  afterEach(() => {
    if (fs.existsSync(UPLOAD_DIR)) {
      fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
    }
  });

  it('should reject barcode ".." with 400 Bad Request on POST /folders', async () => {
    const res = await request(app)
      .post('/api/videos/folders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        barcode: '..',
        plant: 'KIIC',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('should reject barcode starting or ending with a dot with 400 on POST /folders', async () => {
    const resLeading = await request(app)
      .post('/api/videos/folders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        barcode: '.leadingdot',
        plant: 'KIIC',
      });
    expect(resLeading.status).toBe(400);

    const resTrailing = await request(app)
      .post('/api/videos/folders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        barcode: 'trailingdot.',
        plant: 'KIIC',
      });
    expect(resTrailing.status).toBe(400);
  });

  it('should reject barcode containing ".." on PUT /folders/:id', async () => {
    (pool.query as any).mockResolvedValueOnce({
      rows: [{ id: 1, barcode: 'OLD-BARCODE', plant: 'KIIC', folder_path: path.join(UPLOAD_DIR, 'KIIC', 'OLD-BARCODE') }],
    });

    const res = await request(app)
      .put('/api/videos/folders/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        barcode: '..',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('should reject deletion if folder_path is outside plant upload directory on DELETE /folders/:id', async () => {
    // Simulated traversal or corrupted DB record pointing outside
    const outsidePath = path.resolve(UPLOAD_DIR, '..', 'secret-dir');
    if (!fs.existsSync(outsidePath)) {
      fs.mkdirSync(outsidePath, { recursive: true });
    }

    (pool.query as any).mockResolvedValueOnce({
      rows: [{ id: 99, barcode: 'MALICIOUS', plant: 'KIIC', folder_path: outsidePath }],
    });

    const res = await request(app)
      .delete('/api/videos/folders/99')
      .set('Authorization', `Bearer ${adminToken}`);

    // Must be rejected with 400
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);

    // Verify physical folder outside was NOT deleted
    expect(fs.existsSync(outsidePath)).toBe(true);

    // Clean up
    fs.rmSync(outsidePath, { recursive: true, force: true });
  });
});
