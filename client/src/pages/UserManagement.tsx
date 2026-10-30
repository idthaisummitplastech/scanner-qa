import React, { useState, useEffect } from 'react';
import { apiRequest, getToken } from '../utils/api';
import { User, Computer } from '../types';
import { useAuth } from '../context/AuthContext';
import { ConfirmModal } from '../components/ConfirmModal';
import { 
  Users, 
  UserPlus, 
  ShieldCheck, 
  ShieldAlert, 
  KeyRound, 
  Trash2, 
  Edit, 
  X, 
  AlertCircle, 
  CheckCircle2, 
  RefreshCw,
  Monitor,
  FileDown,
  FileUp,
  FileSpreadsheet,
  UploadCloud,
  Unlock
} from 'lucide-react';

export const UserManagement: React.FC = () => {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [computers, setComputers] = useState<Computer[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);

  // Bulk Import state
  const [bulkFile, setBulkFile] = useState<File | null>(null);
  const [isUploadingBulk, setIsUploadingBulk] = useState(false);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [bulkResult, setBulkResult] = useState<{
    inserted: number;
    skipped: number;
    errors: string[];
    message: string;
  } | null>(null);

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
  const [role, setRole] = useState<'operator' | 'admin'>('operator');
  const [plant, setPlant] = useState<'KIIC' | 'GIIC'>('KIIC');
  const [employeeId, setEmployeeId] = useState('');
  const [assignedComputerCode, setAssignedComputerCode] = useState('');

  // Edit Form states
  const [editUserId, setEditUserId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<'operator' | 'admin'>('operator');
  const [editPlant, setEditPlant] = useState<'KIIC' | 'GIIC'>('KIIC');
  const [editEmployeeId, setEditEmployeeId] = useState('');
  const [editAssignedComputerCode, setEditAssignedComputerCode] = useState('');

  // Reset Password state
  const [newPassword, setNewPassword] = useState('');

  // Alerts
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const fetchUsers = async () => {
    setIsLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; users: User[] }>('/users');
      if (res.success) {
        setUsers(res.users);
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to load user list.');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchComputers = async () => {
    try {
      const res = await apiRequest<{ success: boolean; computers: Computer[] }>('/scan/computers');
      if (res.success) {
        setComputers(res.computers);
        if (!assignedComputerCode && res.computers.length > 0) {
          setAssignedComputerCode(res.computers[0].computer_code);
        }
      }
    } catch (err) {
      console.warn('Failed to load computers list:', err);
    }
  };

  useEffect(() => {
    fetchUsers();
    fetchComputers();
  }, []);

  const handleDownloadTemplate = async () => {
    try {
      setIsDownloadingTemplate(true);
      setErrorMsg('');
      const token = getToken();
      const res = await fetch('/api/users/template', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Gagal mengunduh template Excel.');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Template_Bulk_User_QGate.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Gagal mengunduh template.');
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkFile) {
      setErrorMsg('Silakan pilih file Excel (.xlsx) terlebih dahulu.');
      return;
    }

    try {
      setIsUploadingBulk(true);
      setErrorMsg('');
      setBulkResult(null);

      const formData = new FormData();
      formData.append('file', bulkFile);

      const res = await apiRequest<{
        success: boolean;
        message: string;
        inserted: number;
        skipped: number;
        errors: string[];
      }>('/users/bulk-import', {
        method: 'POST',
        body: formData,
      });

      setBulkResult({
        inserted: res.inserted,
        skipped: res.skipped,
        errors: res.errors || [],
        message: res.message,
      });

      if (res.inserted > 0) {
        setSuccessMsg(res.message);
        fetchUsers();
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Gagal mengimpor file Excel.');
    } finally {
      setIsUploadingBulk(false);
    }
  };

  const openAddModal = () => {
    setErrorMsg('');
    setSuccessMsg('');
    setName('');
    setUsername('');
    setEmail('');
    setPassword('');
    setRole('operator');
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
    setEditEmail(u.email);
    setEditRole(u.role);
    setEditPlant((u.plant as 'KIIC' | 'GIIC') || 'KIIC');
    setEditEmployeeId(u.employee_id || '');
    setEditAssignedComputerCode(u.assigned_computer_code || '');
    setIsEditModalOpen(true);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (role === 'operator' && !employeeId.trim()) {
      setErrorMsg('Employee ID is required for operator accounts (e.g. 1530.09.26).');
      return;
    }

    const trimmedPassword = password.trim();
    if (trimmedPassword && trimmedPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }

    try {
      const res = await apiRequest<{ success: boolean; message: string }>('/users', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim() || employeeId.trim(),
          email: email.trim(),
          name: name.trim(),
          password: trimmedPassword || undefined,
          role,
          plant,
          employee_id: employeeId.trim() || undefined,
          assigned_computer_code: assignedComputerCode.trim() || undefined,
        }),
      });

      if (res.success) {
        setSuccessMsg(res.message);
        setIsAddModalOpen(false);
        fetchUsers();
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to add new user.');
    }
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUserId) return;
    setErrorMsg('');
    setSuccessMsg('');

    if (editRole === 'operator' && !editEmployeeId.trim()) {
      setErrorMsg('Employee ID is required for operator accounts (e.g. 1530.09.26).');
      return;
    }

    if (!editUsername.trim()) {
      setErrorMsg('Username is required.');
      return;
    }

    try {
      const res = await apiRequest<{ success: boolean; message: string }>(`/users/${editUserId}`, {
        method: 'PUT',
        body: JSON.stringify({
          username: editUsername.trim(),
          name: editName.trim(),
          email: editEmail.trim(),
          role: editRole,
          plant: editPlant,
          employee_id: editEmployeeId.trim() || null,
          assigned_computer_code: editAssignedComputerCode.trim() || null,
        }),
      });

      if (res.success) {
        setSuccessMsg(res.message);
        setIsEditModalOpen(false);
        fetchUsers();
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to update user.');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;

    const trimmedNewPassword = newPassword.trim();
    if (trimmedNewPassword && trimmedNewPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters long.');
      return;
    }

    try {
      const res = await apiRequest<{ success: boolean; message: string }>(
        `/users/${selectedUser.id}/reset-password`,
        {
          method: 'PUT',
          body: JSON.stringify({ new_password: trimmedNewPassword || undefined }),
        }
      );

      if (res.success) {
        setSuccessMsg(res.message);
        setIsPasswordModalOpen(false);
        setNewPassword('');
        setSelectedUser(null);
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to reset password.');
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
    if (user.id === currentUser?.id) {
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
    if (!confirmAction.user) return;
    setConfirmAction((prev) => ({ ...prev, isLoading: true }));

    try {
      if (confirmAction.type === 'delete') {
        const res = await apiRequest<{ success: boolean; message: string }>(`/users/${confirmAction.user.id}`, {
          method: 'DELETE',
        });
        if (res.success) {
          setSuccessMsg(res.message);
          await fetchUsers();
        }
      } else {
        const res = await apiRequest<{ success: boolean; message: string }>(`/users/${confirmAction.user.id}/reset-mfa`, {
          method: 'PUT',
        });
        if (res.success) {
          setSuccessMsg(res.message);
          await fetchUsers();
        }
      }
      setConfirmAction({ isOpen: false, type: 'delete', user: null, isLoading: false });
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to process user action.');
      setConfirmAction((prev) => ({ ...prev, isLoading: false }));
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            User Management (Administrator Only)
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Manage Quality Gate operator permissions, Employee IDs, assigned PC line workstations, and passwords.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleDownloadTemplate}
            disabled={isDownloadingTemplate}
            className="px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-slate-200 rounded-xl text-xs font-semibold transition flex items-center gap-2 border border-slate-700 shadow-sm"
            title="Download Template Excel (.xlsx) dengan petunjuk pengisian"
          >
            <FileDown className="w-4 h-4 text-teal-400" />
            <span>{isDownloadingTemplate ? 'Mengunduh...' : 'Template Excel'}</span>
          </button>

          <button
            onClick={() => {
              setBulkFile(null);
              setBulkResult(null);
              setIsBulkModalOpen(true);
            }}
            className="px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-teal-300 rounded-xl text-xs font-semibold transition flex items-center gap-2 border border-teal-500/40 shadow-sm"
          >
            <FileUp className="w-4 h-4 text-teal-400" />
            <span>Import Excel</span>
          </button>

          <button
            onClick={openAddModal}
            className="px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-teal-900/40"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add New User</span>
          </button>
        </div>
      </div>

      {/* Global Alerts */}
      {errorMsg && (
        <div className="p-3.5 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 rounded-xl text-xs flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Users Table */}
      <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Registered Users ({users.length})
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={promptResetAllLockouts}
              className="px-2.5 py-1 text-[11px] font-semibold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded-lg flex items-center gap-1.5 transition"
              title="Reset all login wait time & rate limits for all users/stations"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Reset All Lockouts</span>
            </button>
            <button
              onClick={fetchUsers}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              title="Refresh List"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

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
                return (
                  <tr key={u.id} className="hover:bg-slate-800/30 transition">
                    <td className="py-3 pl-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-teal-500/20 text-teal-300 border border-teal-500/30 flex items-center justify-center font-bold text-xs">
                          {u.name[0]?.toUpperCase()}
                        </div>
                        <div>
                          <div className="font-bold text-white flex items-center gap-1.5">
                            <span>{u.name}</span>
                            {isCurrent && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-teal-950 text-teal-300 border border-teal-800 font-semibold">
                                You
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-slate-400 text-[11px]">@{u.username}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3">
                      {u.employee_id ? (
                        <span className="font-mono text-xs font-bold text-white bg-slate-800/90 px-2 py-1 rounded border border-slate-700">
                          {u.employee_id}
                        </span>
                      ) : (
                        <span className="text-slate-500 italic text-[11px]">-</span>
                      )}
                    </td>
                    <td className="py-3">
                      {u.assigned_computer_code ? (
                        <div className="flex items-center gap-1.5">
                          <Monitor className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                          <span className="font-mono text-xs font-bold text-teal-300 bg-teal-950/70 px-2 py-0.5 rounded border border-teal-800">
                            {u.assigned_computer_code}
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-500 text-[11px] italic">All Workstations</span>
                      )}
                    </td>
                    <td className="py-3 text-slate-300 font-mono text-[11px]">
                      {u.email || '-'}
                    </td>
                    <td className="py-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono ${
                          u.role === 'admin'
                            ? 'bg-purple-950 text-purple-300 border border-purple-800'
                            : 'bg-slate-800 text-slate-300 border border-slate-700'
                        }`}
                      >
                        {u.role}
                      </span>
                    </td>
                    <td className="py-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono tracking-wider ${
                          u.plant === 'GIIC'
                            ? 'bg-amber-950/80 text-amber-300 border border-amber-800'
                            : 'bg-cyan-950/80 text-cyan-300 border border-cyan-800'
                        }`}
                      >
                        {u.plant || 'KIIC'}
                      </span>
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        {u.mfa_enabled ? (
                          <span className="flex items-center gap-1 text-[11px] text-emerald-400 font-semibold">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Enabled</span>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-[11px] text-slate-500">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>Disabled</span>
                          </span>
                        )}
                        {u.mfa_enabled && (
                          <button
                            onClick={() => promptResetMfa(u)}
                            className="text-[10px] text-amber-400 hover:text-amber-300 underline font-medium ml-1"
                            title="Reset MFA if user lost authenticator device"
                          >
                            Reset MFA
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 text-slate-400 font-mono text-[11px]">
                      {new Date(u.created_at).toLocaleDateString('en-US')}
                    </td>
                    <td className="py-3 pr-2 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => openEditModal(u)}
                          className="p-1.5 text-slate-400 hover:text-teal-400 rounded-lg hover:bg-slate-800 transition"
                          title="Edit User Details & Assigned Line"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => promptResetLockout(u)}
                          className="p-1.5 text-slate-400 hover:text-emerald-400 rounded-lg hover:bg-slate-800 transition"
                          title="Reset Login Wait Time / Rate Limit (Buka Kunci Tunggu 5 Menit)"
                        >
                          <Unlock className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => {
                            setSelectedUser(u);
                            setNewPassword('');
                            setIsPasswordModalOpen(true);
                          }}
                          className="p-1.5 text-slate-400 hover:text-amber-400 rounded-lg hover:bg-slate-800 transition"
                          title="Reset Password"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        {!isCurrent && (
                          <button
                            onClick={() => promptDeleteUser(u)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition"
                            title="Delete User"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Add New User */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in overflow-y-auto">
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
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              {errorMsg && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Account Role *</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as 'operator' | 'admin')}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                >
                  <option value="operator">Operator (Line Inspection - Scoped to Assigned PC)</option>
                  <option value="admin">Administrator (Full Access & User Management)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Plant Location *</label>
                <select
                  value={plant}
                  onChange={(e) => setPlant(e.target.value as 'KIIC' | 'GIIC')}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500 font-semibold"
                >
                  <option value="KIIC">KIIC (Karawang)</option>
                  <option value="GIIC">GIIC (Cikarang)</option>
                </select>
                <p className="text-[11px] text-slate-400 mt-1">
                  Lokasi plant operasional user (terstandarisasi: KIIC atau GIIC).
                </p>
              </div>

              {role === 'operator' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Employee ID * <span className="text-teal-400 font-normal font-mono">(Login ID, e.g. 1530.09.26)</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="1530.09.26"
                    value={employeeId}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      setEmployeeId(val);
                      if (!username || username === employeeId) {
                        setUsername(val);
                      }
                    }}
                    className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Operators log in directly using this Employee ID.
                  </p>
                </div>
              )}

              {role === 'operator' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Assigned PC Line / Workstation *
                  </label>
                  <select
                    value={assignedComputerCode}
                    onChange={(e) => setAssignedComputerCode(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                  >
                    <option value="">-- Select Workstation / PC Line --</option>
                    {computers.map((comp) => (
                      <option key={comp.computer_code} value={comp.computer_code}>
                        {comp.computer_code} - {comp.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Operator will only be able to view and export inspection logs from this workstation.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. John Doe / Line 1 Inspector"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              {role === 'admin' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Username *</label>
                  <input
                    type="text"
                    required
                    placeholder="admin_john"
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                    className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Company Email {role === 'operator' ? '(Optional)' : '*'}
                </label>
                <input
                  type="email"
                  required={role === 'admin'}
                  placeholder={role === 'operator' ? 'operator@itsp.co.id (optional)' : 'admin@itsp.co.id'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-300">Initial Password (Optional)</label>
                  {password && (
                    <button
                      type="button"
                      onClick={() => setPassword('')}
                      className="text-[11px] text-slate-400 hover:text-rose-400 underline"
                    >
                      Kosongkan untuk memakai password default sistem
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="Kosongkan untuk memakai password default sistem"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Kosongkan untuk memakai password default sistem. Pengguna wajib mengganti password saat login pertama.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-teal-900/40"
                >
                  Save User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit User */}
      {isEditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in overflow-y-auto">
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
              <button
                onClick={() => setIsEditModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateUser} className="p-6 space-y-4">
              {errorMsg && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Account Role *</label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as 'operator' | 'admin')}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                >
                  <option value="operator">Operator (Line Inspection - Scoped to Assigned PC)</option>
                  <option value="admin">Administrator (Full Access & User Management)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Plant Location *</label>
                <select
                  value={editPlant}
                  onChange={(e) => setEditPlant(e.target.value as 'KIIC' | 'GIIC')}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500 font-semibold"
                >
                  <option value="KIIC">KIIC (Karawang)</option>
                  <option value="GIIC">GIIC (Cikarang)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Employee ID {editRole === 'operator' ? '*' : '(Optional for Admin)'}
                </label>
                <input
                  type="text"
                  placeholder="e.g. 1530.09.26"
                  required={editRole === 'operator'}
                  value={editEmployeeId}
                  onChange={(e) => setEditEmployeeId(e.target.value.trim())}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Assigned PC Line / Workstation
                </label>
                <select
                  value={editAssignedComputerCode}
                  onChange={(e) => setEditAssignedComputerCode(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                >
                  <option value="">-- All Workstations / None --</option>
                  {computers.map((comp) => (
                    <option key={comp.computer_code} value={comp.computer_code}>
                      {comp.computer_code} - {comp.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Username * <span className="text-teal-400 font-normal font-mono">(Login ID)</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. admin_zehan"
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Digunakan untuk login ke sistem.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Company Email</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-teal-900/40"
                >
                  Update User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Reset Password */}
      {isPasswordModalOpen && selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
              <div className="flex items-center gap-3">
                <KeyRound className="w-5 h-5 text-amber-400" />
                <h3 className="font-bold text-white text-base">Reset Password</h3>
              </div>
              <button
                onClick={() => setIsPasswordModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleResetPassword} className="p-6 space-y-4">
              {errorMsg && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <p className="text-xs text-slate-300">
                Resetting password for account <strong className="text-teal-400 font-mono">@{selectedUser.username}</strong> ({selectedUser.name})
                {selectedUser.employee_id && (
                  <span> • Employee ID: <strong className="text-white font-mono">{selectedUser.employee_id}</strong></span>
                )}:
              </p>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-300">New Password (Optional, Min 8 Chars)</label>
                  {newPassword && (
                    <button
                      type="button"
                      onClick={() => setNewPassword('')}
                      className="text-[11px] text-slate-400 hover:text-rose-400 underline"
                    >
                      Kosongkan untuk memakai password default sistem
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  autoFocus
                  placeholder="Kosongkan untuk memakai password default sistem"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Kosongkan untuk memakai password default sistem. Pengguna wajib mengganti password saat login berikutnya.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsPasswordModalOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold"
                >
                  Reset Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Bulk Import Users (Excel) */}
      {isBulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-teal-500/10 text-teal-400 rounded-xl border border-teal-500/20">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Bulk Import Users</h3>
                  <p className="text-xs text-slate-400">Upload data user sekaligus melalui file Excel (.xlsx)</p>
                </div>
              </div>
              <button
                onClick={() => setIsBulkModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleBulkImport} className="p-6 space-y-4">
              {errorMsg && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2 text-xs text-slate-300">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-teal-300 flex items-center gap-1.5">
                    <FileDown className="w-3.5 h-3.5" />
                    Belum punya format Excel-nya?
                  </span>
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    disabled={isDownloadingTemplate}
                    className="text-xs text-teal-400 hover:text-teal-300 underline font-semibold"
                  >
                    Download Template
                  </button>
                </div>
                <ul className="list-disc pl-4 space-y-1 text-slate-400 text-[11px]">
                  <li><strong>Role:</strong> Isi <code>operator</code> atau <code>admin</code>.</li>
                  <li><strong>Plant:</strong> Wajib diisi <code>KIIC</code> atau <code>GIIC</code>.</li>
                  <li><strong>Assigned PC Line:</strong> Opsional. Boleh dikosongkan jika operator tidak dibatasi ke workstation tertentu.</li>
                  <li><strong>Password:</strong> Wajib diisi (minimal 8 karakter, kombinasi huruf besar, huruf kecil, angka, dan karakter khusus).</li>
                </ul>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-2">Pilih File Excel (.xlsx)</label>
                <label className="border-2 border-dashed border-slate-700 hover:border-teal-500 rounded-2xl p-6 flex flex-col items-center justify-center cursor-pointer bg-slate-900/50 hover:bg-slate-900 transition">
                  <UploadCloud className="w-8 h-8 text-teal-400 mb-2" />
                  <span className="text-xs font-semibold text-white">
                    {bulkFile ? bulkFile.name : 'Klik untuk memilih file Excel (.xlsx)'}
                  </span>
                  <span className="text-[11px] text-slate-500 mt-1">
                    {bulkFile ? `${(bulkFile.size / 1024).toFixed(1)} KB` : 'Format file Excel .xlsx atau .xls'}
                  </span>
                  <input
                    type="file"
                    accept=".xlsx, .xls"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        setBulkFile(e.target.files[0]);
                        setBulkResult(null);
                      }
                    }}
                  />
                </label>
              </div>

              {/* Import Results Summary */}
              {bulkResult && (
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-bold text-white">{bulkResult.message}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs pt-1">
                    <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                      Ditambahkan: {bulkResult.inserted}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                      Dilewati: {bulkResult.skipped}
                    </span>
                  </div>
                  {bulkResult.errors.length > 0 && (
                    <div className="mt-2 max-h-32 overflow-y-auto space-y-1 text-[11px] text-amber-300/90 bg-amber-950/20 p-2.5 rounded-lg border border-amber-900/30">
                      {bulkResult.errors.map((err, idx) => (
                        <div key={idx}>• {err}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsBulkModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={!bulkFile || isUploadingBulk}
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-teal-900/40"
                >
                  {isUploadingBulk ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Mengimpor...</span>
                    </>
                  ) : (
                    <>
                      <FileUp className="w-4 h-4" />
                      <span>Upload & Import Users</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Centralized Confirmation Modal */}
      <ConfirmModal
        isOpen={confirmAction.isOpen}
        title={confirmAction.type === 'delete' ? 'Confirm User Deletion' : 'Confirm MFA Reset'}
        itemName={confirmAction.user ? `${confirmAction.user.name} (@${confirmAction.user.username})` : undefined}
        itemSubtitle={confirmAction.user ? `Role: ${confirmAction.user.role.toUpperCase()} • ${confirmAction.user.employee_id ? `ID: ${confirmAction.user.employee_id}` : confirmAction.user.email}` : undefined}
        description={
          confirmAction.type === 'delete'
            ? 'Are you sure you want to permanently delete this user account from the database?'
            : 'Are you sure you want to disable and reset Google Authenticator MFA for this user?'
        }
        warningText={
          confirmAction.type === 'delete'
            ? 'This action is permanent. The user will no longer be able to log in to the workstation or admin portal.'
            : 'The user will be required to reconfigure Google Authenticator during their next login.'
        }
        confirmText={confirmAction.type === 'delete' ? 'Yes, Delete User' : 'Yes, Reset MFA'}
        variant={confirmAction.type === 'delete' ? 'danger' : 'warning'}
        isLoading={confirmAction.isLoading}
        onClose={() => setConfirmAction({ isOpen: false, type: 'delete', user: null, isLoading: false })}
        onConfirm={handleExecuteConfirm}
      />
    </div>
  );
};
