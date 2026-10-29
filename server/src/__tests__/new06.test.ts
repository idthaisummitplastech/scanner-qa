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

async function generateTestExcelBuffer(rows: any[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Users');
  sheet.addRow(['Full Name', 'Employee ID', 'Username', 'Role', 'Plant', 'Email', 'Assigned PC', 'Password']);
  for (const r of rows) {
    sheet.addRow(r);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('NEW-06: Bulk Import password complexity validation without hardcoded fallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (pool.query as any).mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT computer_code FROM computers')) {
        return { rows: [{ computer_code: 'PC-01' }] };
      }
      if (sql.includes('SELECT id FROM users WHERE username')) {
        return { rows: [] }; // No duplicates
      }
      if (sql.includes('INSERT INTO users')) {
        return { rows: [{ id: 101 }] };
      }
      return { rows: [] };
    });
  });

  it('FAIL BEFORE FIX: should reject empty and weak passwords per row while inserting valid row', async () => {
    const fileBuffer = await generateTestExcelBuffer([
      ['User Valid', 'EMP001', 'user_valid', 'operator', 'KIIC', '', 'PC-01', 'StrongPass#2026'],
      ['User Weak', 'EMP002', 'user_weak', 'operator', 'KIIC', '', 'PC-01', 'weakpass'],
      ['User Empty', 'EMP003', 'user_empty', 'operator', 'KIIC', '', 'PC-01', ''],
    ]);

    const res = await request(app)
      .post('/api/users/bulk-import')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', fileBuffer, 'users_test.xlsx');

    expect(res.status).toBe(200);
    // Before fix: inserted was 3 because weak/empty were given fallback or accepted
    expect(res.body.inserted).toBe(1);
    expect(res.body.errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Baris 3.*Password tidak memenuhi syarat/i),
        expect.stringMatching(/Baris 4.*Password wajib diisi/i),
      ])
    );
  });
});

