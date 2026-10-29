import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { app } from '../index';

describe('NEW-02: CORS origin whitelist validation', () => {
  it('should allow requests from whitelisted origin and include Access-Control-Allow-Origin', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:3010');

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3010');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('should allow requests with no Origin header (same-origin, curl, server-to-server)', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('online');
  });

  it('FAIL BEFORE FIX: should NOT send Access-Control-Allow-Origin header to untrusted origin', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'http://evil-attacker-site.com');

    expect(res.status).toBe(200);
    // Before fix, origin: true reflected http://evil-attacker-site.com
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
