import React, { useState, useEffect, useRef, useCallback } from 'react';
import { apiRequest, getToken } from '../utils/api';
import { User, Computer } from '../types';
import { useAuth } from '../context/AuthContext';
import { ConfirmModal } from '../components/ConfirmModal';
import { UserImport } from '../components/UserImport';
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
}
import { Users, UserPlus, ShieldCheck, ShieldAlert, KeyRound, Trash2, Edit, X, AlertCircle, CheckCircle2, RefreshCw, Monitor, FileDown, FileUp, Unlock } from 'lucide-react';
export const UserManagement: React.FC = () => {
    const { user: currentUser, can } = useAuth();
    const canManage = can('user.manage'), canImport = can('user.import');
    const [roles, setRoles] = useState<ActiveRole[]>([]);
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
    const [plant, setPlant] = useState<'KIIC' | 'GIIC'>('KIIC');
    const [employeeId, setEmployeeId] = useState('');
    const [assignedComputerCode, setAssignedComputerCode] = useState('');
    // Edit Form states
    const [editUserId, setEditUserId] = useState<number | null>(null);
    const [editName, setEditName] = useState('');
    const [editUsername, setEditUsername] = useState('');
    const [editEmail, setEditEmail] = useState('');
    const [editRole, setEditRole] = useState<number>(0);
    const [editActive, setEditActive] = useState(true);
    const [editPlant, setEditPlant] = useState<'KIIC' | 'GIIC'>('KIIC');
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
            const res = await apiRequest<{
                users: User[];
                total: number;
            }>('/users?page=' + page + '&search=' + encodeURIComponent(search));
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
    }, [canManage, page, search]);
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
    useEffect(() => { void fetchUsers(); }, [fetchUsers]);
    useEffect(() => { void fetchRoles(); void fetchComputers(); const focus = () => { void fetchRoles(); }; window.addEventListener('focus', focus); return () => window.removeEventListener('focus', focus); }, [fetchRoles]);
    const handleDownloadTemplate = async () => {
        try {
            setIsDownloadingTemplate(true);
            setErrorMsg('');
            const token = getToken();
            const res = await fetch('/api/users/template', {
                headers: token ? { Authorization: `Bearer ${token}` } : {},
            });
            if(!res.ok)
                throw new Error('Failed to download Excel template.');
            const blob = await res.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'Template_Bulk_User_QGate.xlsx';
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.URL.revokeObjectURL(url);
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
        setRole(roles[0]?.id || 0);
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
        setEditPlant((u.plant as 'KIIC' | 'GIIC') || 'KIIC');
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
    return (<div className="p-4 md:p-6 space-y-6 max-w-7xl mx-auto">
        {/* Top Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
                <h1 className="text-2xl font-black text-white tracking-tight">
                    User Management
                </h1>
                <p className="text-xs text-slate-400 mt-1">
                    Manage Quality Gate operator permissions, Employee IDs, assigned PC line workstations, and passwords.
                </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
                <button hidden={!canImport} onClick={handleDownloadTemplate} disabled={isDownloadingTemplate} className="px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-slate-200 rounded-xl text-xs font-semibold transition flex items-center gap-2 border border-slate-700 shadow-sm" title="Download Excel Template (.xlsx) with fill-in guide">
                    <FileDown className="w-4 h-4 text-teal-400" />
                    <span>{isDownloadingTemplate ? 'Downloading...' : 'Excel Template'}</span>
                </button>

                <button hidden={!canImport} onClick={() => {
                    setIsBulkModalOpen(true);
                }} className="px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-teal-300 rounded-xl text-xs font-semibold transition flex items-center gap-2 border border-teal-500/40 shadow-sm">
                    <FileUp className="w-4 h-4 text-teal-400" />
                    <span>Import Excel</span>
                </button>

                <button hidden={!canManage} onClick={openAddModal} className="px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-teal-900/40">
                    <UserPlus className="w-4 h-4" />
                    <span>Add New User</span>
                </button>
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

        {/* Users Table */}
        <div hidden={!canManage} className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-teal-400" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                        Registered Users ({total})
                    </h2>
                </div>

                <div className="flex items-center gap-2">
                    <button onClick={promptResetAllLockouts} className="px-2.5 py-1 text-[11px] font-semibold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded-lg flex items-center gap-1.5 transition" title="Reset all login wait time & rate limits for all users/stations">
                        <Unlock className="w-3.5 h-3.5" />
                        <span>Reset All Lockouts</span>
                    </button>
                    <button onClick={fetchUsers} className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800" title="Refresh List">
                        <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                    </button>
                </div>
            </div>

            <input aria-label="Cari user" placeholder="Cari nama atau username..." value={search} onChange={e => { setPage(1); setSearch(e.target.value); }} className="w-full max-w-sm px-3 py-2 rounded-xl border border-slate-700 bg-slate-900 text-white text-sm" />
            <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                    <thead>
                        <tr className="border-b border-slate-800 text-slate-400 uppercase font-semibold">
                            <th className="pb-3 pl-2">Name & Username</th>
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
                    <tbody className="divide-y divide-slate-800/60 font-medium">
                        {users.map((u) => {
                            const isCurrent = u.id === currentUser?.id;
                            return (<tr key={u.id} className="hover:bg-slate-800/30 transition">
                                <td className="py-3 pl-2">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-8 h-8 rounded-lg bg-teal-500/20 text-teal-300 border border-teal-500/30 flex items-center justify-center font-bold text-xs">
                                            {u.name[0]?.toUpperCase()}
                                        </div>
                                        <div>
                                            <div className="font-bold text-white flex items-center gap-1.5">
                                                <span>{u.name}</span>
                                                {isCurrent && (<span className="text-[10px] px-1.5 py-0.2 rounded bg-teal-950 text-teal-300 border border-teal-800 font-semibold">
                                                    You
                                                </span>)}
                                            </div>
                                            <span className="font-mono text-slate-400 text-[11px]">@{u.username}</span>
                                        </div>
                                    </div>
                                </td>
                                <td className="py-3">
                                    {u.employee_id ? (<span className="font-mono text-xs font-bold text-white bg-slate-800/90 px-2 py-1 rounded border border-slate-700">
                                        {u.employee_id}
                                    </span>) : (<span className="text-slate-500 italic text-[11px]">-</span>)}
                                </td>
                                <td className="py-3">
                                    {u.assigned_computer_code ? (<div className="flex items-center gap-1.5">
                                        <Monitor className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                                        <span className="font-mono text-xs font-bold text-teal-300 bg-teal-950/70 px-2 py-0.5 rounded border border-teal-800">
                                            {u.assigned_computer_code}
                                        </span>
                                    </div>) : (<span className="text-slate-500 text-[11px] italic">All Workstations</span>)}
                                </td>
                                <td className="py-3 text-slate-300 font-mono text-[11px]">
                                    {u.email || '-'}
                                </td>
                                <td className="py-3">
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono ${u.permissions?.includes('role.manage')
                                        ? 'bg-purple-950 text-purple-300 border border-purple-800'
                                        : 'bg-slate-800 text-slate-300 border border-slate-700'}`}>
                                        {u.role_name} {u.is_active === false ? '(nonaktif)' : ''}
                                    </span>
                                </td>
                                <td className="py-3">
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono tracking-wider ${u.plant === 'GIIC'
                                        ? 'bg-amber-950/80 text-amber-300 border border-amber-800'
                                        : 'bg-cyan-950/80 text-cyan-300 border border-cyan-800'}`}>
                                        {u.plant || 'KIIC'}
                                    </span>
                                </td>
                                <td className="py-3">
                                    <div className="flex items-center gap-2">
                                        {u.mfa_enabled ? (<span className="flex items-center gap-1 text-[11px] text-emerald-400 font-semibold">
                                            <ShieldCheck className="w-3.5 h-3.5" />
                                            <span>Enabled</span>
                                        </span>) : (<span className="flex items-center gap-1 text-[11px] text-slate-500">
                                            <ShieldAlert className="w-3.5 h-3.5" />
                                            <span>Disabled</span>
                                        </span>)}
                                        {u.mfa_enabled && (<button onClick={() => promptResetMfa(u)} className="text-[10px] text-amber-400 hover:text-amber-300 underline font-medium ml-1" title="Reset MFA if user lost authenticator device">
                                            Reset MFA
                                        </button>)}
                                    </div>
                                </td>
                                <td className="py-3 text-slate-400 font-mono text-[11px]">
                                    {new Date(u.created_at).toLocaleDateString('en-US')}
                                </td>
                                <td className="py-3 pr-2 text-right">
                                    <div className="flex items-center justify-end gap-1.5">
                                        <button onClick={() => openEditModal(u)} className="p-1.5 text-slate-400 hover:text-teal-400 rounded-lg hover:bg-slate-800 transition" title="Edit User Details & Assigned Line">
                                            <Edit className="w-4 h-4" />
                                        </button>
                                        <button onClick={() => promptResetLockout(u)} className="p-1.5 text-slate-400 hover:text-emerald-400 rounded-lg hover:bg-slate-800 transition" title="Reset Login Wait Time / Rate Limit (Buka Kunci Tunggu 5 Menit)">
                                            <Unlock className="w-4 h-4" />
                                        </button>
                                        <button onClick={() => {
                                            setSelectedUser(u);
                                            setNewPassword('');
                                            setIsPasswordModalOpen(true);
                                        }} className="p-1.5 text-slate-400 hover:text-amber-400 rounded-lg hover:bg-slate-800 transition" title="Reset Password">
                                            <KeyRound className="w-4 h-4" />
                                        </button>
                                        {!isCurrent && (<button onClick={() => promptDeleteUser(u)} className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition" title="Delete User">
                                            <Trash2 className="w-4 h-4" />
                                        </button>)}
                                    </div>
                                </td>
                            </tr>);
                        })}
                    </tbody>
                </table>
            </div>
        </div>

        {canManage && <div className="flex items-center justify-between text-sm text-slate-400">
            <span>Halaman {page} · {total} user</span>
            <div className="flex gap-3">
                <button disabled={page === 1 || isLoading} onClick={() => setPage(page - 1)} className="px-3 py-2 border border-slate-700 rounded-lg disabled:opacity-40">Sebelumnya</button>
                <button disabled={page * 20 >= total || isLoading} onClick={() => setPage(page + 1)} className="px-3 py-2 border border-slate-700 rounded-lg disabled:opacity-40">Berikutnya</button>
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
                            <option value="" disabled>Pilih role aktif</option>{roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">Plant Location *</label>
                        <select value={plant} onChange={(e) => setPlant(e.target.value as 'KIIC' | 'GIIC')} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500 font-semibold">
                            <option value="KIIC">KIIC (Karawang)</option>
                            <option value="GIIC">GIIC (Cikarang)</option>
                        </select>
                        <p className="text-[11px] text-slate-400 mt-1">
                            Operational user plant location (standardized: KIIC or GIIC).
                        </p>
                    </div>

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
                            <option value="" disabled>Pilih role aktif</option>{roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                            {!roles.some(r => r.id === editRole) && editRole > 0 && <option value={editRole} disabled>{users.find(u => u.id === editUserId)?.role_name} (nonaktif — pilih role aktif)</option>}</select>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">Plant Location *</label>
                        <select value={editPlant} onChange={(e) => setEditPlant(e.target.value as 'KIIC' | 'GIIC')} className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500 font-semibold">
                            <option value="KIIC">KIIC (Karawang)</option>
                            <option value="GIIC">GIIC (Cikarang)</option>
                        </select>
                    </div>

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
