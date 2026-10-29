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

describe('Item 10: Excel bulk-import 2,000 row limit and diskStorage memory protection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (pool.query as any).mockResolvedValue({ rows: [] });
  });

  it('should reject Excel with more than 2,000 data rows with HTTP 400 Bad Request', async () => {
    // 2,001 data rows + 1 header = 2,002 rows
    const largeBuffer = await generateLargeExcelBuffer(2001);

    const res = await request(app)
      .post('/api/users/bulk-import')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', largeBuffer, 'large_users.xlsx');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/melebihi batas maksimum 2\.000 baris/i);
  }, 30000);

  it('should accept and process Excel with <= 2,000 data rows', async () => {
    const validBuffer = await generateLargeExcelBuffer(3);

    const res = await request(app)
      .post('/api/users/bulk-import')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', validBuffer, 'valid_users.xlsx');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.inserted).toBe(3);
  });
});
