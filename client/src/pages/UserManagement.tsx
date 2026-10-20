import React, { useState, useEffect } from 'react';
import { apiRequest } from '../utils/api';
import { User } from '../types';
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
  Lock,
  Mail,
  Shield
} from 'lucide-react';

export const UserManagement: React.FC = () => {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);

  // Confirm modal state
  const [confirmAction, setConfirmAction] = useState<{
    isOpen: boolean;
    type: 'delete' | 'reset-mfa';
    user: User | null;
    isLoading: boolean;
  }>({
    isOpen: false,
    type: 'delete',
    user: null,
    isLoading: false,
  });

  // Form states
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'operator' | 'admin'>('operator');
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
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memuat daftar pengguna.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await apiRequest<{ success: boolean; message: string }>('/users', {
        method: 'POST',
        body: JSON.stringify({ username, email, name, password, role }),
      });

      if (res.success) {
        setSuccessMsg(res.message);
        setIsAddModalOpen(false);
        setUsername('');
        setEmail('');
        setName('');
        setPassword('');
        setRole('operator');
        fetchUsers();
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal menambahkan pengguna baru.');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !newPassword) return;

    try {
      const res = await apiRequest<{ success: boolean; message: string }>(
        `/users/${selectedUser.id}/reset-password`,
        {
          method: 'PUT',
          body: JSON.stringify({ new_password: newPassword }),
        }
      );

      if (res.success) {
        setSuccessMsg(res.message);
        setIsPasswordModalOpen(false);
        setNewPassword('');
        setSelectedUser(null);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal mereset password.');
    }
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
      setErrorMsg('Anda tidak dapat menghapus akun Anda sendiri yang sedang aktif.');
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
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memproses tindakan pengguna.');
      setConfirmAction((prev) => ({ ...prev, isLoading: false }));
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Manajemen Pengguna (Khusus Administrator)
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Kelola hak akses petugas Quality Gate, reset kata sandi, dan atur status autentikasi 2-faktor (MFA).
          </p>
        </div>

        <button
          onClick={() => {
            setErrorMsg('');
            setSuccessMsg('');
            setIsAddModalOpen(true);
          }}
          className="px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-teal-900/40"
        >
          <UserPlus className="w-4 h-4" />
          <span>Tambah Pengguna Baru</span>
        </button>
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
              Daftar Pengguna Terdaftar ({users.length})
            </h2>
          </div>

          <button
            onClick={fetchUsers}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 uppercase font-semibold">
                <th className="pb-3 pl-2">Nama & Username</th>
                <th className="pb-3">Email</th>
                <th className="pb-3">Peran / Role</th>
                <th className="pb-3">Status MFA</th>
                <th className="pb-3">Terdaftar</th>
                <th className="pb-3 text-right pr-2">Aksi</th>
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
                                Anda
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-slate-400 text-[11px]">@{u.username}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 text-slate-300 font-mono text-[11px]">
                      {u.email}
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
                      <div className="flex items-center gap-2">
                        {u.mfa_enabled ? (
                          <span className="flex items-center gap-1 text-[11px] text-emerald-400 font-semibold">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Aktif</span>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-[11px] text-slate-500">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>Belum Aktif</span>
                          </span>
                        )}
                        {u.mfa_enabled && (
                          <button
                            onClick={() => promptResetMfa(u)}
                            className="text-[10px] text-amber-400 hover:text-amber-300 underline font-medium ml-1"
                            title="Reset MFA jika pengguna kehilangan HP"
                          >
                            Reset MFA
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 text-slate-400 font-mono text-[11px]">
                      {new Date(u.created_at).toLocaleDateString('id-ID')}
                    </td>
                    <td className="py-3 pr-2 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => {
                            setSelectedUser(u);
                            setNewPassword('');
                            setIsPasswordModalOpen(true);
                          }}
                          className="p-1.5 text-slate-400 hover:text-teal-400 rounded-lg hover:bg-slate-800 transition"
                          title="Reset Password"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        {!isCurrent && (
                          <button
                            onClick={() => promptDeleteUser(u)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition"
                            title="Hapus Pengguna"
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

      {/* Modal: Tambah User Baru */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-md rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-teal-500/10 text-teal-400 rounded-xl border border-teal-500/20">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Tambah Pengguna Baru</h3>
                  <p className="text-xs text-slate-400">Buat akun untuk petugas inspeksi / admin</p>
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
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Nama Lengkap *</label>
                <input
                  type="text"
                  required
                  placeholder="Misal: John Doe"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Username *</label>
                <input
                  type="text"
                  required
                  placeholder="johndoe"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Email Perusahaan *</label>
                <input
                  type="email"
                  required
                  placeholder="john.doe@itsp.co.id"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Password Sementara *</label>
                <input
                  type="password"
                  required
                  placeholder="Minimal 6 karakter"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Peran Akun (Role) *</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                >
                  <option value="operator">Operator (Inspeksi & Scan)</option>
                  <option value="admin">Administrator (Hak Akses Penuh)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition"
                >
                  Simpan Pengguna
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
                <KeyRound className="w-5 h-5 text-teal-400" />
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
              <p className="text-xs text-slate-300">
                Mereset kata sandi untuk akun <strong className="text-teal-400 font-mono">@{selectedUser.username}</strong> ({selectedUser.name}):
              </p>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Password Baru (Min 6 Karakter) *
                </label>
                <input
                  type="password"
                  required
                  autoFocus
                  placeholder="••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsPasswordModalOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold"
                >
                  Perbarui Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Terpusat */}
      <ConfirmModal
        isOpen={confirmAction.isOpen}
        title={confirmAction.type === 'delete' ? 'Konfirmasi Hapus Pengguna' : 'Konfirmasi Reset MFA'}
        itemName={confirmAction.user ? `${confirmAction.user.name} (@${confirmAction.user.username})` : undefined}
        itemSubtitle={confirmAction.user ? `Peran: ${confirmAction.user.role.toUpperCase()} • Email: ${confirmAction.user.email}` : undefined}
        description={
          confirmAction.type === 'delete'
            ? 'Apakah Anda yakin ingin menghapus akun pengguna ini secara permanen dari database?'
            : 'Apakah Anda yakin ingin menonaktifkan dan mereset Google Authenticator MFA untuk pengguna ini?'
        }
        warningText={
          confirmAction.type === 'delete'
            ? 'Tindakan ini permanen. Pengguna tidak akan dapat login lagi ke portal stasiun atau admin.'
            : 'Pengguna harus mengonfigurasi ulang aplikasi Google Authenticator saat login berikutnya.'
        }
        confirmText={confirmAction.type === 'delete' ? 'Ya, Hapus Pengguna' : 'Ya, Reset MFA'}
        variant={confirmAction.type === 'delete' ? 'danger' : 'warning'}
        isLoading={confirmAction.isLoading}
        onClose={() => setConfirmAction({ isOpen: false, type: 'delete', user: null, isLoading: false })}
        onConfirm={handleExecuteConfirm}
      />
    </div>
  );
};
