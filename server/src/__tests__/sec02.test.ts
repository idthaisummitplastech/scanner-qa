vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import path from 'path';
import fs from 'fs';

// Mock DB pool
vi.mock('../db', () => {
  const testUploadDir = path.resolve(__dirname, '../../test-uploads-sec02');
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
// Serve /uploads with security headers as in index.ts
app.use(
  '/uploads',
  (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    next();
  },
  express.static(UPLOAD_DIR)
);
app.use('/api/videos', videosRouter);

// Binary magic byte samples
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

const VALID_JPG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
  0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xff, 0xda, 0x00, 0x08,
  0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x37, 0xff, 0xd9,
]);

const VALID_MP4 = Buffer.from([
  0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
  0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32, 0x61, 0x76, 0x63, 0x31, 0x6d, 0x70, 0x34, 0x31,
]);

const FAKE_HTML_PAYLOAD = Buffer.from('<!DOCTYPE html><html><body><script>alert("XSS")</script></body></html>');

describe('SEC-02: Strict file upload validation and security headers', () => {
  const folderDir = path.join(UPLOAD_DIR, 'KIIC', 'TEST-PART');

  beforeEach(() => {
    vi.clearAllMocks();
    if (!fs.existsSync(folderDir)) {
      fs.mkdirSync(folderDir, { recursive: true });
    }
  });

  afterEach(() => {
    if (fs.existsSync(UPLOAD_DIR)) {
      fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
    }
  });

  it('should reject payload.html even with Content-Type video/mp4', async () => {
    (pool.query as any).mockResolvedValueOnce({
      rows: [{ id: 1, barcode: 'TEST-PART', folder_path: folderDir }],
    });

    const res = await request(app)
      .post('/api/videos/folders/1/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('media', FAKE_HTML_PAYLOAD, {
        filename: 'payload.html',
        contentType: 'video/mp4',
      });

    // Must be rejected with 400
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('should reject payload.mp4 when magic bytes are HTML (faked extension)', async () => {
    (pool.query as any).mockResolvedValueOnce({
      rows: [{ id: 1, barcode: 'TEST-PART', folder_path: folderDir }],
    });

    const res = await request(app)
      .post('/api/videos/folders/1/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('media', FAKE_HTML_PAYLOAD, {
        filename: 'fake_video.mp4',
        contentType: 'video/mp4',
      });

    // Must be rejected with 400
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('should accept valid MP4 file', async () => {
    (pool.query as any)
      .mockResolvedValueOnce({
        rows: [{ id: 1, barcode: 'TEST-PART', folder_path: folderDir }],
      })
      .mockResolvedValueOnce({ rows: [{ max_order: 0 }] })
      .mockResolvedValueOnce({ rows: [{ id: 10, filename: 'test.mp4' }] });

    const res = await request(app)
      .post('/api/videos/folders/1/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('media', VALID_MP4, {
        filename: 'sop_inspection.mp4',
        contentType: 'video/mp4',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('should accept valid PNG file', async () => {
    (pool.query as any)
      .mockResolvedValueOnce({
        rows: [{ id: 1, barcode: 'TEST-PART', folder_path: folderDir }],
      })
      .mockResolvedValueOnce({ rows: [{ max_order: 0 }] })
      .mockResolvedValueOnce({ rows: [{ id: 11, filename: 'test.png' }] });

    const res = await request(app)
      .post('/api/videos/folders/1/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('media', VALID_PNG, {
        filename: 'photo_standard.png',
        contentType: 'image/png',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('should accept valid JPEG file', async () => {
    (pool.query as any)
      .mockResolvedValueOnce({
        rows: [{ id: 1, barcode: 'TEST-PART', folder_path: folderDir }],
      })
      .mockResolvedValueOnce({ rows: [{ max_order: 0 }] })
      .mockResolvedValueOnce({ rows: [{ id: 12, filename: 'test.jpg' }] });

    const res = await request(app)
      .post('/api/videos/folders/1/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('media', VALID_JPG, {
        filename: 'photo_sample.jpg',
        contentType: 'image/jpeg',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('should serve /uploads with X-Content-Type-Options: nosniff and CSP', async () => {
    const testFilePath = path.join(UPLOAD_DIR, 'test.txt');
    fs.writeFileSync(testFilePath, 'hello');

    const res = await request(app).get('/uploads/test.txt');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBe("default-src 'none'");

    fs.unlinkSync(testFilePath);
  });
});
