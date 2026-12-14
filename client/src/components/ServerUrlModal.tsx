import React, { useEffect, useRef, useState } from 'react';
import { Server, CheckCircle2, AlertCircle, Loader2, Wifi, Cloud, QrCode, X } from 'lucide-react';
import {
  DEFAULT_APK_SERVER_ORIGIN,
  LAN_DEV_SERVER_ORIGIN,
  getCachedRemoteServerConfig,
  getServerOrigin,
  parseServerQrPayload,
  setServerOrigin,
  testServerConnection,
  validateServerOrigin,
} from '../utils/serverOrigin';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { QrBarcodeScannerModal } from './QrBarcodeScannerModal';
import { hapticSuccess, hapticTap } from '../utils/haptics';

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
  const [qrOpen, setQrOpen] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cachedRemote = getCachedRemoteServerConfig();

  useDialogFocus(
    dialogRef,
    () => {
      if (!requireConfig) onClose();
    },
    testing,
    isOpen
  );

  useEffect(() => {
    if (isOpen) {
      setUrlInput(getServerOrigin() || DEFAULT_APK_SERVER_ORIGIN);
      setStatus(null);
    }
  }, [isOpen]);

  // Allow scanning QGATE_SERVER:: QR directly with Honeywell EDA52 top 2D laser while modal is open
  useEffect(() => {
    if (!isOpen) return;
    const onHardwareScan = (ev: Event) => {
      const code = (ev as CustomEvent<{ code?: string }>).detail?.code?.trim() || '';
      if (!code) return;
      const parsed = parseServerQrPayload(code);
      if (parsed) {
        ev.preventDefault();
        setQrOpen(false);
        setUrlInput(parsed);
        hapticSuccess();
        void testServerConnection(parsed).then((res) => {
          setStatus({ ok: res.ok, message: res.message });
          if (res.ok && res.normalized) setUrlInput(res.normalized);
        });
      }
    };
    window.addEventListener('qgate:hardware-scan', onHardwareScan);
    return () => window.removeEventListener('qgate:hardware-scan', onHardwareScan);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleTest = async (overrideUrl?: string) => {
    hapticTap();
    setTesting(true);
    setStatus(null);
    const res = await testServerConnection(overrideUrl ?? urlInput);
    setStatus({ ok: res.ok, message: res.message });
    if (res.ok && res.normalized) {
      setUrlInput(res.normalized);
      hapticSuccess();
    }
    setTesting(false);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    hapticTap();
    const check = validateServerOrigin(urlInput);
    if (!check.valid) {
      setStatus({ ok: false, message: check.error || 'URL server tidak valid.' });
      return;
    }
    const saved = setServerOrigin(check.normalized);
    hapticSuccess();
    onSaved?.(saved);
    onClose();
  };

  return (
    <>
      <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md">
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="server-url-modal-title"
          tabIndex={-1}
          className="w-full max-w-md rounded-2xl glass-modal p-6 space-y-5 outline-none animate-panel-enter"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl neu-icon-badge text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                <Server className="w-5 h-5" />
              </div>
              <div>
                <h2 id="server-url-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Atur Alamat Server QGate
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Default aktif ke server terbaru (<span className="font-mono break-all">{DEFAULT_APK_SERVER_ORIGIN.replace(/^https?:\/\//, '')}</span>) atau pindah ke LAN pabrik kapan saja.
                </p>
              </div>
            </div>
            {!requireConfig && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800/80 transition"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="qgate-server-url-input" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Alamat Origin Server
                </label>
                <button
                  type="button"
                  onClick={() => {
                    hapticTap();
                    setQrOpen(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  Scan QR Config
                </button>
              </div>
              <input
                id="qgate-server-url-input"
                type="url"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setStatus(null);
                }}
                placeholder={DEFAULT_APK_SERVER_ORIGIN}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-300 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
                required
              />
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    hapticTap();
                    setUrlInput(DEFAULT_APK_SERVER_ORIGIN);
                    setStatus(null);
                  }}
                  className="neu-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-teal-700 dark:text-teal-300"
                >
                  <Cloud className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                  Server Aktif (HTTPS)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hapticTap();
                    setUrlInput(LAN_DEV_SERVER_ORIGIN);
                    setStatus(null);
                  }}
                  className="neu-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                >
                  <Wifi className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                  Dev LAN (192.168.2.10:3011)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hapticTap();
                    setUrlInput('http://192.168.2.10:3010');
                    setStatus(null);
                  }}
                  className="neu-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                >
                  <Wifi className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  Prod LAN (:3010)
                </button>
                {cachedRemote?.public_internet_url ? (
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setUrlInput(cachedRemote.public_internet_url);
                      setStatus(null);
                    }}
                    className="neu-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-sky-700 dark:text-sky-300"
                  >
                    <Cloud className="w-3 h-3" />
                    Internet ({cachedRemote.public_internet_url.replace(/^https?:\/\//, '')})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setUrlInput('https://qgate.perusahaan.com');
                      setStatus(null);
                    }}
                    className="neu-pill inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                  >
                    <Cloud className="w-3 h-3 text-sky-500" />
                    Domain Internet (HTTPS)
                  </button>
                )}
              </div>
            </div>

            {status && (
              <div
                role="status"
                className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                  status.ok
                    ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-300 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-500/10 border-rose-300 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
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
                onClick={() => void handleTest()}
                disabled={testing}
                className="neu-btn flex-1 py-2.5 px-3 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500" /> : <Wifi className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />}
                <span>Tes Koneksi</span>
              </button>
              <button
                type="submit"
                className="neu-btn-primary flex-1 py-2.5 px-3 rounded-xl text-xs font-bold text-white"
              >
                Simpan Server
              </button>
            </div>
          </form>
        </div>
      </div>

      <QrBarcodeScannerModal
        isOpen={qrOpen}
        title="Scan QR Konfigurasi Server"
        subtitle="Arahkan kamera ke QR Code di menu Super Admin -> Server & APK Config."
        continuous={false}
        onScan={(code) => {
          const parsed = parseServerQrPayload(code);
          if (parsed) {
            setUrlInput(parsed);
            setQrOpen(false);
            void handleTest(parsed);
          } else {
            setStatus({
              ok: false,
              message: 'QR Code bukan konfigurasi server System-QGate yang valid.',
            });
            setQrOpen(false);
          }
        }}
        onClose={() => setQrOpen(false)}
      />
    </>
  );
};
