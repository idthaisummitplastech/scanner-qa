import { vi } from 'vitest';
import { permissions } from '../../access/catalog';
// Transaction plumbing for legacy unit regressions. Business queries still use each test's pool.query mock.
// Real transaction, rollback, race and audit behavior is covered by access_administration.integration.test.ts.
export function transactionFixture(pool: {
    query: (...args: unknown[]) => Promise<unknown>;
}) {
    return vi.fn(async () => {
        let target: Record<string, unknown> = {};
        return {
            release: vi.fn(), query: async (sql: string, args: unknown[] = []) => {
                if(/^(BEGIN|COMMIT|ROLLBACK)/.test(sql) || sql.includes('pg_advisory_xact_lock') || sql.includes('INSERT INTO audit_logs'))
                    return { rows: [], rowCount: 0 };
                if(sql.includes('EXISTS(SELECT 1 FROM users u JOIN roles r'))
                    return { rows: [{ sa: true, manager: true }], rowCount: 1 };
                if(sql.startsWith('SELECT area_reference FROM role_area_scopes'))
                    return { rows: [], rowCount: 0 };
                if(sql.includes('FROM roles r WHERE r.id=')) {
                    const admin = Number(args[0]) === 1;
                    return { rows: [{ id: args[0], name: admin ? 'Super Admin' : 'Operator', is_active: true, is_system: admin, permissions: admin ? [...permissions] : ['scanner.use', 'scan_logs.view_own', 'inspection.create', 'inspection.view_own', 'inspection.edit_own'], area_scopes: [], workstation_bound: !admin, requires_employee_id: !admin }], rowCount: 1 };
                }
                if(sql.startsWith('SELECT 1 FROM computers'))
                    return { rows: [{}], rowCount: 1 };
                if(sql.startsWith('SELECT ip_address FROM computers'))
                    return { rows: [{ ip_address: target.ip_address }], rowCount: 1 };
                const result = await pool.query(sql, args) as {
                    rows: Record<string, unknown>[];
                    rowCount?: number;
                };
                if(sql.startsWith('SELECT id,username,email,name,role,role_id')) {
                    target = result.rows[0] || {};
                    if(result.rows[0])
                        result.rows[0] = { ...result.rows[0], role_id: result.rows[0].role_id || 4 };
                }
                return { ...result, rowCount: result.rowCount ?? result.rows.length };
            }
        };
    });
}
