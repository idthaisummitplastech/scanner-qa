import React, { useEffect, useState } from 'react';
import {
  Smartphone,
  Download,
  QrCode,
  ShieldCheck,
  Wifi,
  Cloud,
  CheckCircle2,
  Copy,
  Check,
  AlertCircle,
  Loader2,
  Share2,
} from 'lucide-react';
import { apiRequest, formatBytes, resolveApiUrl } from '../utils/api';

interface ApkRelease {
  filename: string;
  versionName: string;
  versionCode: number;
  sizeBytes: number;
  sha256: string;
  releasedAt: string;
  notes: string;
  downloadPath: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const DownloadApp: React.FC = () => {
  const [release, setRelease] = useState<ApkRelease | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<'link' | 'sha' | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pwaInstalled, setPwaInstalled] = useState(false);

  const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const apkUrl = release ? resolveApiUrl(release.downloadPath) : resolveApiUrl('/app-release/apk');
  const fullShareUrl = currentOrigin ? `${currentOrigin}/api/app-release/apk` : apkUrl;
  const qrUrl = currentOrigin
    ? resolveApiUrl(`/app-release/qr?origin=${encodeURIComponent(currentOrigin)}`)
    : resolveApiUrl('/app-release/qr');

  useEffect(() => {
    let active = true;
    apiRequest<{ success: boolean; available: boolean; release: ApkRelease | null }>('/app-release/latest')
      .then((res) => {
        if (!active) return;
        setRelease(res.available ? res.release : null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat informasi rilis APK.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setPwaInstalled(true);
      setInstallPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      active = false;
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const copyText = async (text: string, key: 'link' | 'sha') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Fallback ignored if clipboard denied on HTTP
    }
  };

  const triggerPwaInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const result = await installPrompt.userChoice;
    if (result.outcome === 'accepted') {
      setPwaInstalled(true);
      setInstallPrompt(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-8 space-y-6">
      <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-[#0f172a] to-teal-950/60 border border-slate-800 p-6 sm:p-8 text-white shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 text-slate-950 flex items-center justify-center shrink-0 shadow-lg shadow-teal-500/20">
              <Smartphone className="w-7 h-7" />
            </div>
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/30 uppercase tracking-wider">
                Gratis Tanpa Play Store
              </span>
              <h1 className="text-2xl sm:text-3xl font-black mt-2 tracking-tight">
                Aplikasi Android System-QGate
              </h1>
              <p className="text-sm text-slate-300 mt-1 max-w-2xl">
                Pasang langsung di HP Android untuk Scan Kamera SOP, Input Inspeksi IRQ, Approval Supervisor, dan Dashboard—mendukung Wi-Fi pabrik (HTTP LAN) maupun Cloudflare (HTTPS).
              </p>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Card APK Native */}
        <div className="lg:col-span-2 rounded-3xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-sm">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Download className="w-5 h-5 text-teal-500" />
                Unduh Installer APK Android (Rekomendasi Wi-Fi Pabrik)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                File APK dapat langsung diunduh, dikirim via WhatsApp/Google Drive, atau di-scan lewat QR Code.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin text-teal-400" />
              <span>Memeriksa rilis APK di server...</span>
            </div>
          ) : release ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] text-slate-500 block">Versi</span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white font-mono">
                    v{release.versionName} ({release.versionCode})
                  </span>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] text-slate-500 block">Ukuran</span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {formatBytes(release.sizeBytes)}
                  </span>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 col-span-2">
                  <span className="text-[11px] text-slate-500 block">Tanggal Rilis</span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {new Date(release.releasedAt).toLocaleString('id-ID')}
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs space-y-2">
                <p className="text-slate-700 dark:text-slate-300">{release.notes}</p>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                  <span className="font-mono text-[11px] text-slate-500 truncate">
                    SHA-256: {release.sha256}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(release.sha256, 'sha')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-300 shrink-0"
                  >
                    {copiedKey === 'sha' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'sha' ? 'Disalin' : 'Salin Hash'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <a
                  href={apkUrl}
                  download={release.filename}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-bold shadow-lg shadow-teal-900/30 transition"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh {release.filename}</span>
                </a>
                <button
                  type="button"
                  onClick={() => copyText(fullShareUrl, 'link')}
                  className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold border border-slate-300 dark:border-slate-700 transition"
                >
                  {copiedKey === 'link' ? <Check className="w-4 h-4 text-emerald-500" /> : <Share2 className="w-4 h-4" />}
                  <span>{copiedKey === 'link' ? 'Link Unduhan Disalin' : 'Salin Link untuk WhatsApp / Drive'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs space-y-2">
              <p className="font-bold text-sm">File APK belum diunggah ke folder rilis server.</p>
              <p>
                Admin dapat mengunduh hasil build <code className="font-mono px-1 py-0.5 rounded bg-black/10 dark:bg-black/30">System-QGate.apk</code> dari GitHub Actions (<em>Build Android APK</em>) lalu menyimpannya ke folder <code className="font-mono px-1 py-0.5 rounded bg-black/10 dark:bg-black/30">APK_RELEASE_DIR</code> server (default <code className="font-mono">./apk-releases</code>) atau membagikannya langsung lewat WhatsApp/Google Drive.
              </p>
            </div>
          )}

          {/* Panduan instalasi Android */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Cara Install APK di HP Android (Non-Play Store)
            </h3>
            <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside">
              <li>Unduh file <code className="font-mono">.apk</code> lewat tombol di atas, QR Code, WhatsApp, atau Google Drive.</li>
              <li>Saat muncul dialog keamanan Android, pilih <strong>Setelan → Izinkan dari sumber ini (Install unknown apps)</strong> satu kali saja.</li>
              <li>Buka aplikasi <strong>System-QGate</strong>, lalu tekan <strong>Atur Server</strong> dan isi URL server (contoh Wi-Fi pabrik <code className="font-mono">{currentOrigin || 'http://192.168.1.10:3011'}</code> atau domain Cloudflare <code className="font-mono">https://...</code>).</li>
              <li>Tekan <strong>Tes Koneksi</strong> hingga terhubung, lalu simpan dan login seperti biasa.</li>
            </ol>
          </div>
        </div>

        {/* Kolom Kanan: QR Download & PWA */}
        <div className="space-y-6">
          <div className="rounded-3xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-center shadow-sm">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-600 dark:text-teal-400">
              <QrCode className="w-4 h-4" />
              <span>Scan QR dari Kamera HP</span>
            </div>
            <div className="bg-white p-4 rounded-2xl inline-block border border-slate-200 shadow-inner">
              <img
                src={qrUrl}
                alt="QR Code Unduh System-QGate APK"
                className="w-44 h-44 object-contain"
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 break-all font-mono">
              {fullShareUrl}
            </p>
          </div>

          <div className="rounded-3xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-sm">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Cloud className="w-4 h-4 text-sky-400" />
              <span>Alternatif PWA (Browser HTTPS)</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Saat server sudah diakses via <strong>Cloudflare HTTPS</strong>, pengguna dapat langsung memilih <strong>Install App / Tambahkan ke Layar Utama</strong> dari Chrome Android tanpa mengirim file APK ulang.
            </p>
            <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <Wifi className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <span>
                Status koneksi saat ini: <strong>{isHttps ? 'HTTPS (Siap Install PWA)' : 'HTTP LAN (Disarankan pakai APK)'}</strong>
              </span>
            </div>
            {pwaInstalled ? (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                <span>PWA sudah terpasang di perangkat ini.</span>
              </div>
            ) : installPrompt ? (
              <button
                type="button"
                onClick={triggerPwaInstall}
                className="w-full py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition"
              >
                Install Web App (PWA) Sekarang
              </button>
            ) : (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                <span>
                  Di Chrome Android (saat memakai URL HTTPS Cloudflare), ketuk menu <strong>⋮</strong> lalu pilih <strong>Tambahkan ke layar utama / Install app</strong>.
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
