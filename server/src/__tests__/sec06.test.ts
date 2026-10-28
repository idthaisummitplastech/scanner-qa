import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';

// Mock DB pool
vi.mock('../db', () => {
  const testUploadDir = path.resolve(__dirname, '../../test-uploads-sec06');
  return {
    pool: {
      query: vi.fn(),
    },
    UPLOAD_DIR: testUploadDir,
  };
});

import { pool, UPLOAD_DIR } from '../db';
import videosRouter from '../routes/videos';

const app = express();
app.use(express.json());
app.use('/api/videos', videosRouter);

const STREAM_SECRET = process.env.STREAM_SECRET || process.env.JWT_SECRET || 'system-qgate-enterprise-super-secret-key-2026-secure';

function createToken(videoId: number, expiresInSeconds: number): { token: string; expires: number } {
  const expires = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const signature = crypto
    .createHmac('sha256', STREAM_SECRET)
    .update(`${videoId}:${expires}`)
    .digest('hex');
  return { token: signature, expires };
}

describe('SEC-06: HMAC-signed URLs for media streaming', () => {
  const folderDir = path.join(UPLOAD_DIR, 'KIIC', 'TEST-PART');
  const dummyFilePath = path.join(folderDir, 'sample_sop.mp4');
  const sampleContent = Buffer.from('TEST-MP4-STREAM-CONTENT-1234567890');

  beforeEach(() => {
    vi.clearAllMocks();
    if (!fs.existsSync(folderDir)) {
      fs.mkdirSync(folderDir, { recursive: true });
    }
    fs.writeFileSync(dummyFilePath, sampleContent);
  });

  afterEach(() => {
    if (fs.existsSync(UPLOAD_DIR)) {
      fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
    }
  });

  it('should reject stream request WITHOUT token with 403 Forbidden', async () => {
    (pool.query as any).mockResolvedValueOnce({
      rows: [
        {
          id: 1,
          filename: 'sample_sop.mp4',
          mime_type: 'video/mp4',
          file_size: sampleContent.length,
          media_type: 'video',
          folder_path: folderDir,
        },
      ],
    });

    const res = await request(app).get('/api/videos/stream/1');
    expect(res.status).toBe(403);
  });

  it('should reject stream request with EXPIRED token with 403 Forbidden', async () => {
    (pool.query as any).mockResolvedValueOnce({
      rows: [
        {
          id: 1,
          filename: 'sample_sop.mp4',
          mime_type: 'video/mp4',
          file_size: sampleContent.length,
          media_type: 'video',
          folder_path: folderDir,
        },
      ],
    });

    // Token expired 60 seconds ago
    const expired = createToken(1, -60);
    const res = await request(app).get(`/api/videos/stream/1?token=${expired.token}&expires=${expired.expires}`);
    expect(res.status).toBe(403);
  });

  it('should reject stream request when token of Video A is used for Video B with 403 Forbidden', async () => {
    (pool.query as any).mockResolvedValueOnce({
      rows: [
        {
          id: 2,
          filename: 'sample_sop.mp4',
          mime_type: 'video/mp4',
          file_size: sampleContent.length,
          media_type: 'video',
          folder_path: folderDir,
        },
      ],
    });

    // Valid token created for video ID 1, but requested on video ID 2
    const tokenForVideo1 = createToken(1, 300);
    const res = await request(app).get(
      `/api/videos/stream/2?token=${tokenForVideo1.token}&expires=${tokenForVideo1.expires}`
    );
    expect(res.status).toBe(403);
  });

  it('should stream video successfully with valid token', async () => {
    (pool.query as any).mockResolvedValueOnce({
      rows: [
        {
          id: 1,
          filename: 'sample_sop.mp4',
          mime_type: 'video/mp4',
          file_size: sampleContent.length,
          media_type: 'video',
          folder_path: folderDir,
        },
      ],
    });

    const valid = createToken(1, 300);
    const res = await request(app).get(`/api/videos/stream/1?token=${valid.token}&expires=${valid.expires}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('video/mp4');
  });

  it('should support HTTP 206 Range requests with valid token', async () => {
    (pool.query as any).mockResolvedValueOnce({
      rows: [
        {
          id: 1,
          filename: 'sample_sop.mp4',
          mime_type: 'video/mp4',
          file_size: sampleContent.length,
          media_type: 'video',
          folder_path: folderDir,
        },
      ],
    });

    const valid = createToken(1, 300);
    const res = await request(app)
      .get(`/api/videos/stream/1?token=${valid.token}&expires=${valid.expires}`)
      .set('Range', 'bytes=0-9');

    expect(res.status).toBe(206);
    expect(res.headers['content-range']).toBe(`bytes 0-9/${sampleContent.length}`);
    expect(res.body.slice(0, 10).toString()).toBe(sampleContent.slice(0, 10).toString());
  });
});
