import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import path from 'path';
import fs from 'fs';
import { generateSignedStreamUrl } from '../utils/signedUrl';
import { pool, UPLOAD_DIR } from '../db';
import { app } from '../index';

describe('NEW-01: Removal of express.static(/uploads) and enforcing /api/videos/stream/:id', () => {
  const testBarcode = 'NEW01-TEST-BARCODE';
  const testPlant = 'KIIC';
  const folderDir = path.join(UPLOAD_DIR, testPlant, testBarcode);
  const testFilename = 'sample_sop.mp4';
  const fullFilePath = path.join(folderDir, testFilename);
  const fileContent = Buffer.from('FAKE-MP4-STREAM-CONTENT-1234567890');
  const videoId = 99901;

  beforeAll(() => {
    if (!fs.existsSync(folderDir)) {
      fs.mkdirSync(folderDir, { recursive: true });
    }
    fs.writeFileSync(fullFilePath, fileContent);

    // Mock DB response for stream endpoint
    vi.spyOn(pool, 'query').mockImplementation(async (sql: string, params?: any[]) => {
      if (sql.includes('FROM folder_videos v') && params?.[0] === videoId) {
        return {
          rows: [
            {
              filename: testFilename,
              mime_type: 'video/mp4',
              file_size: fileContent.length,
              media_type: 'video',
              folder_path: folderDir,
            },
          ],
        } as any;
      }
      return { rows: [] } as any;
    });
  });

  afterAll(() => {
    vi.restoreAllMocks();
    if (fs.existsSync(fullFilePath)) {
      try { fs.unlinkSync(fullFilePath); } catch { /* cleanup best-effort */ }
    }
    if (fs.existsSync(folderDir)) {
      try { fs.rmdirSync(folderDir); } catch { /* cleanup best-effort */ }
    }
  });

  it('FAIL BEFORE FIX: GET /uploads/... must return 404 Not Found even if file exists on disk', async () => {
    // Attempting direct access to file in uploads folder
    const res = await request(app).get(`/uploads/${testPlant}/${testBarcode}/${testFilename}`);
    expect(res.status).toBe(404);
  });

  it('should return 403 Forbidden when accessing /api/videos/stream/:id without token', async () => {
    const res = await request(app).get(`/api/videos/stream/${videoId}`);
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('should stream video successfully (HTTP 200) with valid signed token', async () => {
    const signedUrl = generateSignedStreamUrl(videoId, 3600);
    const res = await request(app).get(signedUrl);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('video/mp4');
  });

  it('should support HTTP 206 Partial Content Range request with valid signed token', async () => {
    const signedUrl = generateSignedStreamUrl(videoId, 3600);
    const res = await request(app)
      .get(signedUrl)
      .set('Range', 'bytes=0-9');
    expect(res.status).toBe(206);
    expect(res.headers['content-range']).toContain(`bytes 0-9/${fileContent.length}`);
  });
});
