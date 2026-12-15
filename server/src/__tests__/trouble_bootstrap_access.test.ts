import { describe, it, expect, vi, beforeEach } from 'vitest';
import { accessPool, getAccessUser } from '../access/repository';
import { ensureTroubleBootstrap, resetTroubleBootstrapCache } from '../irq/troubleBootstrap';

describe('Trouble Registration Super Admin self-healing & bootstrap', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        resetTroubleBootstrapCache();
    });

    it('guarantees Super Admin receives trouble.registration menu and trouble permissions even if DB menu_registry lacks it', async () => {
        vi.spyOn(accessPool, 'query').mockResolvedValueOnce({
            rows: [
                {
                    id: 1,
                    username: 'admin',
                    email: 'admin@qgate.local',
                    name: 'System Administrator',
                    role: 'admin',
                    plant: 'KIIC',
                    role_id: 1,
                    role_name: 'Super Admin',
                    workstation_bound: false,
                    requires_employee_id: false,
                    must_change_password: false,
                    permissions: ['user.manage', 'role.manage'],
                    menus: [
                        {
                            key: 'dashboard',
                            label: 'Dashboard',
                            route: '/dashboard',
                            parent_key: null,
                            required_permission: 'dashboard.view',
                            selected: true,
                            has_children: false,
                        },
                    ],
                },
            ],
        } as never);

        const user = await getAccessUser(1);
        expect(user).not.toBeNull();
        expect(user!.permissions).toEqual(
            expect.arrayContaining([
                'trouble.view',
                'trouble.manage',
                'trouble.export',
                'server.config',
                'session.monitor',
                'api.studio',
                'sop.view',
            ])
        );
        expect(user!.menus.some((m) => m.key === 'trouble.registration' && m.route === '/trouble-registration')).toBe(
            true
        );
        expect(user!.menus.some((m) => m.key === 'app.server_config' && m.route === '/server-config')).toBe(true);
        expect(user!.menus.some((m) => m.key === 'sop.guide' && m.route === '/sop')).toBe(true);
    });

    it('idempotently creates trouble_registrations and seeds Super Admin / Leader / Supervisor / Admin QC when missing', async () => {
        const executedSql: string[] = [];
        const mockDb = {
            query: async (sql: string) => {
                executedSql.push(sql);
                if (sql.includes('to_regclass')) {
                    return {
                        rowCount: 1,
                        rows: [
                            {
                                trouble_tbl: null,
                                batch_tbl: 'inspection_batches',
                                menu_tbl: 'menu_registry',
                                perm_tbl: 'permissions',
                                role_tbl: 'roles',
                                role_menu_tbl: 'role_menus',
                                role_perm_tbl: 'role_permissions',
                            },
                        ],
                    };
                }
                if (sql.includes("WHERE key IN ('trouble.registration'")) {
                    return { rowCount: 0, rows: [] };
                }
                if (sql.includes('SELECT COUNT(*)::int AS cnt')) {
                    return { rowCount: 1, rows: [{ cnt: 0 }] };
                }
                return { rowCount: 1, rows: [] };
            },
        };

        await ensureTroubleBootstrap(mockDb);
        expect(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS trouble_registrations'))).toBe(true);
        expect(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS app_runtime_config'))).toBe(true);
        expect(executedSql.some((s) => s.includes("'app.server_config'"))).toBe(true);
        expect(executedSql.some((s) => s.includes("lower(r.name) = 'super admin'"))).toBe(true);
        expect(executedSql.some((s) => s.includes("('admin qc', 'supervisor', 'leader')"))).toBe(true);
    });

    it('strips server.config and app.server_config from non-Super-Admin users even if granted in DB', async () => {
        vi.spyOn(accessPool, 'query').mockResolvedValueOnce({
            rows: [
                {
                    id: 7,
                    username: 'qa.qc',
                    email: 'qa.qc@qa.local',
                    name: 'QA Admin QC',
                    role: 'admin',
                    plant: 'KIIC',
                    role_id: 2,
                    role_name: 'Admin QC',
                    workstation_bound: false,
                    requires_employee_id: false,
                    must_change_password: false,
                    permissions: ['master.manage', 'server.config', 'sop.view'],
                    menus: [
                        {
                            key: 'app.server_config',
                            label: 'Server & APK Config',
                            route: '/server-config',
                            parent_key: null,
                            required_permission: 'server.config',
                            selected: true,
                            has_children: false,
                        },
                        {
                            key: 'sop.guide',
                            label: 'Panduan & SOP',
                            route: '/sop',
                            parent_key: null,
                            required_permission: 'sop.view',
                            selected: true,
                            has_children: false,
                        },
                        {
                            key: 'master',
                            label: 'Data Master',
                            route: '/master',
                            parent_key: null,
                            required_permission: 'master.manage',
                            selected: true,
                            has_children: false,
                        },
                    ],
                },
            ],
        } as never);

        const user = await getAccessUser(7);
        expect(user).not.toBeNull();
        expect(user!.permissions).not.toContain('server.config');
        expect(user!.permissions).not.toContain('sop.view');
        expect(user!.menus.some((m) => m.key === 'app.server_config')).toBe(false);
        expect(user!.menus.some((m) => m.key === 'sop.guide')).toBe(false);
        expect(user!.menus.some((m) => m.key === 'master')).toBe(true);
    });
});
