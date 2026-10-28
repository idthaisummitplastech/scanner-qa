import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { generateSignedStreamUrl, signMediaToken } from '../utils/signedUrl';

// Mock DB pool
vi.mock('../db', () => {
  const testUploadDir = path.resolve(__dirname, '../../test-uploads-sec08');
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

describe('SEC-08: Video streaming Range request validation and renewal lifetime limit', () => {
  const folderDir = path.join(UPLOAD_DIR, 'KIIC', 'RANGE-PART');
  const sampleFilePath = path.join(folderDir, 'sample.mp4');
  const sampleContent = Buffer.from('0123456789ABCDEF'); // 16 bytes

  beforeEach(() => {
    vi.clearAllMocks();
    if (!fs.existsSync(folderDir)) {
      fs.mkdirSync(folderDir, { recursive: true });
    }
    fs.writeFileSync(sampleFilePath, sampleContent);

    // Mock folder_videos lookup
    (pool.query as any).mockResolvedValue({
      rows: [
        {
          filename: 'sample.mp4',
          mime_type: 'video/mp4',
          file_size: sampleContent.length,
          media_type: 'video',
          folder_path: folderDir,
        },
      ],
    });
  });

  afterEach(() => {
    if (fs.existsSync(sampleFilePath)) {
      fs.unlinkSync(sampleFilePath);
    }
    if (fs.existsSync(folderDir)) {
      fs.rmdirSync(folderDir);
    }
  });

  it('should return HTTP 416 Range Not Satisfiable when range start >= fileSize', async () => {
    const streamUrl = generateSignedStreamUrl(1, 300);

    const res = await request(app)
      .get(streamUrl)
      .set('Range', 'bytes=99999-');

    expect(res.status).toBe(416);
    expect(res.headers['content-range']).toBe(`bytes */${sampleContent.length}`);
  });

  it('should return HTTP 416 Range Not Satisfiable when range is malformed or start > end', async () => {
    const streamUrl = generateSignedStreamUrl(1, 300);

    const res = await request(app)
      .get(streamUrl)
      .set('Range', 'bytes=15-5');

    expect(res.status).toBe(416);
  });

  it('should return HTTP 206 for valid byte range', async () => {
    const streamUrl = generateSignedStreamUrl(1, 300);

    const res = await request(app)
      .get(streamUrl)
      .set('Range', 'bytes=0-4')
      .buffer(true)
      .parse((response, callback) => {
        response.setEncoding('utf8');
        let data = '';
        response.on('data', (chunk) => {
          data += chunk;
        });
        response.on('end', () => callback(null, data));
      });

    expect(res.status).toBe(206);
    expect(res.headers['content-range']).toBe(`bytes 0-4/${sampleContent.length}`);
    expect(res.body).toBe('01234');
  });

  it('should reject renew request when streaming session lifetime exceeds 24 hours', async () => {
    const now = Math.floor(Date.now() / 1000);
    const expires = now + 300;
    const token = signMediaToken(1, expires);
    // orig_iat was 25 hours ago (> 24 hours / 86400 seconds)
    const oldOrigIat = now - (25 * 3600);

    const res = await request(app)
      .get(`/api/videos/stream/1/renew?token=${token}&expires=${expires}&orig_iat=${oldOrigIat}`);

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/lifetime.*exceeded|24 hours/i);
  });
});
