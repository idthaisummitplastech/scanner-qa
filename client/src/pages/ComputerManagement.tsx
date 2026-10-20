import React, { useState, useEffect } from 'react';
import { apiRequest } from '../utils/api';
import { Computer } from '../types';
import { useStation } from '../context/StationContext';
import { ConfirmModal } from '../components/ConfirmModal';
import { 
  Monitor, 
  Plus, 
  Edit3, 
  Trash2, 
  X, 
  CheckCircle2, 
  AlertCircle, 
  RefreshCw, 
  MapPin, 
  Scan,
  Lock,
  Unlock,
  Wifi
} from 'lucide-react';

export const ComputerManagement: React.FC = () => {
  const { computerCode: activeStationCode, setStation, detectStationByIp } = useStation();
  const [computers, setComputers] = useState<Computer[]>([]);
  const [currentClientIp, setCurrentClientIp] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [selectedComp, setSelectedComp] = useState<Computer | null>(null);

  // Confirm delete modal state
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    comp: Computer | null;
    isLoading: boolean;
  }>({
    isOpen: false,
    comp: null,
    isLoading: false,
  });

  // Form states
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [ipAddress, setIpAddress] = useState('');

  const [editName, setEditName] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editIpAddress, setEditIpAddress] = useState('');
  const [editActive, setEditActive] = useState(true);

  // Feedback
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const fetchComputers = async () => {
    setIsLoading(true);
    try {
      const res = await apiRequest<{ 
        success: boolean; 
        current_client_ip?: string;
        computers: Computer[] 
      }>('/computers');
      if (res.success) {
        setComputers(res.computers);
        if (res.current_client_ip) {
          setCurrentClientIp(res.current_client_ip);
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memuat stasiun komputer.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchComputers();
  }, []);

  const handleAddComputer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await apiRequest<{ success: boolean; message: string }>('/computers', {
        method: 'POST',
        body: JSON.stringify({
          computer_code: code.trim().toUpperCase(),
          name: name.trim(),
          location: location.trim(),
          ip_address: ipAddress.trim() || null,
        }),
      });

      if (res.success) {
        setSuccessMsg(res.message);
        setIsAddModalOpen(false);
        setCode('');
        setName('');
        setLocation('');
        setIpAddress('');
        await fetchComputers();
        await detectStationByIp();
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal menambahkan stasiun komputer.');
    }
  };

  const handleEditComputer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedComp) return;

    try {
      const res = await apiRequest<{ success: boolean; message: string }>(
        `/computers/${selectedComp.computer_code}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            name: editName.trim(),
            location: editLocation.trim(),
            ip_address: editIpAddress.trim() || null,
            is_active: editActive,
          }),
        }
      );

      if (res.success) {
        setSuccessMsg(res.message);
        setIsEditModalOpen(false);
        await fetchComputers();
        await detectStationByIp();
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memperbarui stasiun.');
    }
  };

  const promptDeleteComputer = (comp: Computer) => {
    setDeleteConfirm({
      isOpen: true,
      comp,
      isLoading: false,
    });
  };

  const handleExecuteDelete = async () => {
    if (!deleteConfirm.comp) return;
    setDeleteConfirm((prev) => ({ ...prev, isLoading: true }));

    try {
      const res = await apiRequest<{ success: boolean; message: string }>(
        `/computers/${deleteConfirm.comp.computer_code}`,
        { method: 'DELETE' }
      );
      if (res.success) {
        setSuccessMsg(res.message);
        await fetchComputers();
        await detectStationByIp();
      }
      setDeleteConfirm({ isOpen: false, comp: null, isLoading: false });
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal menghapus stasiun.');
      setDeleteConfirm((prev) => ({ ...prev, isLoading: false }));
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Manajemen Stasiun Komputer & Penguncian IP
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Penamaan Primary Key dan pengikatan alamat IP otomatis. Jika IP komputer terdaftar, stasiun akan otomatis dikunci agar tidak dapat dipindahkan oleh operator di lapangan.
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
          <Plus className="w-4 h-4" />
          <span>Tambah Stasiun Komputer</span>
        </button>
      </div>

      {/* Current IP Notice Banner */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-[#0f1d35] to-[#0c1427] border border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-teal-500/10 text-teal-400 border border-teal-500/20">
            <Wifi className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">
              Alamat IP Anda Saat Ini:
            </span>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="font-mono text-sm font-bold text-white bg-slate-900 px-2.5 py-0.5 rounded border border-slate-700">
                {currentClientIp || '127.0.0.1'}
              </span>
              <span className="text-xs text-slate-400">
                (Gunakan IP ini untuk mengunci stasiun komputer yang sedang Anda gunakan saat ini)
              </span>
            </div>
          </div>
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

      {/* Computers Table */}
      <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Monitor className="w-4 h-4 text-teal-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Daftar Stasiun Komputer Terdaftar ({computers.length})
            </h2>
          </div>

          <button
            onClick={fetchComputers}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 uppercase font-semibold">
                <th className="pb-3 pl-2">Kode Komputer (PK)</th>
                <th className="pb-3">Nama Stasiun</th>
                <th className="pb-3">Alamat IP Terikat (Kunci Otomatis)</th>
                <th className="pb-3">Lokasi / Line</th>
                <th className="pb-3">Total Scan</th>
                <th className="pb-3">Terakhir Aktif</th>
                <th className="pb-3">Status</th>
                <th className="pb-3 text-right pr-2">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-medium">
              {computers.map((c) => {
                const isActiveThisStation = c.computer_code === activeStationCode;
                const hasBoundIp = Boolean(c.ip_address);
                return (
                  <tr key={c.computer_code} className="hover:bg-slate-800/30 transition">
                    <td className="py-3.5 pl-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-teal-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                          {c.computer_code}
                        </span>
                        {isActiveThisStation && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-teal-950 text-teal-300 border border-teal-800 font-bold">
                            Digunakan PC Ini
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 text-white font-bold">
                      {c.name}
                    </td>
                    <td className="py-3.5">
                      {hasBoundIp ? (
                        <div className="flex items-center gap-1.5 font-mono text-[11px]">
                          <Lock className="w-3.5 h-3.5 text-amber-400" />
                          <span className="text-amber-300 font-bold bg-amber-950/40 px-2 py-0.5 rounded border border-amber-800/60">
                            {c.ip_address}
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-slate-500 text-[11px]">
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Tidak di-lock (Bebas)</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 text-slate-400 flex items-center gap-1.5">
                      {c.location ? (
                        <>
                          <MapPin className="w-3.5 h-3.5 text-slate-500" />
                          <span>{c.location}</span>
                        </>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="py-3.5 font-mono text-slate-300">
                      <div className="flex items-center gap-1">
                        <Scan className="w-3.5 h-3.5 text-teal-400" />
                        <span>{c.total_scans ?? 0}</span>
                        <span className="text-slate-500 text-[10px]">
                          ({c.today_scans ?? 0} hari ini)
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 font-mono text-slate-400 text-[11px]">
                      {c.last_seen_at ? new Date(c.last_seen_at).toLocaleString('id-ID') : '-'}
                    </td>
                    <td className="py-3.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          c.is_active
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {c.is_active ? 'Aktif' : 'Non-Aktif'}
                      </span>
                    </td>
                    <td className="py-3.5 pr-2 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setStation(c.computer_code, c.name)}
                          disabled={isActiveThisStation}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-[11px] font-semibold transition"
                          title="Jadikan stasiun aktif untuk browser ini"
                        >
                          Pilih
                        </button>
                        <button
                          onClick={() => {
                            setSelectedComp(c);
                            setEditName(c.name);
                            setEditLocation(c.location || '');
                            setEditIpAddress(c.ip_address || '');
                            setEditActive(c.is_active);
                            setIsEditModalOpen(true);
                          }}
                          className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
                          title="Edit Stasiun & Atur IP"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => promptDeleteComputer(c)}
                          className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition"
                          title="Hapus / Nonaktifkan Stasiun"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Tambah Stasiun Komputer */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-md rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
              <div className="flex items-center gap-3">
                <Monitor className="w-5 h-5 text-teal-400" />
                <h3 className="font-bold text-white text-base">Tambah Stasiun Baru</h3>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddComputer} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Kode Komputer / Primary Key (Wajib & Unik) *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Misal: PC-LINE-04"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nama Stasiun / Workstation *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Misal: QGate Station - Line 4 Painting"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              {/* IP Binding Field */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    Alamat IP Terikat (Kunci Otomatis)
                  </label>
                  {currentClientIp && (
                    <button
                      type="button"
                      onClick={() => setIpAddress(currentClientIp)}
                      className="text-[11px] text-teal-400 hover:text-teal-300 underline font-medium"
                    >
                      Gunakan IP PC Ini ({currentClientIp})
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="Contoh: 192.168.1.104 atau 127.0.0.1"
                  value={ipAddress}
                  onChange={(e) => setIpAddress(e.target.value.trim())}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  Jika diisi, browser dengan IP ini akan otomatis terkunci ke stasiun ini dan tidak dapat dipindahkan oleh operator.
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Lokasi / Line Pabrik
                </label>
                <input
                  type="text"
                  placeholder="Misal: Plant B - Area Quality Gate"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold"
                >
                  Simpan Stasiun
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Stasiun */}
      {isEditModalOpen && selectedComp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-md rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
              <div className="flex items-center gap-3">
                <Edit3 className="w-5 h-5 text-teal-400" />
                <h3 className="font-bold text-white text-base">Edit Stasiun & Konfigurasi IP</h3>
              </div>
              <button
                onClick={() => setIsEditModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEditComputer} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Kode Komputer (Primary Key)
                </label>
                <input
                  type="text"
                  disabled
                  value={selectedComp.computer_code}
                  className="w-full px-3.5 py-2.5 bg-slate-900/60 border border-slate-800 rounded-xl text-slate-400 font-mono text-sm cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nama Stasiun / Workstation *
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              {/* IP Binding Input */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    Alamat IP Terikat (Kunci Otomatis)
                  </label>
                  {currentClientIp && (
                    <button
                      type="button"
                      onClick={() => setEditIpAddress(currentClientIp)}
                      className="text-[11px] text-teal-400 hover:text-teal-300 underline font-medium"
                    >
                      Gunakan IP PC Ini ({currentClientIp})
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="Contoh: 192.168.1.101 atau kosongkan jika bebas"
                  value={editIpAddress}
                  onChange={(e) => setEditIpAddress(e.target.value.trim())}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  Kosongkan field ini jika ingin membebaskan stasiun (tidak dikunci ke IP mana pun).
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Lokasi / Line Pabrik
                </label>
                <input
                  type="text"
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="activeCheck"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-700 text-teal-600 focus:ring-0"
                />
                <label htmlFor="activeCheck" className="text-xs text-slate-300 cursor-pointer font-medium">
                  Stasiun Aktif
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold"
                >
                  Perbarui
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus/Arsip Stasiun */}
      <ConfirmModal
        isOpen={deleteConfirm.isOpen}
        title="Konfirmasi Hapus / Nonaktifkan Stasiun"
        itemName={deleteConfirm.comp ? `${deleteConfirm.comp.computer_code} - ${deleteConfirm.comp.name}` : undefined}
        itemSubtitle={deleteConfirm.comp ? `IP: ${deleteConfirm.comp.ip_address || 'Bebas / Tidak dikunci'} • Lokasi: ${deleteConfirm.comp.location || '-'}` : undefined}
        description="Apakah Anda yakin ingin menghapus atau menonaktifkan stasiun komputer ini?"
        warningText="Jika stasiun memiliki riwayat scan audit, sistem akan secara aman menonaktifkannya (arsip) tanpa merusak integritas riwayat log."
        confirmText="Ya, Hapus / Arsip"
        variant="danger"
        isLoading={deleteConfirm.isLoading}
        onClose={() => setDeleteConfirm({ isOpen: false, comp: null, isLoading: false })}
        onConfirm={handleExecuteDelete}
      />
    </div>
  );
};
