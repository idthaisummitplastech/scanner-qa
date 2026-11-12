vi.mock('../access/repository', async () => ({getAccessUser: vi.fn((await import('./fixtures/access')).legacyAccessUser), getRolePolicy: vi.fn((await import('./fixtures/access')).legacyRolePolicy), getTargetPermissions: vi.fn((await import('./fixtures/access')).legacyTargetPermissions)}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';

// Mock DB pool
vi.mock('../db', () => ({
  pool: {
    query: vi.fn(),
  },
  UPLOAD_DIR: '/tmp/test-uploads',
}));

import { pool } from '../db';
import computersRouter from '../routes/computers';

const JWT_SECRET = process.env.JWT_SECRET || 'system-qgate-enterprise-super-secret-key-2026-secure';
const adminToken = jwt.sign(
  { id: 1, username: 'admin', role: 'admin', email: 'admin@qgate.local' },
  JWT_SECRET
);

const app = express();
app.use(express.json());
app.use('/api/computers', computersRouter);

describe('BUG-01: Update workstation ip_address nullability and undefined handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should allow clearing ip_address to NULL when explicitly sent as null or empty string', async () => {
    (pool.query as any).mockResolvedValueOnce({
      rows: [
        {
          computer_code: 'PC-01',
          name: 'Workstation 1',
          location: 'Line 1',
          ip_address: null,
          is_active: true,
        },
      ],
    });

    await request(app)
      .put('/api/computers/PC-01')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ip_address: null,
      });

    const updateCall = (pool.query as any).mock.calls[0];
    expect(updateCall).toBeDefined();
    const [sqlText] = updateCall;

    // The query must NOT be the old broken query that skips update when param is null:
    // Old: CASE WHEN $3::text IS NOT NULL THEN $3 ELSE ip_address END
    expect(sqlText).not.toMatch(/CASE\s+WHEN\s+\$3::text\s+IS\s+NOT\s+NULL/i);

    // The SQL must be capable of setting NULL when provided (e.g. checking boolean isIpProvided)
    expect(sqlText).toMatch(/CASE\s+WHEN\s+\$\d+::boolean\s+THEN/i);
  });

  it('should leave ip_address unchanged when field is undefined (omitted)', async () => {
    (pool.query as any).mockResolvedValueOnce({
      rows: [
        {
          computer_code: 'PC-01',
          name: 'Renamed Workstation',
          location: 'Line 1',
          ip_address: '192.168.1.100',
          is_active: true,
        },
      ],
    });

    await request(app)
      .put('/api/computers/PC-01')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Renamed Workstation',
      });

    const updateCall = (pool.query as any).mock.calls[0];
    expect(updateCall).toBeDefined();
    const [sqlText, params] = updateCall;

    // When ip_address is omitted, isIpProvided flag should be false
    // so the ELSE branch preserves existing ip_address
    const isIpProvidedParamIndex = sqlText.match(/CASE\s+WHEN\s+\$(\d+)::boolean/i)?.[1];
    if (isIpProvidedParamIndex) {
      expect(params[parseInt(isIpProvidedParamIndex, 10) - 1]).toBe(false);
    }
  });
});
