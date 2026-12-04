import { describe, it, expect, vi } from 'vitest';
import type { Pool } from 'pg';
import { initDb } from '../db';

describe('initDb idempotency when restored schema already exists', () => {
  it('skips all CREATE/ALTER/DROP DDL when tables, columns, and indexes already exist', async () => {
    const executedSql: string[] = [];

    const mockClient = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        executedSql.push(normalized);

        if (normalized.startsWith('SELECT current_database()')) {
          return { rows: [{ db_name: 'system_qgate_dev', db_user: 'sydit' }], rowCount: 1 };
        }
        if (normalized.startsWith('SELECT to_regclass(')) {
          return { rows: [{ tbl: String(params?.[0] || 'tbl') }], rowCount: 1 };
        }
        if (normalized.startsWith('SELECT column_name FROM information_schema.columns')) {
          const table = String(params?.[0] || '');
          const cols: Record<string, string[]> = {
            users: ['employee_id', 'assigned_computer_code', 'plant', 'must_change_password'],
            barcode_folders: ['plant'],
            folder_videos: ['media_type', 'display_duration_seconds', 'sort_order'],
          };
          return {
            rows: (cols[table] || []).map((column_name) => ({ column_name })),
            rowCount: (cols[table] || []).length,
          };
        }
        if (normalized.startsWith('SELECT 1 FROM pg_indexes')) {
          return { rows: [{ '?column?': 1 }], rowCount: 1 };
        }
        if (normalized.startsWith('SELECT 1 FROM pg_constraint')) {
          return { rows: [], rowCount: 0 };
        }
        if (normalized.startsWith("SELECT id FROM users WHERE username = 'admin'")) {
          return { rows: [{ id: 1 }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }),
      release: vi.fn(),
    };

    const mockPool = {
      connect: vi.fn(async () => mockClient),
    } as unknown as Pool;

    await initDb(mockPool);

    const ddlStatements = executedSql.filter((s) =>
      /^(CREATE|ALTER|DROP)\s/i.test(s),
    );
    expect(ddlStatements).toEqual([]);
    expect(executedSql).toContain('COMMIT');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('executes DDL only for genuinely missing columns and indexes', async () => {
    const executedSql: string[] = [];

    const mockClient = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        executedSql.push(normalized);

        if (normalized.startsWith('SELECT current_database()')) {
          return { rows: [{ db_name: 'system_qgate_dev', db_user: 'sydit' }], rowCount: 1 };
        }
        if (normalized.startsWith('SELECT to_regclass(')) {
          return { rows: [{ tbl: String(params?.[0] || 'tbl') }], rowCount: 1 };
        }
        if (normalized.startsWith('SELECT column_name FROM information_schema.columns')) {
          const table = String(params?.[0] || '');
          if (table === 'users') {
            return {
              rows: [{ column_name: 'employee_id' }, { column_name: 'assigned_computer_code' }],
              rowCount: 2,
            };
          }
          return { rows: [{ column_name: 'plant' }, { column_name: 'media_type' }, { column_name: 'display_duration_seconds' }, { column_name: 'sort_order' }], rowCount: 4 };
        }
        if (normalized.startsWith('SELECT 1 FROM pg_indexes')) {
          return { rows: params?.[0] === 'idx_users_employee_id' ? [] : [{ '?column?': 1 }], rowCount: params?.[0] === 'idx_users_employee_id' ? 0 : 1 };
        }
        if (normalized.startsWith('SELECT 1 FROM pg_constraint')) {
          return { rows: [], rowCount: 0 };
        }
        if (normalized.startsWith("SELECT id FROM users WHERE username = 'admin'")) {
          return { rows: [{ id: 1 }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }),
      release: vi.fn(),
    };

    const mockPool = {
      connect: vi.fn(async () => mockClient),
    } as unknown as Pool;

    await initDb(mockPool);

    const ddlStatements = executedSql.filter((s) =>
      /^(CREATE|ALTER|DROP)\s/i.test(s),
    );
    expect(ddlStatements).toHaveLength(3);
    expect(ddlStatements.some((s) => s.includes('ADD COLUMN IF NOT EXISTS plant'))).toBe(true);
    expect(ddlStatements.some((s) => s.includes('ADD COLUMN IF NOT EXISTS must_change_password'))).toBe(true);
    expect(ddlStatements.some((s) => s.includes('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_id'))).toBe(true);
  });
});
