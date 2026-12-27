import { Pool } from 'pg';
import { DATABASE_URL } from '../config';
import { visibleMenus } from './menus';
import {
    getCachedAccessUser,
    setCachedAccessUser,
} from './cache';
import {
    attachPoolErrorHandler,
    buildResilientPoolConfig,
    resolvePoolMax,
} from '../utils/dbResilience';

// Kept separate from business repositories so auth reads have an explicit mock boundary.
export const accessPool = new Pool(
    buildResilientPoolConfig({
        connectionString: DATABASE_URL,
        max: resolvePoolMax('DB_ACCESS_POOL_MAX', 15, 5, 50),
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
        lockTimeoutMs: 5000,
        statementTimeoutMs: 15000,
        idleInTransactionTimeoutMs: 15000,
        applicationName: 'qgate-auth',
    })
);
attachPoolErrorHandler(accessPool, 'access');

function cloneAccessUser(u: AccessUser | null): AccessUser | null {
    if (!u) return null;
    return {
        ...u,
        permissions: [...u.permissions],
        menus: u.menus.map((m) => ({ ...m })),
    };
}
export interface AccessMenu {
    key: string;
    label: string;
    route: string;
    parent_key?: string | null;
}
export interface AccessUser {
    id: number;
    username: string;
    email: string;
    name: string;
    role: 'admin' | 'operator';
    employee_id?: string;
    plant?: string;
    assigned_computer_code?: string;
    must_change_password?: boolean;
    mfa_enabled?: boolean;
    role_id: number;
    role_name: string;
    workstation_bound: boolean;
    requires_employee_id: boolean;
    permissions: string[];
    menus: AccessMenu[];
    landing_route: string;
}
export async function getAccessUser(id: number, database: Pick<Pool, 'query'> = accessPool): Promise<AccessUser | null> {
    const useCache = database === accessPool && process.env.NODE_ENV !== 'test';
    if (useCache) {
        const cached = getCachedAccessUser<AccessUser>(id);
        if (cached.hit) {
            return cloneAccessUser(cached.value);
        }
    }
    const result = await database.query(`SELECT u.id,u.username,u.email,u.name,u.role,u.employee_id,u.plant,u.assigned_computer_code,
   u.must_change_password,u.mfa_enabled,u.role_id,r.name AS role_name,r.workstation_bound,r.requires_employee_id,
   COALESCE((SELECT json_agg(p.key ORDER BY p.key) FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=r.id),'[]') AS permissions,
   COALESCE((SELECT json_agg(json_build_object('key',m.key,'label',m.label,'route',m.route,'parent_key',m.parent_key,'required_permission',m.required_permission,
      'selected',EXISTS(SELECT 1 FROM role_menus rm WHERE rm.role_id=r.id AND rm.menu_key=m.key),
      'has_children',EXISTS(SELECT 1 FROM menu_registry child WHERE child.parent_key=m.key AND child.is_active)) ORDER BY m.sort_order,m.key)
    FROM menu_registry m WHERE m.is_active AND m.is_available),'[]') AS menus
   FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1 AND u.is_active AND r.is_active`, [id]);
    const user = result.rows[0];
    if (!user) {
        if (useCache) {
            setCachedAccessUser<AccessUser>(id, null, 2000);
        }
        return null;
    }
    const perms: string[] = Array.isArray(user.permissions) ? user.permissions : [];
    // Super Admin, Admin, and Supervisor manage/monitor both KIIC and GIIC;
    // Operators stay strictly scoped to their assigned plant (KIIC, GIIC, or CUSTOMER).
    const isMultiPlantManager =
        !user.workstation_bound &&
        (perms.includes('role.manage') ||
            perms.includes('user.manage') ||
            perms.includes('master.manage') ||
            perms.includes('inspection.approve') ||
            perms.includes('inspection.view_all') ||
            perms.includes('inspection_dashboard.view') ||
            perms.includes('dashboard.view'));
    const userPlant = typeof user.plant === 'string' && user.plant.trim() ? user.plant.trim().toUpperCase() : 'KIIC';
    const rawMenus = Array.isArray(user.menus) ? user.menus : [];
    const plantScopedCatalog = isMultiPlantManager
        ? rawMenus
        : rawMenus.filter((menu: { key?: string }) => {
              const key = menu.key || '';
              if (key.endsWith('.kiic')) return userPlant === 'KIIC';
              if (key.endsWith('.giic')) return userPlant === 'GIIC';
              return true;
          });
    user.menus = visibleMenus(plantScopedCatalog, user.permissions);
    // Guarantee Super Admin always keeps Trouble Registration, Phase 3 Quality & APK Server Config menus/permissions
    const roleLower = typeof user.role_name === 'string' ? user.role_name.trim().toLowerCase() : '';
    const isOperatorRole = user.workstation_bound || roleLower.includes('operator');
    if (roleLower === 'super admin') {
        const currentPerms = Array.isArray(user.permissions) ? user.permissions : [];
        for (const reqPerm of [
            'trouble.view',
            'trouble.manage',
            'trouble.export',
            'reoccurrence.view',
            'reoccurrence.export',
            'inspection.temp_action',
            'cars.view',
            'cars.manage',
            'cars.template',
            'session.monitor',
            'api.studio',
            'server.config',
            'sop.view',
            'scrap.create',
            'scrap.view',
            'scrap.edit',
            'scrap.delete',
            'scrap.export',
            'qgate_chain.view',
            'qgate_chain.create',
            'qgate_chain.edit',
            'qgate_chain.delete',
            'qgate_chain.export',
        ]) {
            if (!currentPerms.includes(reqPerm)) currentPerms.push(reqPerm);
        }
        user.permissions = currentPerms;
        const requiredSuperMenus: AccessMenu[] = [
            { key: 'trouble.registration', label: 'Trouble Registration', route: '/trouble-registration', parent_key: null },
            { key: 'reoccurrence.monitor', label: 'Re-Occurrence Problem', route: '/reoccurrence', parent_key: null },
            { key: 'cars.module', label: 'CARS & Shorting Reports', route: '/cars', parent_key: null },
            { key: 'qgate_chain.module', label: 'Alur Q-Gate Chain', route: '/qgate-chain', parent_key: null },
            { key: 'scrap.module', label: 'Laporan Scrap', route: '/scrap', parent_key: null },
            { key: 'active.users', label: 'Monitoring User Aktif', route: '/active-users', parent_key: null },
            { key: 'api.studio', label: 'API Studio (IT)', route: '/api-studio', parent_key: null },
            { key: 'app.server_config', label: 'Server & APK Config', route: '/server-config', parent_key: null },
            { key: 'sop.guide', label: 'Panduan & SOP', route: '/sop', parent_key: null },
        ];
        for (const reqMenu of requiredSuperMenus) {
            if (!user.menus.some((m: AccessMenu) => m.key === reqMenu.key)) {
                user.menus.push(reqMenu);
            }
        }
    } else {
        user.permissions = (Array.isArray(user.permissions) ? user.permissions : []).filter(
            (p: string) =>
                p !== 'server.config' &&
                p !== 'sop.view' &&
                (!isOperatorRole ||
                    ![
                        'reoccurrence.view',
                        'reoccurrence.export',
                        'inspection.temp_action',
                        'cars.view',
                        'cars.manage',
                        'cars.template',
                        'scrap.view',
                        'scrap.edit',
                        'scrap.delete',
                        'scrap.export',
                        'scrap.manage',
                        'qgate_chain.view',
                        'qgate_chain.create',
                        'qgate_chain.edit',
                        'qgate_chain.delete',
                        'qgate_chain.export',
                    ].includes(p))
        );
        user.menus = user.menus.filter(
            (m: AccessMenu) =>
                m.key !== 'app.server_config' &&
                m.key !== 'sop.guide' &&
                (!isOperatorRole || !['reoccurrence.monitor', 'cars.module', 'qgate_chain.module'].includes(m.key))
        );
    }
    const parentKeys = new Set(user.menus.map((menu: AccessMenu) => menu.parent_key).filter(Boolean));
    user.landing_route = user.must_change_password ? '/profile' : user.menus.find((menu: AccessMenu) => !parentKeys.has(menu.key))?.route || '/profile';
    if (useCache) {
        setCachedAccessUser<AccessUser>(id, cloneAccessUser(user));
    }
    return user;
}
export interface RolePolicy {
    id: number;
    workstation_bound: boolean;
    requires_employee_id: boolean;
    permissions: string[];
    workstation_valid: boolean;
}
export async function getTargetPermissions(id: number): Promise<string[]> {
    const result = await accessPool.query(`SELECT COALESCE((SELECT json_agg(p.key)
      FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id
      WHERE rp.role_id=u.role_id),'[]') AS permissions FROM users u WHERE u.id=$1`, [id]);
    return result.rows[0]?.permissions || [];
}
export async function getRolePolicy(selector: {
    legacy?: 'admin' | 'operator';
    id?: number;
    workstation?: string | null;
}): Promise<RolePolicy | null> {
    const result = await accessPool.query(`SELECT r.id,r.workstation_bound,r.requires_employee_id,
 EXISTS(SELECT 1 FROM computers c WHERE c.computer_code=$3 AND c.is_active) workstation_valid,
 COALESCE((SELECT json_agg(p.key) FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=r.id),'[]') permissions
 FROM roles r WHERE r.is_active AND (( $1::integer IS NOT NULL AND r.id=$1) OR ($1::integer IS NULL AND r.is_system AND r.name=CASE $2::text WHEN 'admin' THEN 'Super Admin' WHEN 'operator' THEN 'Operator' END))`, [selector.id || null, selector.legacy || null, selector.workstation || null]);
    return result.rows[0] || null;
}
