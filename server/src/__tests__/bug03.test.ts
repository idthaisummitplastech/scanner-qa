vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';

// Mock DB pool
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

// Inject admin session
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

describe('BUG-03: Excel export crash when computer_code contains colon (:)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should successfully export Excel when computer_code contains colons without crashing', async () => {
    (pool.query as any).mockResolvedValueOnce({
      rows: [
        {
          id: 1,
          computer_code: 'LINE:01:CELL:A',
          computer_name: 'Station 1: Finishing',
          barcode: 'BARCODE-01',
          status: 'MATCH',
          videos_count: 1,
          ip_address: '10.0.0.1',
          user_agent: 'TestAgent',
          created_at: new Date().toISOString(),
          part_name: 'Part A',
        },
      ],
    });

    const res = await request(app)
      .get('/api/logs/export?computer_code=LINE:01:CELL:A')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((response, callback) => {
        response.setEncoding('binary');
        let data = '';
        response.on('data', (chunk) => {
          data += chunk;
        });
        response.on('end', () => {
          callback(null, Buffer.from(data, 'binary'));
        });
      });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml.sheet');

    // Parse the generated excel workbook to verify sheet name has no colons
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body);

    const sheet = workbook.worksheets[0];
    expect(sheet).toBeDefined();
    // Excel sheet name must not contain ':'
    expect(sheet.name).not.toContain(':');
    expect(sheet.name).toBe('LINE_01_CELL_A');
  });
});
