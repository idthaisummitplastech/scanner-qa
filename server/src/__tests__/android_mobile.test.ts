import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express, { type Request } from 'express';
import request from 'supertest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
  initDb: vi.fn(),
  UPLOAD_DIR: '/tmp/test-uploads',
}));

import { pool } from '../db';
import { app } from '../index';
import { getClientIp } from '../utils/ip';
import scanRouter from '../routes/scan';
import appReleaseRouter from '../routes/appRelease';

describe('Android APK, PWA & Cloudflare Support', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...prevEnv };
    delete process.env.TRUST_PROXY;
    delete process.env.TRUST_PROXY_CLOUDFLARE;
    delete process.env.CORS_ORIGIN;
    delete process.env.APK_RELEASE_DIR;
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  describe('CORS whitelist for Capacitor & Cloudflare', () => {
    it('allows Capacitor Android origins and exposes Content-Disposition', async () => {
      for (const origin of ['http://localhost', 'https://localhost', 'capacitor://localhost']) {
        const res = await request(app).get('/api/health').set('Origin', origin);
        expect(res.status).toBe(200);
        expect(res.headers['access-control-allow-origin']).toBe(origin);
        expect(res.headers['access-control-expose-headers']).toContain('Content-Disposition');
      }
    });

    it('allows configured Cloudflare domain in CORS_ORIGIN and rejects untrusted origin', async () => {
      process.env.CORS_ORIGIN = 'https://qgate.supplier.example';

      const allowedRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://qgate.supplier.example');
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers['access-control-allow-origin']).toBe('https://qgate.supplier.example');

      const blockedRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://evil-domain.example');
      expect(blockedRes.status).toBe(200);
      expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('Cloudflare proxy getClientIp', () => {
    it('ignores CF-Connecting-IP when TRUST_PROXY is disabled', () => {
      const req = {
        headers: {
          'cf-connecting-ip': '203.0.113.45',
          'x-forwarded-for': '203.0.113.99',
        },
        socket: { remoteAddress: '127.0.0.1' },
        app: { get: () => undefined },
      } as unknown as Request;

      expect(getClientIp(req)).toBe('127.0.0.1');
    });

    it('uses valid CF-Connecting-IP when TRUST_PROXY and TRUST_PROXY_CLOUDFLARE are active on loopback socket', () => {
      process.env.TRUST_PROXY = '1';
      process.env.TRUST_PROXY_CLOUDFLARE = 'true';
      const req = {
        headers: { 'cf-connecting-ip': '203.0.113.45' },
        ip: '127.0.0.1',
        socket: { remoteAddress: '::ffff:127.0.0.1' },
        app: { get: (k: string) => (k === 'trust proxy' ? 1 : undefined) },
      } as unknown as Request;

      expect(getClientIp(req)).toBe('203.0.113.45');
    });

    it('rejects malformed or untrusted-socket CF-Connecting-IP', () => {
      process.env.TRUST_PROXY = '1';
      process.env.TRUST_PROXY_CLOUDFLARE = 'true';

      const badHeaderReq = {
        headers: { 'cf-connecting-ip': 'invalid-ip-string' },
        ip: '198.51.100.20',
        socket: { remoteAddress: '127.0.0.1' },
        app: { get: (k: string) => (k === 'trust proxy' ? 1 : undefined) },
      } as unknown as Request;
      expect(getClientIp(badHeaderReq)).toBe('198.51.100.20');

      const publicSocketReq = {
        headers: { 'cf-connecting-ip': '10.0.0.1' },
        ip: '198.51.100.9',
        socket: { remoteAddress: '198.51.100.9' },
        app: { get: (k: string) => (k === 'trust proxy' ? 1 : undefined) },
      } as unknown as Request;
      expect(getClientIp(publicSocketReq)).toBe('198.51.100.9');
    });
  });

  describe('Mobile / Proxy detect-station lock prevention', () => {
    it('flags external proxy and Capacitor Android mobile requests to skip 127.0.0.1 auto-lock', async () => {
      const scanApp = express();
      scanApp.use(express.json());
      scanApp.use('/api/scan', scanRouter);

      (pool.query as ReturnType<typeof vi.fn>).mockResolvedValue({ rows: [] });

      await request(scanApp)
        .get('/api/scan/detect-station')
        .set('X-QGate-Client', 'capacitor-android');

      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining('FROM computers'),
        ['127.0.0.1', true]
      );

      (pool.query as ReturnType<typeof vi.fn>).mockClear();
      await request(scanApp)
        .get('/api/scan/detect-station')
        .set('CF-Ray', 'test-ray-id');

      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining('FROM computers'),
        ['127.0.0.1', true]
      );
    });
  });

  describe('APK release portal endpoints', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qgate-apk-test-'));
      process.env.APK_RELEASE_DIR = tmpDir;
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('returns available=false and 404 when no APK exists', async () => {
      const testApp = express();
      testApp.use('/api/app-release', appReleaseRouter);

      const latest = await request(testApp).get('/api/app-release/latest');
      expect(latest.status).toBe(200);
      expect(latest.body.available).toBe(false);
      expect(latest.body.release).toBeNull();

      const dl = await request(testApp).get('/api/app-release/apk');
      expect(dl.status).toBe(404);
    });

    it('serves valid APK metadata, binary download, QR SVG, and blocks traversal/evil origin', async () => {
      const testApp = express();
      testApp.use('/api/app-release', appReleaseRouter);

      const apkBytes = Buffer.from('PK\x03\x04dummy-android-apk-content');
      const apkPath = path.join(tmpDir, 'System-QGate-v1.2.3.apk');
      fs.writeFileSync(apkPath, apkBytes);

      const expectedHash = crypto.createHash('sha256').update(apkBytes).digest('hex');

      const latest = await request(testApp).get('/api/app-release/latest');
      expect(latest.status).toBe(200);
      expect(latest.body.available).toBe(true);
      expect(latest.body.release.filename).toBe('System-QGate-v1.2.3.apk');
      expect(latest.body.release.versionName).toBe('1.2.3');
      expect(latest.body.release.sha256).toBe(expectedHash);
      expect(latest.body.release.sizeBytes).toBe(apkBytes.length);

      const dl = await request(testApp).get('/api/app-release/apk');
      expect(dl.status).toBe(200);
      expect(dl.headers['content-type']).toContain('application/vnd.android.package-archive');
      expect(dl.headers['content-disposition']).toContain('System-QGate-v1.2.3.apk');
      expect(dl.headers['x-content-type-options']).toBe('nosniff');

      const badTraversal = await request(testApp).get('/api/app-release/apk?file=../../secret.apk');
      expect(badTraversal.status).toBe(400);

      const badExt = await request(testApp).get('/api/app-release/apk?file=release.json');
      expect(badExt.status).toBe(400);

      const evilQr = await request(testApp)
        .get('/api/app-release/qr?origin=https://evil.attacker.com')
        .set('Host', '192.168.1.10:3011');
      expect(evilQr.status).toBe(400);

      const goodQr = await request(testApp)
        .get('/api/app-release/qr?origin=http://192.168.1.10:3011')
        .set('Host', '192.168.1.10:3011');
      expect(goodQr.status).toBe(200);
      expect(goodQr.headers['content-type']).toContain('image/svg+xml');
      const svgText = Buffer.isBuffer(goodQr.body) ? goodQr.body.toString('utf8') : String(goodQr.text || '');
      expect(svgText).toContain('<svg');
    });
  });
});
