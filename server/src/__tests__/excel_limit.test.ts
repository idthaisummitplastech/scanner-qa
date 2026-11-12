vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import { JWT_SECRET } from '../config';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
}));

import { pool } from '../db';
import usersRouter from '../routes/users';

const adminToken = jwt.sign(
  { id: 1, username: 'admin', role: 'admin', email: 'admin@qgate.local' },
  JWT_SECRET
);

const app = express();
app.use(express.json());
app.use('/api/users', usersRouter);

async function generateLargeExcelBuffer(rowCount: number): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Users');
  sheet.addRow(['Full Name', 'Employee ID', 'Username', 'Role', 'Plant', 'Email', 'Assigned PC', 'Password']);
  for (let i = 1; i <= rowCount; i++) {
    sheet.addRow([`User ${i}`, `EMP${i}`, `user_${i}`, 'operator', 'KIIC', '', 'PC-01', 'StrongPass#2026']);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('Retired Excel format is rejected regardless of row count', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (pool.query as any).mockResolvedValue({ rows: [] });
  });

  it('rejects large legacy uploads with migration guidance', async () => {
    // 2,001 data rows + 1 header = 2,002 rows
    const largeBuffer = await generateLargeExcelBuffer(2001);

    const res = await request(app)
      .post('/api/users/bulk-import')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', largeBuffer, 'large_users.xlsx');

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('template_migration_required');
  }, 30000);

  it('rejects small legacy uploads without processing passwords', async () => {
    const validBuffer = await generateLargeExcelBuffer(3);

    const res = await request(app)
      .post('/api/users/bulk-import')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', validBuffer, 'valid_users.xlsx');

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    expect(pool.query).not.toHaveBeenCalled();
  });
});
