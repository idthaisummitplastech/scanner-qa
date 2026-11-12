vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../config';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
}));

import { pool } from '../db';
import logsRouter from '../routes/logs';

const app = express();
app.use(express.json());
app.use('/api/logs', logsRouter);

const adminToken = jwt.sign(
  { id: 1, username: 'admin', role: 'admin' },
  JWT_SECRET
);

const operatorWithPcToken = jwt.sign(
  { id: 10, username: 'op_line1', role: 'operator', assigned_computer_code: 'LINE-01' },
  JWT_SECRET
);

const operatorWithoutPcToken = jwt.sign(
  { id: 20, username: 'op_unassigned', role: 'operator', assigned_computer_code: null },
  JWT_SECRET
);

describe('Item 2: Operator logs workstation isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('FAIL BEFORE FIX: operator with assigned_computer_code trying ?computer_code=OTHER should have the param ignored and see only assigned PC', async () => {
    (pool.query as any).mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT assigned_computer_code FROM users')) {
        return { rows: [{ assigned_computer_code: 'LINE-01' }] };
      }
      if (sql.includes('COUNT(l.id)')) {
        return { rows: [{ total_count: '1' }] };
      }
      if (sql.includes('SELECT \n        l.id') || sql.includes('SELECT \r\n        l.id') || sql.includes('FROM scan_logs l')) {
        // Return whatever matched
        return {
          rows: [
            {
              id: 101,
              computer_code: 'LINE-01',
              barcode: 'BAR-001',
              status: 'MATCH',
              created_at: new Date().toISOString(),
            },
          ],
        };
      }
      if (sql.includes('COUNT(*) AS total_scans')) {
        return {
          rows: [
            {
              total_scans: '1',
              match_count: '1',
              not_found_count: '0',
              active_computers_today: '1',
            },
          ],
        };
      }
      return { rows: [] };
    });

    const res = await request(app)
      .get('/api/logs?computer_code=LINE-99')
      .set('Authorization', `Bearer ${operatorWithPcToken}`);

    expect(res.status).toBe(200);
    // Verify query to DB used LINE-01 instead of LINE-99
    const dbCalls = (pool.query as any).mock.calls;
    const filterQueryCall = dbCalls.find((call: any[]) =>
      typeof call[0] === 'string' && call[0].includes('FROM scan_logs l') && Array.isArray(call[1])
    );
    expect(filterQueryCall).toBeDefined();
    // Parameter passed to scan_logs query should be LINE-01, NOT LINE-99
    expect(filterQueryCall[1]).toContain('LINE-01');
    expect(filterQueryCall[1]).not.toContain('LINE-99');
  });

  it('FAIL BEFORE FIX: operator without assigned_computer_code should see empty logs array, NOT 403', async () => {
    (pool.query as any).mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT assigned_computer_code FROM users')) {
        return { rows: [{ assigned_computer_code: null }] };
      }
      return { rows: [] };
    });

    const res = await request(app)
      .get('/api/logs')
      .set('Authorization', `Bearer ${operatorWithoutPcToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const records = res.body.data || res.body.logs;
    expect(records).toEqual([]);
    expect(res.body.pagination.total_records).toBe(0);
  });

  it('FAIL BEFORE FIX: operator without assigned_computer_code attempting ?computer_code=LINE-02 still sees empty logs array', async () => {
    (pool.query as any).mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT assigned_computer_code FROM users')) {
        return { rows: [{ assigned_computer_code: null }] };
      }
      return { rows: [] };
    });

    const res = await request(app)
      .get('/api/logs?computer_code=LINE-02')
      .set('Authorization', `Bearer ${operatorWithoutPcToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const records = res.body.data || res.body.logs;
    expect(records).toEqual([]);
    expect(res.body.pagination.total_records).toBe(0);
  });

  it('admin can view all logs without restriction', async () => {
    (pool.query as any).mockImplementation(async (sql: string) => {
      if (sql.includes('COUNT(l.id)') || sql.includes('total_count')) {
        return { rows: [{ total_count: '2' }] };
      }
      if (sql.includes('COUNT(*) AS total_scans')) {
        return {
          rows: [
            {
              total_scans: '2',
              match_count: '2',
              not_found_count: '0',
              active_computers_today: '1',
            },
          ],
        };
      }
      if (sql.includes('FROM scan_logs l')) {
        return {
          rows: [
            { id: 1, computer_code: 'LINE-01', barcode: 'B1' },
            { id: 2, computer_code: 'LINE-02', barcode: 'B2' },
          ],
        };
      }
      return { rows: [] };
    });

    const res = await request(app)
      .get('/api/logs')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const records = res.body.data || res.body.logs;
    expect(records.length).toBe(2);
  });

  it('FAIL BEFORE FIX: export by operator without assigned_computer_code returns empty excel without 403', async () => {
    (pool.query as any).mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT assigned_computer_code FROM users')) {
        return { rows: [{ assigned_computer_code: null }] };
      }
      return { rows: [] };
    });

    const res = await request(app)
      .get('/api/logs/export')
      .set('Authorization', `Bearer ${operatorWithoutPcToken}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
  });
});
