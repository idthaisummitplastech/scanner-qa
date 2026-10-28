import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
  UPLOAD_DIR: 'test-uploads',
}));

import scanRouter from '../routes/scan';
import { pool } from '../db';

const app = express();
app.use(express.json());
app.use('/api/scan', scanRouter);

describe('BUG-06: Unbounded string length validation on barcode and computer_code', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should reject barcode exceeding 100 characters with 400 Bad Request', async () => {
    const longBarcode = 'A'.repeat(101);

    const res = await request(app)
      .post('/api/scan')
      .send({
        barcode: longBarcode,
        computer_code: 'WS-01',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/barcode.*exceed.*100/i);
    // Ensure database was not queried with oversized input
    expect((pool.query as any).mock.calls.length).toBe(0);
  });

  it('should reject computer_code exceeding 50 characters with 400 Bad Request', async () => {
    const longCompCode = 'C'.repeat(51);

    const res = await request(app)
      .post('/api/scan')
      .send({
        barcode: 'VALID-BARCODE-123',
        computer_code: longCompCode,
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/workstation code.*exceed.*50/i);
    expect((pool.query as any).mock.calls.length).toBe(0);
  });

  it('should reject computer_code exceeding 50 characters on /register-computer', async () => {
    const longCompCode = 'C'.repeat(51);

    const res = await request(app)
      .post('/api/scan/register-computer')
      .send({
        computer_code: longCompCode,
        name: 'My Station',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/workstation code.*exceed.*50/i);
    expect((pool.query as any).mock.calls.length).toBe(0);
  });
});
