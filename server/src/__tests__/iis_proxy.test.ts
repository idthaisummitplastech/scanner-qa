import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * IIS Proxy test: verifies TRUST_PROXY behavior.
 * - With TRUST_PROXY=1, req.ip comes from X-Forwarded-For (rightmost hop added by IIS).
 * - Without TRUST_PROXY, X-Forwarded-For is ignored and req.ip is the direct socket IP.
 */

describe('IIS Proxy: TRUST_PROXY behavior', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('with trust proxy enabled, req.ip should come from X-Forwarded-For', async () => {
    const app = express();
    app.set('trust proxy', 1); // 1 hop (IIS)

    app.get('/test-ip', (req, res) => {
      res.json({ ip: req.ip, xff: req.headers['x-forwarded-for'] });
    });

    const res = await request(app)
      .get('/test-ip')
      .set('X-Forwarded-For', '192.168.1.50');

    expect(res.body.ip).toBe('192.168.1.50');
    expect(res.body.xff).toBe('192.168.1.50');
  });

  it('with trust proxy disabled, req.ip should ignore X-Forwarded-For', async () => {
    const app = express();
    // trust proxy defaults to false

    app.get('/test-ip', (req, res) => {
      res.json({ ip: req.ip, xff: req.headers['x-forwarded-for'] });
    });

    const res = await request(app)
      .get('/test-ip')
      .set('X-Forwarded-For', '10.0.0.99');

    // req.ip should be the socket address (127.0.0.1 or ::1 in test), NOT the XFF value
    expect(res.body.ip).not.toBe('10.0.0.99');
    // XFF header is still present on the request object, but not used for req.ip
    expect(res.body.xff).toBe('10.0.0.99');
  });

  it('with trust proxy 1 hop and multiple XFF entries, req.ip takes the rightmost proxy-added entry', async () => {
    const app = express();
    app.set('trust proxy', 1);

    app.get('/test-ip', (req, res) => {
      res.json({ ip: req.ip });
    });

    // Client-supplied spoofed IP, then real client IP added by IIS
    const res = await request(app)
      .get('/test-ip')
      .set('X-Forwarded-For', '1.2.3.4, 192.168.1.50');

    // With trust proxy = 1, Express trusts 1 hop, so req.ip = the last external IP
    // The rightmost entry before the proxy (supertest) is 192.168.1.50
    expect(res.body.ip).toBe('192.168.1.50');
  });
});
