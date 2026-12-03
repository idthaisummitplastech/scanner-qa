export const permissions = [
    'dashboard.view', 'dashboard.export', 'scanner.use', 'videos.manage', 'scan_logs.view_own',
    'scan_logs.view_all', 'scan_logs.export', 'workstations.manage', 'user.manage', 'user.import',
    'role.manage', 'audit.view', 'inspection.create', 'inspection.view_own', 'inspection.view_all',
    'inspection.edit_own', 'inspection.edit_all', 'inspection.approve', 'inspection.delete', 'inspection_dashboard.view',
    'inspection_dashboard.export', 'master.manage', 'import.excel',
] as const;
export const menus = [
    { key: 'dashboard', label: 'Dashboard', route: '/dashboard', permission: 'dashboard.view', available: true },
    { key: 'scanner', label: 'Scanner Mode', route: '/scan', permission: 'scanner.use', available: true },
    { key: 'videos', label: 'Folders & Videos', route: '/videos', permission: 'videos.manage', available: true },
    { key: 'scan_logs', label: 'Export & Logs', route: '/logs', permission: 'scan_logs.view_own', available: true },
    { key: 'workstations', label: 'Workstations', route: '/computers', permission: 'workstations.manage', available: true },
    { key: 'user.manage', label: 'User Management', route: '/users', permission: 'user.manage', available: true },
    { key: 'inspection.form', label: 'Input Inspeksi', route: '/inspections/new', permission: 'inspection.create', available: true },
    { key: 'inspection.history', label: 'Riwayat Input', route: '/inspections', permission: 'inspection.view_own', available: true },
    { key: 'inspection.dashboard', label: 'Dashboard Inspeksi', route: '/inspection-dashboard', permission: 'inspection_dashboard.view', available: true },
    { key: 'role.manage', label: 'Manajemen Role', route: '/roles', permission: 'role.manage', available: true },
    { key: 'master', label: 'Data Master', route: '/master', permission: 'master.manage', available: true },
    { key: 'import.excel', label: 'Import Excel', route: '/imports', permission: 'import.excel', available: true },
    { key: 'audit.log', label: 'Audit Log', route: '/audit', permission: 'audit.view', available: true },
];
export const roles = [
    { name: 'Super Admin', bound: false, employee: false, permissions: [...permissions], menus: menus.map(m => m.key) },
    { name: 'Admin QC', bound: false, employee: false, permissions: permissions.filter(p => !['user.manage', 'user.import', 'role.manage', 'inspection.approve'].includes(p)), menus: menus.filter(m => !['user.manage', 'role.manage'].includes(m.key)).map(m => m.key) },
    { name: 'Supervisor', bound: false, employee: false, permissions: ['dashboard.view', 'dashboard.export', 'scan_logs.view_all', 'scan_logs.export', 'inspection_dashboard.view', 'inspection_dashboard.export', 'inspection.view_all', 'inspection.edit_all', 'inspection.approve', 'inspection.delete'], menus: ['dashboard', 'scan_logs', 'inspection.dashboard', 'inspection.history'] },
    { name: 'Operator', bound: true, employee: true, permissions: ['scanner.use', 'scan_logs.view_own', 'inspection.create', 'inspection.view_own', 'inspection.edit_own'], menus: ['scanner', 'inspection.form', 'inspection.history'] },
    { name: 'Operator Migrasi', bound: true, employee: true, permissions: ['scanner.use', 'scan_logs.view_own', 'scan_logs.export'], menus: ['scanner', 'scan_logs'] },
];
export function hasPermission(owned: readonly string[], required: string): boolean {
    return owned.includes(required) || (required === 'scan_logs.view_own' && owned.includes('scan_logs.view_all')) ||
        (required === 'inspection.view_own' && owned.includes('inspection.view_all'));
}
