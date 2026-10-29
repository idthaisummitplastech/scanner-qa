import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
}));

import { pool } from '../db';
import scanRouter from '../routes/scan';

const app = express();
app.set('trust proxy', true);
app.use(express.json());
app.use('/api/scan', scanRouter);

describe('Item 9: Rate limiting on station detection and registration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (pool.query as any).mockResolvedValue({ rows: [] });
  });

  it('should return 429 after 30 requests to /api/scan/detect-station', async () => {
    // Send 30 requests from IP 192.168.1.100
    for (let i = 0; i < 30; i++) {
      const res = await request(app)
        .get('/api/scan/detect-station')
        .set('X-Forwarded-For', '192.168.1.100');
      expect(res.status).toBe(200);
    }

    // 31st request should be rate-limited (HTTP 429)
    const res31 = await request(app)
      .get('/api/scan/detect-station')
      .set('X-Forwarded-For', '192.168.1.100');

    expect(res31.status).toBe(429);
    expect(res31.body.success).toBe(false);
  });

  it('should return 429 after 30 requests to /api/scan/register-computer', async () => {
    // Send 30 requests from IP 192.168.1.101
    for (let i = 0; i < 30; i++) {
      const res = await request(app)
        .post('/api/scan/register-computer')
        .set('X-Forwarded-For', '192.168.1.101')
        .send({ computer_code: 'LINE-01', name: 'Line 1 Workstation' });
      expect(res.status).toBe(200);
    }

    // 31st request should be rate-limited (HTTP 429)
    const res31 = await request(app)
      .post('/api/scan/register-computer')
      .set('X-Forwarded-For', '192.168.1.101')
      .send({ computer_code: 'LINE-01', name: 'Line 1 Workstation' });

    expect(res31.status).toBe(429);
    expect(res31.body.success).toBe(false);
  });
});
