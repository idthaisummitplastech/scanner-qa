vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import jwt from 'jsonwebtoken';

// Mock pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
  UPLOAD_DIR: 'test-uploads',
}));

import logsRouter from '../routes/logs';
import { pool } from '../db';
import { JWT_SECRET } from '../config';

const app = express();
app.use(express.json());

// Inject fake user via middleware
app.use((req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const decoded: any = jwt.verify(authHeader.split(' ')[1], JWT_SECRET);
      (req as any).user = decoded;
    } catch { /* ignore */ }
  }
  next();
});
app.use('/api/logs', logsRouter);

const adminToken = jwt.sign(
  { id: 1, username: 'admin', role: 'admin', name: 'Admin' },
  JWT_SECRET,
  { expiresIn: '1h' }
);

describe('BUG-04: Logs export truncation and inaccurate total count', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should allow limit up to 10000 when export=true query param is set', async () => {
    // Generate 150 mock rows to prove we get more than 100
    const mockRows = Array.from({ length: 150 }, (_, i) => ({
      id: i + 1,
      computer_code: 'WS-01',
      computer_name: 'Station 1',
      barcode: `BARCODE-${i}`,
      status: 'MATCH',
      videos_count: 1,
      ip_address: '192.168.1.1',
      created_at: new Date().toISOString(),
      part_name: `Part ${i}`,
      folder_id: 1,
    }));

    // Mock count query
    (pool.query as any).mockResolvedValueOnce({
      rows: [{ total_count: '150' }],
    });

    // Mock data query - should return all 150 since limit is now uncapped for export
    (pool.query as any).mockResolvedValueOnce({
      rows: mockRows,
    });

    // Mock stats query
    (pool.query as any).mockResolvedValueOnce({
      rows: [{ total_all: '150', today_scans: '150', match_scans: '150', not_found_scans: '0' }],
    });

    const res = await request(app)
      .get('/api/logs?page=1&limit=10000&export=true')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.pagination.total_records).toBe(150);

    // Verify the SQL data query was called with a LIMIT > 100
    const dataCalls = (pool.query as any).mock.calls;
    // The data query is the second call (index 1)
    const dataQuerySql = dataCalls[1][0] as string;
    // Extract the LIMIT value from the SQL
    const limitMatch = dataQuerySql.match(/LIMIT\s+(\d+)/i);
    expect(limitMatch).not.toBeNull();
    const extractedLimit = parseInt(limitMatch![1], 10);
    expect(extractedLimit).toBeGreaterThan(100);
  });

  it('should cap limit at 100 for normal (non-export) requests', async () => {
    // Mock count query
    (pool.query as any).mockResolvedValueOnce({
      rows: [{ total_count: '500' }],
    });

    // Mock data query
    (pool.query as any).mockResolvedValueOnce({
      rows: [],
    });

    // Mock stats query
    (pool.query as any).mockResolvedValueOnce({
      rows: [{ total_all: '500', today_scans: '100', match_scans: '400', not_found_scans: '100' }],
    });

    const res = await request(app)
      .get('/api/logs?page=1&limit=500')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.pagination.limit).toBeLessThanOrEqual(100);

    // Verify SQL LIMIT is capped at 100
    const dataCalls = (pool.query as any).mock.calls;
    const dataQuerySql = dataCalls[1][0] as string;
    const limitMatch = dataQuerySql.match(/LIMIT\s+(\d+)/i);
    expect(limitMatch).not.toBeNull();
    const extractedLimit = parseInt(limitMatch![1], 10);
    expect(extractedLimit).toBeLessThanOrEqual(100);
  });

  it('should return pagination.total_records reflecting actual total regardless of limit', async () => {
    // Mock count query returning 5000 total
    (pool.query as any).mockResolvedValueOnce({
      rows: [{ total_count: '5000' }],
    });

    // Mock data query returning only the page worth
    (pool.query as any).mockResolvedValueOnce({
      rows: Array.from({ length: 25 }, (_, i) => ({
        id: i + 1, computer_code: 'WS-01', computer_name: 'Station 1',
        barcode: `B-${i}`, status: 'MATCH', videos_count: 1,
        ip_address: '10.0.0.1', created_at: new Date().toISOString(),
        part_name: null, folder_id: null,
      })),
    });

    // Mock stats
    (pool.query as any).mockResolvedValueOnce({
      rows: [{ total_all: '5000', today_scans: '100', match_scans: '4000', not_found_scans: '1000' }],
    });

    const res = await request(app)
      .get('/api/logs?page=1&limit=25')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.pagination.total_records).toBe(5000);
    expect(res.body.data.length).toBe(25);
  });
});
