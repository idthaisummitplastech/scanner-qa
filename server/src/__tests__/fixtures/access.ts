import { menus, permissions } from '../../access/catalog';
export async function legacyTargetPermissions(id: number): Promise<string[]> {
    return id === 1 ? [...permissions] : ['scanner.use', 'scan_logs.view_own', 'scan_logs.export'];
}
// Explicit database-access fixture for pre-foundation regression suites; JWT claims are irrelevant.
export async function legacyAccessUser(id: number) {
    const admin = id === 1;
    return { id, username: admin ? 'admin' : 'operator', email: 'fixture@example.com', name: 'Fixture User', role: admin ? 'admin' : 'operator', role_id: admin ? 1 : 5, role_name: admin ? 'Super Admin' : 'Operator Migrasi',
        employee_id: 'EMP-' + id, plant: 'KIIC', assigned_computer_code: id === 20 ? undefined : 'LINE-01', must_change_password: id === 50, mfa_enabled: false,
        workstation_bound: !admin, requires_employee_id: !admin, permissions: admin ? [...permissions] : ['scanner.use', 'scan_logs.view_own', 'scan_logs.export'],
        menus: menus.filter(m => m.available && (admin || ['scanner', 'scan_logs'].includes(m.key))).map(m => ({ key: m.key, label: m.label, route: m.route })), landing_route: admin ? '/dashboard' : '/scan' };
}
export async function legacyRolePolicy(selector: {
    legacy?: string;
    id?: number;
    workstation?: string | null;
}) {
    const admin = selector.legacy === 'admin' || selector.id === 1;
    return { workstation_valid: Boolean(selector.workstation), id: admin ? 1 : 4, workstation_bound: !admin, requires_employee_id: !admin, permissions: admin ? [...permissions] : ['scanner.use', 'scan_logs.view_own', 'inspection.create', 'inspection.view_own', 'inspection.edit_own'] };
}
