import React, { useEffect, useRef, useState } from 'react';
import { Server, CheckCircle2, AlertCircle, Loader2, Wifi, Cloud, X } from 'lucide-react';
import {
  getServerOrigin,
  setServerOrigin,
  testServerConnection,
  validateServerOrigin,
} from '../utils/serverOrigin';
import { useDialogFocus } from '../hooks/useDialogFocus';

interface ServerUrlModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (origin: string) => void;
  requireConfig?: boolean;
}

export const ServerUrlModal: React.FC<ServerUrlModalProps> = ({
  isOpen,
  onClose,
  onSaved,
  requireConfig = false,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, () => {
    if (!requireConfig) onClose();
  }, testing, isOpen);

  useEffect(() => {
    if (isOpen) {
      setUrlInput(getServerOrigin() || 'http://192.168.1.10:3011');
      setStatus(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleTest = async () => {
    setTesting(true);
    setStatus(null);
    const res = await testServerConnection(urlInput);
    setStatus({ ok: res.ok, message: res.message });
    if (res.ok && res.normalized) {
      setUrlInput(res.normalized);
    }
    setTesting(false);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateServerOrigin(urlInput);
    if (!check.valid) {
      setStatus({ ok: false, message: check.error || 'URL server tidak valid.' });
      return;
    }
    const saved = setServerOrigin(check.normalized);
    onSaved?.(saved);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="server-url-modal-title"
        tabIndex={-1}
        className="w-full max-w-md rounded-2xl bg-[#0f172a] border border-slate-700 shadow-2xl p-6 space-y-5 text-slate-100 outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-500/15 border border-teal-500/30 text-teal-400 flex items-center justify-center">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h2 id="server-url-modal-title" className="text-base font-bold text-white">
                Atur Server QGate
              </h2>
              <p className="text-xs text-slate-400">
                Pilih URL server Wi-Fi pabrik (HTTP LAN) atau Cloudflare (HTTPS).
              </p>
            </div>
          </div>
          {!requireConfig && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              aria-label="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="qgate-server-url-input" className="block text-xs font-semibold text-slate-300 mb-1.5">
              Alamat Origin Server
            </label>
            <input
              id="qgate-server-url-input"
              type="url"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                setStatus(null);
              }}
              placeholder="http://192.168.1.10:3011"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-teal-500"
              required
            />
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setUrlInput('http://192.168.1.10:3011');
                  setStatus(null);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 border border-slate-700"
              >
                <Wifi className="w-3 h-3 text-teal-400" />
                Template Dev LAN (:3011)
              </button>
              <button
                type="button"
                onClick={() => {
                  setUrlInput('http://192.168.1.10:3010');
                  setStatus(null);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 border border-slate-700"
              >
                <Wifi className="w-3 h-3 text-emerald-400" />
                Template Prod LAN (:3010)
              </button>
              <button
                type="button"
                onClick={() => {
                  setUrlInput('https://qgate.perusahaan.com');
                  setStatus(null);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 border border-slate-700"
              >
                <Cloud className="w-3 h-3 text-sky-400" />
                Template Cloudflare HTTPS
              </button>
            </div>
          </div>

          {status && (
            <div
              role="status"
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                status.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {status.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{status.message}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="flex-1 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-xs font-semibold text-white flex items-center justify-center gap-2 transition"
            >
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5 text-teal-400" />}
              <span>Tes Koneksi</span>
            </button>
            <button
              type="submit"
              className="flex-1 py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-xs font-bold text-white transition shadow-lg shadow-teal-900/30"
            >
              Simpan Server
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
