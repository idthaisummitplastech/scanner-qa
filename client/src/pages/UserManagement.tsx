import React, { useState, useEffect, useRef, useCallback } from 'react';
import { apiRequest, downloadAuthenticatedFile } from '../utils/api';
import { User, Computer } from '../types';
import { useAuth } from '../context/AuthContext';
import { ConfirmModal } from '../components/ConfirmModal';
import { DropdownMenu } from '../components/DropdownMenu';
import { UserImport } from '../components/UserImport';
import { OperatorPlacementBoard } from '../components/OperatorPlacementBoard';
import { DetailCardsSkeleton, TableRowsSkeleton } from '../components/Skeleton';
import type { PlacementPlant } from '../utils/plantLocation';
const confirmationContent = {
    delete: { title: 'Confirm User Deletion', description: 'Are you sure you want to permanently delete this user account from the database?', warning: 'This action is permanent. The user will no longer be able to log in.', confirm: 'Yes, Delete User' },
    'reset-mfa': { title: 'Confirm MFA Reset', description: 'Are you sure you want to disable and reset Google Authenticator MFA for this user?', warning: 'The user must reconfigure Google Authenticator.', confirm: 'Yes, Reset MFA' },
    'reset-lockout': { title: 'Reset kunci login user?', description: 'Hapus pembatasan percobaan login untuk akun ini agar user dapat mencoba login kembali.', warning: 'Password dan konfigurasi MFA tidak berubah.', confirm: 'Ya, reset kunci login' },
    'reset-all-lockouts': { title: 'Reset seluruh kunci login?', description: 'Hapus seluruh pembatasan percobaan login untuk semua akun dan workstation.', warning: 'Tindakan ini berlaku pada seluruh sistem. Password dan MFA tidak berubah.', confirm: 'Ya, reset seluruh kunci login' },
};
interface ActiveRole {
    id: number;
    name: string;
    workstation_bound: boolean;
    requires_employee_id: boolean;
    assignable?: boolean;
}
import { Users, UserPlus, ShieldCheck, ShieldAlert, KeyRound, Trash2, Edit, X, AlertCircle, CheckCircle2, RefreshCw, Monitor, FileDown, FileUp, Unlock, MoreHorizontal } from 'lucide-react';
export const UserManagement: React.FC = () => {
    const { user: currentUser, can } = useAuth();
    const canManage = can('user.manage'), canImport = can('user.import'), canManageRoles = can('role.manage');
    const [roles, setRoles] = useState<ActiveRole[]>([]);
    const assignableRoles = roles.filter((r) => r.assignable !== false);
    const [page, setPage] = useState(1), [total, setTotal] = useState(0), [search, setSearch] = useState(''), [isSaving, setIsSaving] = useState(false);
    const pending = useRef(false), listGeneration = useRef(0);
    const [users, setUsers] = useState<User[]>([]);
    const [computers, setComputers] = useState<Computer[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    // Modals
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
    const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
    const [selectedUser, setSelectedUser] = useState<User | null>(null);
    const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
    // Confirm modal state
    const [confirmAction, setConfirmAction] = useState<{
        isOpen: boolean;
        type: 'delete' | 'reset-mfa' | 'reset-lockout' | 'reset-all-lockouts';
        user: User | null;
        isLoading: boolean;
    }>({
        isOpen: false,
        type: 'delete',
        user: null,
        isLoading: false,
    });
    // Create Form states
    const [username, setUsername] = useState('');
    const [email, setEmail] = useState('');
    const [name, setName] = useState('');
    const [password, setPassword] = useState('');
    const [role, setRole] = useState<number>(0);
    const [activeView, setActiveView] = useState<'list' | 'placement'>('list');
    const [plantFilter, setPlantFilter] = useState<'' | PlacementPlant>('');
    const [customerAreas, setCustomerAreas] = useState<Array<{ id: number; code: string; name: string }>>([]);
    const [plant, setPlant] = useState<PlacementPlant>('KIIC');
    const [customerAreaId, setCustomerAreaId] = useState<string>('');
    const [employeeId, setEmployeeId] = useState('');
    const [assignedComputerCode, setAssignedComputerCode] = useState('');
    // Edit Form states
    const [editUserId, setEditUserId] = useState<number | null>(null);
    const [editName, setEditName] = useState('');
    const [editUsername, setEditUsername] = useState('');
    const [editEmail, setEditEmail] = useState('');
    const [editRole, setEditRole] = useState<number>(0);
    const [editActive, setEditActive] = useState(true);
    const [editPlant, setEditPlant] = useState<PlacementPlant>('KIIC');
    const [editCustomerAreaId, setEditCustomerAreaId] = useState<string>('');
    const [editEmployeeId, setEditEmployeeId] = useState('');
    const [editAssignedComputerCode, setEditAssignedComputerCode] = useState('');
    // Reset Password state
    const [newPassword, setNewPassword] = useState('');
    // Alerts
    const [errorMsg, setErrorMsg] = useState('');
    const [successMsg, setSuccessMsg] = useState('');
    const selectedRole = roles.find(r => r.id === role), selectedEditRole = roles.find(r => r.id === editRole);
    const fetchUsers = useCallback(async () => {
        if(!canManage) {
            setIsLoading(false);
            return;
        } const request = ++listGeneration.current; setIsLoading(true); try {
            const plantQs = plantFilter ? '&plant=' + encodeURIComponent(plantFilter) : '';
            const res = await apiRequest<{
                users: User[];
                total: number;
            }>('/users?page=' + page + '&search=' + encodeURIComponent(search) + plantQs);
            if(request === listGeneration.current) {
                setUsers(res.users);
                setTotal(res.total);
            }
        }
        catch(e) {
            setErrorMsg((e as Error).message);
        }
        finally {
            if(request === listGeneration.current)
                setIsLoading(false);
        }
    }, [canManage, page, search, plantFilter]);
    const fetchRoles = useCallback(async () => {
        try {
            const res = await apiRequest<{
                roles: ActiveRole[];
            }>('/users/roles');
            setRoles(res.roles);
        }
        catch(e) {
            setErrorMsg((e as Error).message);
        }
    }, []);
    const fetchComputers = async () => {
        try {
            const res = await apiRequest<{
                computers: Computer[];
            }>('/scan/computers');
            setComputers(res.computers);
        }
        catch(e) {
            setErrorMsg((e as Error).message);
        }
    };
    const fetchCustomerAreas = useCallback(async () => {
        if (!canManage) return;
        try {
            const res = await apiRequest<{
                customer_areas?: Array<{ id: number; code: string; name: string }>;
            }>('/users/placement-board');
            setCustomerAreas(res.customer_areas || []);
        } catch {
            /* ignore */
        }
    }, [canManage]);
    useEffect(() => { void fetchUsers(); }, [fetchUsers]);
    useEffect(() => { void fetchRoles(); void fetchComputers(); void fetchCustomerAreas(); const focus = () => { void fetchRoles(); }; window.addEventListener('focus', focus); return () => window.removeEventListener('focus', focus); }, [fetchRoles, fetchCustomerAreas]);
    const handleDownloadTemplate = async () => {
        try {
            setIsDownloadingTemplate(true);
            setErrorMsg('');
            await downloadAuthenticatedFile('/users/template', 'Template_Bulk_User_QGate.xlsx');
        }
        catch(err: unknown) {
            setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to download template.');
        }
        finally {
            setIsDownloadingTemplate(false);
        }
    };
    const openAddModal = () => {
        setErrorMsg('');
        setSuccessMsg('');
        setName('');
        setUsername('');
        setEmail('');
        setPassword('');
        const defaultRole =
            assignableRoles.find((r) => r.name.toLowerCase() === 'operator') ||
            assignableRoles[0] ||
            roles[0];
        setRole(defaultRole?.id || 0);
        setPlant('KIIC');
        setCustomerAreaId('');
        void fetchRoles();
        setEmployeeId('');
        setAssignedComputerCode(computers.length > 0 ? computers[0].computer_code : '');
        setIsAddModalOpen(true);
    };
    const openEditModal = (u: User) => {
        setErrorMsg('');
        setSuccessMsg('');
        setEditUserId(u.id);
        setEditName(u.name);
        setEditUsername(u.username);
        setEditEmail(u.email || '');
        setEditRole(u.role_id);
        setEditActive(u.is_active !== false);
        void fetchRoles();
        setEditPlant(
            u.plant === 'GIIC' || u.plant === 'CUSTOMER' ? (u.plant as PlacementPlant) : 'KIIC'
        );
        setEditCustomerAreaId(u.customer_working_area_id ? String(u.customer_working_area_id) : '');
        setEditEmployeeId(u.employee_id || '');
        setEditAssignedComputerCode(u.assigned_computer_code || '');
        setIsEditModalOpen(true);
    };
    const handleCreateUser = async (e: React.FormEvent) => {
        e.preventDefault();
        if(pending.current)
            return;
        setErrorMsg('');
        setSuccessMsg('');
        if(selectedRole?.requires_employee_id && !employeeId.trim()) {
            setErrorMsg('Employee ID is required for operator accounts (e.g. 1530.09.26).');
            return;
        }
        const trimmedPassword = password.trim();
        if(trimmedPassword && trimmedPassword.length < 8) {
            setErrorMsg('Password must be at least 8 characters long.');
            return;
        }
        pending.current = true;
        setIsSaving(true);
        try {
            const res = await apiRequest<{
                success: boolean;
                message: string;
            }>('/users', {
                method: 'POST',
                body: JSON.stringify({
                    username: username.trim() || employeeId.trim(),
                    email: email.trim(),
                    name: name.trim(),
                    password: trimmedPassword || undefined,
                    role_id: role,
                    plant,
                    customer_working_area_id:
                        plant === 'CUSTOMER' && customerAreaId ? Number(customerAreaId) : null,
                    employee_id: employeeId.trim() || undefined,
                    assigned_computer_code: assignedComputerCode.trim() || undefined,
                }),
            });
            if(res.success) {
                setSuccessMsg(res.message);
                setIsAddModalOpen(false);
                fetchUsers();
            }
        }
        catch(err: unknown) {
            setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to add new user.');
        }
        finally {
            pending.current = false;
            setIsSaving(false);
        }
    };
    const handleUpdateUser = async (e: React.FormEvent) => {
        e.preventDefault();
        if(pending.current)
            return;
        if(!editUserId)
            return;
        setErrorMsg('');
        setSuccessMsg('');
        if(selectedEditRole?.requires_employee_id && !editEmployeeId.trim()) {
            setErrorMsg('Employee ID is required for operator accounts (e.g. 1530.09.26).');
            return;
        }
        if(!editUsername.trim()) {
            setErrorMsg('Username is required.');
            return;
        }
        pending.current = true;
        setIsSaving(true);
        try {
            const res = await apiRequest<{
                success: boolean;
                message: string;
            }>(`/users/${editUserId}`, {
                method: 'PUT',
                body: JSON.stringify({
                    username: editUsername.trim(),
                    name: editName.trim(),
                    email: editEmail.trim(),
                    role_id: editRole,
                    is_active: editActive,
                    plant: editPlant,
                    customer_working_area_id:
                        editPlant === 'CUSTOMER' && editCustomerAreaId ? Number(editCustomerAreaId) : null,
                    employee_id: editEmployeeId.trim() || null,
                    assigned_computer_code: editAssignedComputerCode.trim() || null,
                }),
            });
            if(res.success) {
                setSuccessMsg(res.message);
                setIsEditModalOpen(false);
                fetchUsers();
            }
        }
        catch(err: unknown) {
            setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to update user.');
        }
        finally {
            pending.current = false;
            setIsSaving(false);
        }
    };
    const handleResetPassword = async (e: React.FormEvent) => {
        e.preventDefault();
        if(pending.current)
            return;
        if(!selectedUser)
            return;
        const trimmedNewPassword = newPassword.trim();
        if(trimmedNewPassword && trimmedNewPassword.length < 8) {
            setErrorMsg('New password must be at least 8 characters long.');
            return;
        }
        pending.current = true;
        setIsSaving(true);
        try {
            const res = await apiRequest<{
                success: boolean;
                message: string;
            }>(`/users/${selectedUser.id}/reset-password`, {
                method: 'PUT',
                body: JSON.stringify({ new_password: trimmedNewPassword || undefined }),
            });
            if(res.success) {
                setSuccessMsg(res.message);
                setIsPasswordModalOpen(false);
                setNewPassword('');
                setSelectedUser(null);
            }
        }
        catch(err: unknown) {
            setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to reset password.');
        }
        finally {
            pending.current = false;
            setIsSaving(false);
        }
    };
    const promptResetLockout = (user: User) => {
        setConfirmAction({
            isOpen: true,
            type: 'reset-lockout',
            user,
            isLoading: false,
        });
    };
    const promptResetAllLockouts = () => {
        setConfirmAction({
            isOpen: true,
            type: 'reset-all-lockouts',
            user: null,
            isLoading: false,
        });
    };
    const promptResetMfa = (user: User) => {
        setConfirmAction({
            isOpen: true,
            type: 'reset-mfa',
            user,
            isLoading: false,
        });
    };
    const promptDeleteUser = (user: User) => {
        if(user.id === currentUser?.id) {
            setErrorMsg('You cannot delete your own active account.');
            return;
        }
        setConfirmAction({
            isOpen: true,
            type: 'delete',
            user,
            isLoading: false,
        });
    };
    const handleExecuteConfirm = async () => {
        if(pending.current || (!confirmAction.user && confirmAction.type !== 'reset-all-lockouts'))
            return;
        pending.current = true;
        setConfirmAction((prev) => ({ ...prev, isLoading: true }));
        try {
            if(confirmAction.type === 'reset-all-lockouts' || confirmAction.type === 'reset-lockout') {
                const response = await apiRequest<{
                    message: string;
                }>(confirmAction.type === 'reset-all-lockouts' ? '/users/reset-all-lockouts' : '/users/' + confirmAction.user!.id + '/reset-lockout', { method: 'POST' });
                setSuccessMsg(response.message);
            }
            else if(confirmAction.type === 'delete') {
                const res = await apiRequest<{
                    success: boolean;
                    message: string;
                }>(`/users/${confirmAction.user!.id}`, {
                    method: 'DELETE',
                });
                if(res.success) {
                    setSuccessMsg(res.message);
                    await fetchUsers();
                }
            }
            else {
                const res = await apiRequest<{
                    success: boolean;
                    message: string;
                }>(`/users/${confirmAction.user!.id}/reset-mfa`, {
                    method: 'PUT',
                });
                if(res.success) {
                    setSuccessMsg(res.message);
                    await fetchUsers();
                }
            }
            setConfirmAction({ isOpen: false, type: 'delete', user: null, isLoading: false });
        }
        catch(err: unknown) {
            setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to process user action.');
            setConfirmAction((prev) => ({ ...prev, isLoading: false }));
        }
        finally {
            pending.current = false;
        }
    };
    return (<div className="px-3.5 sm:px-6 py-4 sm:py-6 space-y-5 max-w-7xl mx-auto">
        {/* Top Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                    Manajemen User &amp; Penempatan
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    Kelola akun operator, Employee ID (NIK), workstation line, dan penempatan KIIC / GIIC / Customer.
                </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
                {(canImport || canManageRoles) && (
                    <DropdownMenu
                        label="Lainnya"
                        icon={<MoreHorizontal className="w-4 h-4 text-slate-500 dark:text-slate-400" />}
                        menuWidthClass="w-60"
                        items={[
                            ...(canImport
                                ? [
                                      {
                                          id: 'template',
                                          label: isDownloadingTemplate ? 'Mengunduh Template...' : 'Unduh Template Excel',
                                          description: 'Format impor massal akun user',
                                          icon: <FileDown className="w-4 h-4 text-slate-400" />,
                                          disabled: isDownloadingTemplate,
                                          onClick: () => void handleDownloadTemplate(),
                                      },
                                      {
                                          id: 'import',
                                          label: 'Impor User dari Excel',
                                          description: 'Unggah daftar user (.xlsx)',
                                          icon: <FileUp className="w-4 h-4 text-slate-400" />,
                                          onClick: () => setIsBulkModalOpen(true),
                                      },
                                  ]
                                : []),
                            ...(canManageRoles
                                ? [
                                      {
                                          id: 'reset-lockouts',
                                          label: 'Reset Semua Kunci Login',
                                          description: 'Hapus lockout seluruh akun & station',
                                          icon: <Unlock className="w-4 h-4 text-amber-500" />,
                                          dividerBefore: canImport,
                                          onClick: promptResetAllLockouts,
                                      },
                                  ]
                                : []),
                        ]}
                    />
                )}

                {canManage && (
                    <button onClick={openAddModal} className="px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-semibold transition flex items-center gap-1.5">
                        <UserPlus className="w-4 h-4" />
                        <span>Tambah User</span>
                    </button>
                )}
            </div>
        </div>

        {/* Global Alerts */}
        {errorMsg && (<div className="p-3.5 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
        </div>)}

        {successMsg && (<div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 rounded-xl text-xs flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
        </div>)}

        {/* Clean Underline Tabs */}
        {canManage && (
            <div className="flex items-center gap-5 border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar">
                <button
                    type="button"
                    onClick={() => setActiveView('list')}
                    className={`pb-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors ${
                        activeView === 'list'
                            ? 'border-teal-600 dark:border-teal-400 text-teal-700 dark:text-teal-300'
                            : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                >
                    Daftar User <span className="ml-1 font-mono text-[11px] opacity-75">({total})</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveView('placement')}
                    className={`pb-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors ${
                        activeView === 'placement'
                            ? 'border-teal-600 dark:border-teal-400 text-teal-700 dark:text-teal-300'
                            : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                >
                    Penempatan Operator (Drag &amp; Drop)
                </button>
            </div>
        )}

        {canManage && activeView === 'placement' && (
            <OperatorPlacementBoard onChanged={() => void fetchUsers()} />
        )}

        {/* Users Table */}
        <div hidden={!canManage || activeView !== 'list'} className="p-4 sm:p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        User Terdaftar ({total})
                    </h2>
                </div>

                <button onClick={fetchUsers} className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800" title="Segarkan Daftar">
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <input aria-label="Cari user" placeholder="Cari nama, username, atau NIK..." value={search} onChange={e => { setPage(1); setSearch(e.target.value); }} className="w-full sm:max-w-sm px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-xs" />
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-xs font-semibold w-full sm:w-auto">
                    {(['', 'KIIC', 'GIIC', 'CUSTOMER'] as const).map((p) => (
                        <button
                            key={p || 'ALL'}
                            type="button"
                            onClick={() => {
                                setPage(1);
                                setPlantFilter(p);
                            }}
                            className={`flex-1 sm:flex-none px-3 py-2 transition ${
                                plantFilter === p
                                    ? 'bg-teal-600 text-white'
                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            {p === '' ? 'Semua' : p === 'CUSTOMER' ? 'Customer' : p}
                        </button>
                    ))}
                </div>
            </div>
            {/* Mobile User Cards (Phone / Android APK) */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800 -mx-4 px-4">
                {isLoading && users.length === 0 ? (
                    <DetailCardsSkeleton count={4} label="Memuat daftar pengguna..." className="py-3 space-y-3" />
                ) : users.map((u) => {
                    const isCurrent = u.id === currentUser?.id;
                    const canManageRow = u.manageable !== false;
                    return (
                        <div key={u.id} className="py-3.5 space-y-2.5 text-xs">
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-500/20 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-500/30 flex items-center justify-center font-bold text-xs shrink-0">
                                        {u.name[0]?.toUpperCase()}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                                            <span className="truncate">{u.name}</span>
                                            {isCurrent && (
                                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 font-semibold">
                                                    Anda
                                                </span>
                                            )}
                                        </div>
                                        <span className="font-mono text-slate-500 dark:text-slate-400 text-[11px] block truncate">
                                            @{u.username}
                                            {u.employee_id ? ` · ${u.employee_id}` : ''}
                                        </span>
                                    </div>
                                </div>
                                <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-semibold font-mono tracking-wider shrink-0 border ${
                                        u.plant === 'CUSTOMER'
                                            ? 'bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                            : u.plant === 'GIIC'
                                              ? 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                              : 'bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'
                                    }`}
                                >
                                    {u.plant === 'CUSTOMER' ? 'CUSTOMER' : u.plant || 'KIIC'}
                                </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-mono font-semibold">
                                    {u.role_name}
                                </span>
                                {u.assigned_computer_code && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 font-mono font-semibold">
                                        <Monitor className="w-3 h-3" /> {u.assigned_computer_code}
                                    </span>
                                )}
                                <span className={u.mfa_enabled ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-slate-500 dark:text-slate-400'}>
                                    MFA: {u.mfa_enabled ? 'Aktif' : 'Nonaktif'}
                                </span>
                            </div>
                            <div className="flex items-center justify-end gap-1.5 pt-1">
                                {canManageRow ? (
                                    <>
                                        <button onClick={() => openEditModal(u)} className="px-2.5 py-1.5 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] font-medium inline-flex items-center gap-1">
                                            <Edit className="w-3.5 h-3.5" /> Edit
                                        </button>
                                        <button onClick={() => promptResetLockout(u)} className="p-1.5 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg" title="Reset Kunci Login">
                                            <Unlock className="w-3.5 h-3.5" />
                                        </button>
                                        <button onClick={() => { setSelectedUser(u); setNewPassword(''); setIsPasswordModalOpen(true); }} className="p-1.5 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg" title="Reset Password">
                                            <KeyRound className="w-3.5 h-3.5" />
                                        </button>
                                        {!isCurrent && (
                                            <button onClick={() => promptDeleteUser(u)} className="p-1.5 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900 rounded-lg" title="Hapus User">
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        )}
                                    </>
                                ) : (
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                                        Akses dilindungi
                                    </span>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                    <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 uppercase font-semibold">
                            <th className="pb-3 pl-2">Name &amp; Username</th>
                            <th className="pb-3">Employee ID</th>
                            <th className="pb-3">Assigned PC Line</th>
                            <th className="pb-3">Email</th>
                            <th className="pb-3">Role</th>
                            <th className="pb-3">Plant</th>
                            <th className="pb-3">MFA Status</th>
                            <th className="pb-3">Registered</th>
                            <th className="pb-3 text-right pr-2">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/60 font-medium">
                        {isLoading && users.length === 0 ? (
                            <TableRowsSkeleton rows={6} columns={9} label="Memuat daftar pengguna..." />
                        ) : users.map((u) => {
                            const isCurrent = u.id === currentUser?.id;
                            const canManageRow = u.manageable !== false;
                            return (<tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition">
                                <td className="py-3 pl-2">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-500/20 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-500/30 flex items-center justify-center font-bold text-xs shrink-0">
                                            {u.name[0]?.toUpperCase()}
                                        </div>
                                        <div>
                                            <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                                                <span>{u.name}</span>
                                                {isCurrent && (<span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 font-semibold">
                                                    You
                                                </span>)}
                                            </div>
                                            <span className="font-mono text-slate-500 dark:text-slate-400 text-[11px]">@{u.username}</span>
                                        </div>
                                    </div>
                                </td>
                                <td className="py-3">
                                    {u.employee_id ? (<span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700">
                                        {u.employee_id}
                                    </span>) : (<span className="text-slate-500 dark:text-slate-400 italic text-[11px]">-</span>)}
                                </td>
                                <td className="py-3">
                                    {u.assigned_computer_code ? (<div className="flex items-center gap-1.5">
                                        <Monitor className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                                        <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/70 px-2 py-0.5 rounded-md border border-teal-200 dark:border-teal-800">
                                            {u.assigned_computer_code}
                                        </span>
                                    </div>) : (<span className="text-slate-500 dark:text-slate-400 text-[11px] italic">All Workstations</span>)}
                                </td>
                                <td className="py-3 text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                                    {u.email || '-'}
                                </td>
                                <td className="py-3">
                                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase font-mono border ${u.permissions?.includes('role.manage')
                                        ? 'bg-purple-50 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'}`}>
                                        {u.role_name} {u.is_active === false ? '(nonaktif)' : ''}
                                    </span>
                                </td>
                                <td className="py-3">
                                    <div className="flex flex-col items-start gap-1">
                                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold font-mono tracking-wider border ${u.plant === 'CUSTOMER'
                                            ? 'bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                            : u.plant === 'GIIC'
                                              ? 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                              : 'bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'}`}>
                                            {u.plant === 'CUSTOMER' ? 'CUSTOMER' : u.plant || 'KIIC'}
                                        </span>
                                        {u.plant === 'CUSTOMER' && u.customer_working_area_name && (
                                            <span className="text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                                {u.customer_working_area_name}
                                            </span>
                                        )}
                                    </div>
                                </td>
                                <td className="py-3">
                                    <div className="flex items-center gap-2">
                                        {u.mfa_enabled ? (<span className="flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                                            <ShieldCheck className="w-3.5 h-3.5" />
                                            <span>Enabled</span>
                                        </span>) : (<span className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400">
                                            <ShieldAlert className="w-3.5 h-3.5" />
                                            <span>Disabled</span>
                                        </span>)}
                                        {u.mfa_enabled && canManageRow && (<button onClick={() => promptResetMfa(u)} className="text-[10px] text-amber-700 dark:text-amber-400 hover:underline font-medium ml-1" title="Reset MFA if user lost authenticator device">
                                            Reset MFA
                                        </button>)}
                                    </div>
                                </td>
                                <td className="py-3 text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                                    {new Date(u.created_at).toLocaleDateString('id-ID')}
                                </td>
                                <td className="py-3 pr-2 text-right">
                                    {canManageRow ? (
                                        <div className="flex items-center justify-end gap-1">
                                            <button onClick={() => openEditModal(u)} className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition" title="Edit User Details & Assigned Line">
                                                <Edit className="w-4 h-4" />
                                            </button>
                                            <button onClick={() => promptResetLockout(u)} className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition" title="Reset Login Wait Time / Rate Limit (Buka Kunci Tunggu 5 Menit)">
                                                <Unlock className="w-4 h-4" />
                                            </button>
                                            <button onClick={() => {
                                                setSelectedUser(u);
                                                setNewPassword('');
                                                setIsPasswordModalOpen(true);
                                            }} className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition" title="Reset Password">
                                                <KeyRound className="w-4 h-4" />
                                            </button>
                                            {!isCurrent && (<button onClick={() => promptDeleteUser(u)} className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/10 transition" title="Delete User">
                                                <Trash2 className="w-4 h-4" />
                                            </button>)}
                                        </div>
                                    ) : (
                                        <span className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                                            Dilindungi
                                        </span>
                                    )}
                                </td>
                            </tr>);
                        })}
                    </tbody>
                </table>
            </div>
        </div>

        {canManage && activeView === 'list' && <div className="flex items-center justify-between text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            <span>Halaman {page} · {total} user</span>
            <div className="flex gap-2">
                <button disabled={page === 1 || isLoading} onClick={() => setPage(page - 1)} className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-medium disabled:bg-slate-100 dark:disabled:bg-slate-900/50 disabled:text-slate-500 dark:disabled:text-slate-500 disabled:cursor-not-allowed transition">Sebelumnya</button>
                <button disabled={page * 20 >= total || isLoading} onClick={() => setPage(page + 1)} className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs font-medium disabled:bg-slate-100 dark:disabled:bg-slate-900/50 disabled:text-slate-500 dark:disabled:text-slate-500 disabled:cursor-not-allowed transition">Berikutnya</button>
            </div>
        </div>}
        {/* Modal: Add New User */}
        {isAddModalOpen && (<div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in overflow-y-auto">
            <div className="bg-[#0f172a] border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden my-8">
                <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-teal-500/10 text-teal-400 rounded-xl border border-teal-500/20">
                            <UserPlus className="w-5 h-5" />
                        </div>
                        <div>
                            <h3 className="font-bold text-white text-base">Add New User</h3>
                            <p className="text-xs text-slate-400">Create an operator or administrator account</p>
                        </div>
                    </div>
                    <button onClick={() => setIsAddModalOpen(false)} className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <form onSubmit={handleCreateUser} className="p-6 space-y-4">
                    {errorMsg && (<div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                        <span>{errorMsg}</span>
                    </div>)}
                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">Role akun *</label>
                        <select required value={role || ''} onChange={(e) => setRole(Number(e.target.value))} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500">
                            <option value="" disabled>Pilih role aktif</option>{assignableRoles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">Penempatan Plant *</label>
                        <select value={plant} onChange={(e) => setPlant(e.target.value as PlacementPlant)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500 font-semibold">
                            <option value="KIIC">KIIC (Karawang)</option>
                            <option value="GIIC">GIIC (Cikarang)</option>
                            <option value="CUSTOMER">Customer (Di Luar Area KIIC &amp; GIIC)</option>
                        </select>
                        <p className="text-[11px] text-slate-400 mt-1">
                            Pilih Customer jika operator bertugas melakukan pengecekan di lokasi eksternal / customer.
                        </p>
                    </div>
                    {plant === 'CUSTOMER' && (
                        <div>
                            <label className="block text-xs font-semibold text-amber-300 mb-1">Area Customer (Opsional)</label>
                            <select value={customerAreaId} onChange={(e) => setCustomerAreaId(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-amber-500/40 rounded-xl text-white text-sm focus:outline-none focus:border-amber-400">
                                <option value="">Semua Area Customer / Eksternal</option>
                                {customerAreas.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.name} ({a.code})
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}

                    {selectedRole?.requires_employee_id && (<div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                            Employee ID * <span className="text-teal-400 font-normal font-mono">(Login ID, e.g. 1530.09.26)</span>
                        </label>
                        <input type="text" required placeholder="1530.09.26" value={employeeId} onChange={(e) => {
                            const val = e.target.value.trim();
                            setEmployeeId(val);
                            if(!username || username === employeeId) {
                                setUsername(val);
                            }
                        }} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500" />
                        <p className="text-[11px] text-slate-400 mt-1">
                            Operators log in directly using this Employee ID.
                        </p>
                    </div>)}

                    {Boolean(role) && (<div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                            Workstation {selectedRole?.workstation_bound ? '*' : '(opsional)'}
                        </label>
                        <select value={assignedComputerCode} required={selectedRole?.workstation_bound} onChange={(e) => setAssignedComputerCode(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500">
                            <option value="">-- Select Workstation / PC Line --</option>
                            {computers.map((comp) => (<option key={comp.computer_code} value={comp.computer_code}>
                                {comp.computer_code} - {comp.name}
                            </option>))}
                        </select>
                        <p className="text-[11px] text-slate-400 mt-1">
                            Operator will only be able to view and export inspection logs from this workstation.
                        </p>
                    </div>)}

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name *</label>
                        <input type="text" required placeholder="e.g. John Doe / Line 1 Inspector" value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500" />
                    </div>

                    {Boolean(role) && (<div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">Username *</label>
                        <input type="text" required placeholder="admin_john" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500" />
                    </div>)}

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                            Company Email (Optional)
                        </label>
                        <input type="email" required={false} placeholder={selectedRole?.requires_employee_id ? 'operator@itsp.co.id (optional)' : 'admin@itsp.co.id'} value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500" />
                    </div>

                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-semibold text-slate-300">Initial Password (Optional)</label>
                            {password && (<button type="button" onClick={() => setPassword('')} className="text-[11px] text-slate-400 hover:text-rose-400 underline">
                                Leave blank to use system default password
                            </button>)}
                        </div>
                        <input type="text" placeholder="Leave blank to use system default password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500" />
                        <p className="text-[11px] text-slate-400 mt-1">
                            Leave blank to use the default system password. The user must change the password upon first login.
                        </p>
                    </div>

                    <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                        <button type="button" onClick={() => setIsAddModalOpen(false)} className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition">
                            Cancel
                        </button>
                        <button type="submit" disabled={isSaving} className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-teal-900/40">
                            Save User
                        </button>
                    </div>
                </form>
            </div>
        </div>)}

        {/* Modal: Edit User */}
        {isEditModalOpen && (<div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in overflow-y-auto">
            <div className="bg-[#0f172a] border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden my-8">
                <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-teal-500/10 text-teal-400 rounded-xl border border-teal-500/20">
                            <Edit className="w-5 h-5" />
                        </div>
                        <div>
                            <h3 className="font-bold text-white text-base">Edit User Details</h3>
                            <p className="text-xs text-slate-400">Modify role, Employee ID, and assigned PC workstation</p>
                        </div>
                    </div>
                    <button onClick={() => setIsEditModalOpen(false)} className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <form onSubmit={handleUpdateUser} className="p-6 space-y-4">
                    {errorMsg && (<div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                        <span>{errorMsg}</span>
                    </div>)}
                    <label className="flex gap-2 text-sm text-slate-300">
                        <input type="checkbox" checked={editActive} onChange={e => setEditActive(e.target.checked)} />Akun aktif</label>
                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">Account Role *</label>
                        <select required value={editRole || ''} onChange={(e) => setEditRole(Number(e.target.value))} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500">
                            <option value="" disabled>Pilih role aktif</option>{assignableRoles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                            {!assignableRoles.some(r => r.id === editRole) && editRole > 0 && <option value={editRole} disabled>{users.find(u => u.id === editUserId)?.role_name} (pilih role aktif)</option>}</select>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">Penempatan Plant *</label>
                        <select value={editPlant} onChange={(e) => setEditPlant(e.target.value as PlacementPlant)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500 font-semibold">
                            <option value="KIIC">KIIC (Karawang)</option>
                            <option value="GIIC">GIIC (Cikarang)</option>
                            <option value="CUSTOMER">Customer (Di Luar Area KIIC &amp; GIIC)</option>
                        </select>
                    </div>
                    {editPlant === 'CUSTOMER' && (
                        <div>
                            <label className="block text-xs font-semibold text-amber-300 mb-1">Area Customer (Opsional)</label>
                            <select value={editCustomerAreaId} onChange={(e) => setEditCustomerAreaId(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-amber-500/40 rounded-xl text-white text-sm focus:outline-none focus:border-amber-400">
                                <option value="">Semua Area Customer / Eksternal</option>
                                {customerAreas.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.name} ({a.code})
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                            Employee ID {selectedEditRole?.requires_employee_id ? '*' : '(Optional for Admin)'}
                        </label>
                        <input type="text" placeholder="e.g. 1530.09.26" required={selectedEditRole?.requires_employee_id} value={editEmployeeId} onChange={(e) => setEditEmployeeId(e.target.value.trim())} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500" />
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                            Assigned PC Line / Workstation
                        </label>
                        <select value={editAssignedComputerCode} required={selectedEditRole?.workstation_bound} onChange={(e) => setEditAssignedComputerCode(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500">
                            <option value="">-- All Workstations / None --</option>
                            {computers.map((comp) => (<option key={comp.computer_code} value={comp.computer_code}>
                                {comp.computer_code} - {comp.name}
                            </option>))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name *</label>
                        <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500" />
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                            Username * <span className="text-teal-400 font-normal font-mono">(Login ID)</span>
                        </label>
                        <input type="text" required placeholder="e.g. admin_zehan" value={editUsername} onChange={(e) => setEditUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500" />
                        <p className="text-[11px] text-slate-400 mt-1">
                            Used for logging into the system.
                        </p>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">Company Email</label>
                        <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500" />
                    </div>

                    <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                        <button type="button" onClick={() => setIsEditModalOpen(false)} className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition">
                            Cancel
                        </button>
                        <button type="submit" disabled={isSaving} className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-teal-900/40">
                            Update User
                        </button>
                    </div>
                </form>
            </div>
        </div>)}

        {/* Modal: Reset Password */}
        {isPasswordModalOpen && selectedUser && (<div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
            <div className="bg-[#0f172a] border border-slate-700 w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
                    <div className="flex items-center gap-3">
                        <KeyRound className="w-5 h-5 text-amber-400" />
                        <h3 className="font-bold text-white text-base">Reset Password</h3>
                    </div>
                    <button onClick={() => setIsPasswordModalOpen(false)} className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <form onSubmit={handleResetPassword} className="p-6 space-y-4">
                    {errorMsg && (<div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                        <span>{errorMsg}</span>
                    </div>)}
                    <p className="text-xs text-slate-300">
                        Resetting password for account <strong className="text-teal-400 font-mono">@{selectedUser.username}</strong> ({selectedUser.name})
                        {selectedUser.employee_id && (<span> • Employee ID: <strong className="text-white font-mono">{selectedUser.employee_id}</strong>
                        </span>)}:
                    </p>

                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-semibold text-slate-300">New Password (Optional, Min 8 Chars)</label>
                            {newPassword && (<button type="button" onClick={() => setNewPassword('')} className="text-[11px] text-slate-400 hover:text-rose-400 underline">
                                Leave blank to use system default password
                            </button>)}
                        </div>
                        <input type="text" autoFocus placeholder="Leave blank to use system default password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500" />
                        <p className="text-[11px] text-slate-400 mt-1">
                            Leave blank to use the default system password. The user must change the password upon subsequent login.
                        </p>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2">
                        <button type="button" onClick={() => setIsPasswordModalOpen(false)} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold">
                            Cancel
                        </button>
                        <button type="submit" disabled={isSaving} className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold">
                            Reset Password
                        </button>
                    </div>
                </form>
            </div>
        </div>)}

        {isBulkModalOpen && <UserImport onClose={() => setIsBulkModalOpen(false)} onImported={() => void fetchUsers()} />}

        {/* Centralized Confirmation Modal */}
        <ConfirmModal isOpen={confirmAction.isOpen} title={confirmationContent[confirmAction.type].title} itemName={confirmAction.user ? `${confirmAction.user.name} (@${confirmAction.user.username})` : undefined} itemSubtitle={confirmAction.user ? `Role: ${confirmAction.user.role_name} • ${confirmAction.user.employee_id ? `ID: ${confirmAction.user.employee_id}` : confirmAction.user.email}` : undefined} description={confirmationContent[confirmAction.type].description} warningText={confirmationContent[confirmAction.type].warning} confirmText={confirmationContent[confirmAction.type].confirm} variant={confirmAction.type === 'delete' ? 'danger' : 'warning'} isLoading={confirmAction.isLoading} onClose={() => setConfirmAction({ isOpen: false, type: 'delete', user: null, isLoading: false })} onConfirm={handleExecuteConfirm} />
    </div>);
};
