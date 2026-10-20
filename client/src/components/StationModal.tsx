import React, { useState } from 'react';
import { useStation } from '../context/StationContext';
import { Monitor, Check, Plus, X, Lock, Unlock, ShieldAlert } from 'lucide-react';

export const StationModal: React.FC = () => {
  const { 
    computerCode, 
    computerName, 
    clientIp, 
    isLockedByIp, 
    availableStations, 
    setStation, 
    isModalOpen, 
    setIsModalOpen 
  } = useStation();

  const [customCode, setCustomCode] = useState('');
  const [customName, setCustomName] = useState('');
  const [isAddingNew, setIsAddingNew] = useState(false);

  if (!isModalOpen) return null;

  const handleSelectExisting = (code: string, name: string) => {
    if (isLockedByIp) return;
    setStation(code, name);
  };

  const handleAddNew = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedByIp) return;
    if (!customCode.trim() || !customName.trim()) return;
    setStation(customCode.trim().toUpperCase(), customName.trim());
    setIsAddingNew(false);
    setCustomCode('');
    setCustomName('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
      <div className="bg-[#0f172a] border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-xl border ${isLockedByIp ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' : 'bg-teal-500/10 text-teal-400 border-teal-500/20'}`}>
              {isLockedByIp ? <Lock className="w-5 h-5" /> : <Monitor className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="font-bold text-white text-base">Identitas Komputer / Stasiun</h3>
              <p className="text-xs text-slate-400">
                {isLockedByIp 
                  ? 'Stasiun terkunci otomatis berdasarkan Alamat IP' 
                  : 'Pilih atau daftarkan Primary Key stasiun komputer ini'}
              </p>
            </div>
          </div>
          <button
            onClick={() => setIsModalOpen(false)}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5">
          {/* Active Station Banner */}
          <div className={`p-4 rounded-xl border flex items-center justify-between ${
            isLockedByIp 
              ? 'bg-amber-950/20 border-amber-500/40 text-amber-200' 
              : 'bg-slate-900/70 border-slate-800'
          }`}>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Stasiun Aktif:
                </span>
                {isLockedByIp ? (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Terkunci Berdasarkan IP
                  </span>
                ) : (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/30 font-bold flex items-center gap-1">
                    <Unlock className="w-3 h-3" /> IP Belum Terdaftar (Bebas)
                  </span>
                )}
              </div>
              <p className="text-sm font-bold text-teal-400 flex items-center gap-2 mt-1">
                <span className="font-mono bg-teal-950/80 px-2 py-0.5 rounded border border-teal-800/60 text-xs">
                  {computerCode}
                </span>
                <span className="text-white">{computerName}</span>
              </p>
              <p className="text-[11px] text-slate-400 mt-1 font-mono">
                Alamat IP Terdeteksi: <strong className="text-slate-200">{clientIp || '127.0.0.1'}</strong>
              </p>
            </div>
            <span className="flex h-3 w-3 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-teal-500"></span>
            </span>
          </div>

          {/* If Locked by IP: Show Lock Warning */}
          {isLockedByIp ? (
            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
              <div className="flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed">
                <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <strong className="text-white block mb-1">Proteksi Keamanan Stasiun Aktif:</strong>
                  Komputer ini terikat secara resmi dengan stasiun <strong className="text-teal-400">{computerCode}</strong> melalui IP <code>{clientIp}</code>. 
                  Operator di lapangan tidak dapat memindahkan stasiun secara sembarangan untuk mencegah kesalahan pencatatan log quality.
                  <p className="text-slate-400 mt-2 text-[11px]">
                    Jika ingin memindahkan stasiun komputer ini, silakan hubungi <strong>Administrator</strong> untuk mengubah pemetaan IP di menu <strong>Stasiun Komputer</strong>.
                  </p>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition"
                >
                  Tutup
                </button>
              </div>
            </div>
          ) : (
            /* If Not Locked: Allow choosing or registering */
            <>
              {!isAddingNew ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300">Pilih Dari Daftar Stasiun:</span>
                    <button
                      onClick={() => setIsAddingNew(true)}
                      className="text-xs text-teal-400 hover:text-teal-300 flex items-center gap-1 font-medium transition"
                    >
                      <Plus className="w-3.5 h-3.5" /> Daftarkan Komputer Baru
                    </button>
                  </div>

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {availableStations.map((station) => {
                      const isSelected = station.computer_code === computerCode;
                      return (
                        <button
                          key={station.computer_code}
                          onClick={() => handleSelectExisting(station.computer_code, station.name)}
                          className={`w-full text-left p-3 rounded-xl border transition flex items-center justify-between ${
                            isSelected
                              ? 'bg-teal-950/40 border-teal-500/50 text-white'
                              : 'bg-slate-900/40 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-800/40'
                          }`}
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-teal-400 font-bold">
                                {station.computer_code}
                              </span>
                              <span className="font-medium text-sm text-white">{station.name}</span>
                            </div>
                            {station.location && (
                              <p className="text-xs text-slate-400 mt-1">Lokasi: {station.location}</p>
                            )}
                          </div>
                          {isSelected && (
                            <div className="w-6 h-6 rounded-full bg-teal-500 text-slate-950 flex items-center justify-center font-bold">
                              <Check className="w-4 h-4" />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleAddNew} className="space-y-4">
                  <div className="text-xs font-semibold text-slate-300">Daftarkan Kode Komputer Baru:</div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Kode Komputer / Primary Key</label>
                    <input
                      type="text"
                      required
                      placeholder="Misal: PC-LINE-03"
                      value={customCode}
                      onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                      className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Nama Stasiun / Deskripsi Line</label>
                    <input
                      type="text"
                      required
                      placeholder="Misal: QGate Station - Line 3 Stamping"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsAddingNew(false)}
                      className="flex-1 py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="flex-1 py-2.5 px-4 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-semibold transition"
                    >
                      Simpan & Gunakan
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
