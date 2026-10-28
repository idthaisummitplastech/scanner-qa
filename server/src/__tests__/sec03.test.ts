import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
  UPLOAD_DIR: '/tmp/test-uploads',
}));

import { pool } from '../db';
import scanRouter, { getClientIp, normalizeIp } from '../routes/scan';

const app = express();
app.use(express.json());
app.use('/api/scan', scanRouter);

describe('SEC-03: Workstation IP spoofing and unauthenticated overwrite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.TRUST_PROXY;
  });

  it('Test (a): fake X-Forwarded-For must NOT change IP when TRUST_PROXY is inactive', () => {
    delete process.env.TRUST_PROXY;
    const mockReq = {
      headers: { 'x-forwarded-for': '203.0.113.195, 10.0.0.1' },
      socket: { remoteAddress: '127.0.0.1' },
      app: { get: () => undefined },
    } as any;

    const ip = getClientIp(mockReq);
    // When trust proxy is inactive (default), fake X-Forwarded-For must be ignored!
    expect(ip).toBe('127.0.0.1');
  });

  it('Test (a-2): X-Forwarded-For is respected when TRUST_PROXY is active', () => {
    process.env.TRUST_PROXY = 'true';
    const mockReq = {
      headers: { 'x-forwarded-for': '203.0.113.195' },
      ip: '203.0.113.195',
      socket: { remoteAddress: '10.0.0.1' },
      app: { get: (k: string) => (k === 'trust proxy' ? true : undefined) },
    } as any;

    const ip = getClientIp(mockReq);
    expect(ip).toBe('203.0.113.195');
  });

  it('Test (a-3): IPv6-mapped IPv4 is properly normalized to IPv4', () => {
    expect(normalizeIp('::ffff:192.168.10.25')).toBe('192.168.10.25');
    expect(normalizeIp('::1')).toBe('127.0.0.1');
    expect(normalizeIp('10.0.0.5')).toBe('10.0.0.5');
  });

  it('Test (b): scan from another IP must NOT overwrite existing ip_address in DO UPDATE', async () => {
    (pool.query as any).mockResolvedValue({ rows: [] });

    await request(app)
      .post('/api/scan')
      .send({
        barcode: 'BARCODE-001',
        computer_code: 'LINE-01',
        computer_name: 'Line 1 Workstation',
      });

    // Check the SQL query sent to pool.query for computer registration/update
    const computerUpsertCall = (pool.query as any).mock.calls.find((call: any[]) =>
      typeof call[0] === 'string' && call[0].includes('INSERT INTO computers')
    );

    expect(computerUpsertCall).toBeDefined();
    const sqlText = computerUpsertCall[0];
    // Must NOT update ip_address on conflict!
    expect(sqlText).not.toMatch(/ip_address\s*=\s*EXCLUDED\.ip_address/i);
  });

  it('Test (c): public register-computer must NOT overwrite admin-configured IP or name', async () => {
    (pool.query as any).mockResolvedValue({ rows: [] });

    await request(app)
      .post('/api/scan/register-computer')
      .send({
        computer_code: 'LINE-01',
        name: 'Hacked Workstation Name',
        location: 'Hacked Location',
      });

    const registerCall = (pool.query as any).mock.calls.find((call: any[]) =>
      typeof call[0] === 'string' && call[0].includes('INSERT INTO computers')
    );

    expect(registerCall).toBeDefined();
    const sqlText = registerCall[0];
    
    // Must protect existing ip_address using COALESCE
    expect(sqlText).toMatch(/ip_address\s*=\s*COALESCE\s*\(\s*computers\.ip_address\s*,\s*EXCLUDED\.ip_address\s*\)/i);

    // Must protect existing admin-configured name
    expect(sqlText).not.toMatch(/name\s*=\s*EXCLUDED\.name/i);
    expect(sqlText).toMatch(/WHEN[\s\S]*computers\.name[\s\S]*THEN EXCLUDED\.name/i);
  });
});
