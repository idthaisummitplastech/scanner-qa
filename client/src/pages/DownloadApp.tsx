import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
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
  Share2,
  ArrowLeft,
  FolderArchive,
  Sparkles,
} from 'lucide-react';
import { apiRequest, formatBytes, resolveApiUrl } from '../utils/api';
import { copyToClipboard } from '../utils/browser';
import { hapticTap } from '../utils/haptics';
import { Skeleton } from '../components/Skeleton';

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
  const releaseQuery = release
    ? `?v=${release.versionCode}&h=${release.sha256.slice(0, 8)}`
    : '';
  const apkUrl = `${release ? resolveApiUrl(release.downloadPath) : resolveApiUrl('/app-release/apk')}${releaseQuery}`;
  const fullShareUrl = currentOrigin
    ? `${currentOrigin}/api/app-release/apk${releaseQuery}`
    : apkUrl;
  const qrUrl = currentOrigin
    ? resolveApiUrl(
        `/app-release/qr?origin=${encodeURIComponent(currentOrigin)}${release ? `&v=${release.versionCode}` : ''}`
      )
    : resolveApiUrl(`/app-release/qr${release ? `?v=${release.versionCode}` : ''}`);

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
    hapticTap();
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const triggerPwaInstall = async () => {
    if (!installPrompt) return;
    hapticTap();
    await installPrompt.prompt();
    const result = await installPrompt.userChoice;
    if (result.outcome === 'accepted') {
      setPwaInstalled(true);
      setInstallPrompt(null);
    }
  };

  const installSteps = [
    {
      title: 'Unduh file .apk',
      body: 'Gunakan tombol unduh di atas, scan QR Code di samping, atau terima file dari WhatsApp / Google Drive.',
    },
    {
      title: 'Izinkan pemasangan aplikasi internal',
      body: 'Saat dialog keamanan Android muncul, pilih Setelan → Izinkan dari sumber ini (Install unknown apps) satu kali saja.',
    },
    {
      title: 'Langsung terhubung ke Server Dev (:3011)',
      body: 'APK sudah disetel otomatis ke http://192.168.2.10:3011 (Wi-Fi pabrik) dan dapat berpindah otomatis ke URL Internet jika Super Admin mengubahnya di menu Server & APK Config.',
    },
    {
      title: 'Login & mulai inspeksi',
      body: 'Buka aplikasi lalu langsung login memakai NIK / Username Anda. Perubahan alamat server hanya dapat dilakukan oleh Super Admin setelah login.',
    },
  ];

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Top breadcrumb */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Link
          to="/login"
          onClick={() => hapticTap()}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Halaman Login</span>
        </Link>

        <span
          className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
            isHttps
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300'
              : 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-700/60 text-teal-700 dark:text-teal-300'
          }`}
        >
          <Wifi className="w-3.5 h-3.5 shrink-0" />
          <span>{isHttps ? 'Koneksi HTTPS (APK & PWA)' : 'Wi-Fi Pabrik / HTTP LAN (APK)'}</span>
        </span>
      </div>

      {/* Crisp Light & Dark Native Industrial Header Card (high contrast in both themes) */}
      <div className="relative overflow-hidden rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-sm">
        <div
          aria-hidden="true"
          className="h-1.5 w-full bg-teal-600 dark:bg-teal-500"
        />
        <div className="p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Smartphone className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-700/60 uppercase tracking-wider">
                  <Sparkles className="w-3 h-3" />
                  Gratis · Tanpa Play Store
                </span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Honeywell EDA52 &amp; Android 8+
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-snug">
                Aplikasi Android System-QGate
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
                Pasang langsung di scanner PDA atau HP Android untuk Scan Kamera SOP, Input Inspeksi IRQ, Approval Supervisor, dan Dashboard—lancar di Wi-Fi pabrik (HTTP LAN) maupun Cloudflare (HTTPS).
              </p>
            </div>
          </div>

          {/* Live release readiness badge */}
          <div className="shrink-0 flex md:flex-col items-start md:items-end justify-between gap-2 pt-3 md:pt-0 border-t md:border-t-0 border-slate-200 dark:border-slate-800">
            {loading ? (
              <div role="status" aria-busy="true" className="flex flex-col items-start md:items-end gap-1.5">
                <span className="sr-only">Memeriksa rilis APK di server...</span>
                <Skeleton className="h-6 w-36 rounded-full" />
                <Skeleton className="h-3.5 w-16 rounded-md" />
              </div>
            ) : release ? (
              <>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  APK Siap Unduh · v{release.versionName}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  {formatBytes(release.sizeBytes)}
                </span>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-700/60 text-amber-800 dark:text-amber-300 text-xs font-bold">
                <FolderArchive className="w-3.5 h-3.5" />
                Menunggu File APK di Server
              </span>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-700/60 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Card APK Native */}
        <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5 shadow-sm">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Download className="w-5 h-5 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>Unduh Installer APK Android</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Rekomendasi utama untuk Wi-Fi pabrik &amp; perangkat Honeywell EDA52. Dapat diunduh langsung, dibagikan lewat WhatsApp/Drive, atau di-scan lewat QR Code.
            </p>
          </div>

          {loading ? (
            <div role="status" aria-busy="true" className="space-y-4">
              <span className="sr-only">Memeriksa rilis APK di server...</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-2">
                  <Skeleton className="h-3 w-12 rounded" />
                  <Skeleton className="h-4 w-20 rounded" />
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-2">
                  <Skeleton className="h-3 w-14 rounded" />
                  <Skeleton className="h-4 w-16 rounded" />
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 col-span-2 space-y-2">
                  <Skeleton className="h-3 w-20 rounded" />
                  <Skeleton className="h-4 w-40 rounded" />
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2">
                <Skeleton className="h-3.5 w-5/6 rounded" />
                <Skeleton className="h-3 w-2/3 rounded" />
              </div>
              <div className="flex flex-wrap gap-3">
                <Skeleton className="h-11 w-48 rounded-xl" />
                <Skeleton className="h-11 w-40 rounded-xl" />
              </div>
            </div>
          ) : release ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                    Versi
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white font-mono">
                    v{release.versionName} ({release.versionCode})
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                    Ukuran
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {formatBytes(release.sizeBytes)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 col-span-2">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                    Tanggal Rilis
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {new Date(release.releasedAt).toLocaleString('id-ID')}
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs space-y-2">
                <p className="text-slate-700 dark:text-slate-300">{release.notes}</p>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">
                    SHA-256: {release.sha256}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(release.sha256, 'sha')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-95 text-[11px] font-semibold text-slate-700 dark:text-slate-200 shrink-0 transition"
                  >
                    {copiedKey === 'sha' ? (
                      <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedKey === 'sha' ? 'Disalin' : 'Salin Hash'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <a
                  href={apkUrl}
                  download={release.filename}
                  onClick={() => hapticTap()}
                  className="neu-btn-primary inline-flex items-center gap-2 px-5 py-3 rounded-xl text-white text-sm font-bold"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh {release.filename}</span>
                </a>
                <button
                  type="button"
                  onClick={() => copyText(fullShareUrl, 'link')}
                  className="neu-btn inline-flex items-center gap-2 px-4 py-3 rounded-xl text-slate-800 dark:text-slate-100 text-xs font-bold"
                >
                  {copiedKey === 'link' ? (
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Share2 className="w-4 h-4" />
                  )}
                  <span>{copiedKey === 'link' ? 'Link Unduhan Disalin' : 'Salin Link Unduhan'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="p-4 sm:p-5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-700/50 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <FolderArchive className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
                <div className="space-y-1.5 text-xs text-amber-900 dark:text-amber-200">
                  <p className="font-bold text-sm text-amber-950 dark:text-amber-100">
                    File APK belum ditempatkan di folder rilis server
                  </p>
                  <p className="leading-relaxed">
                    Admin IT dapat mengunduh artifact hasil build{' '}
                    <code className="font-mono font-semibold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 border border-amber-300/70 dark:border-amber-700/60 text-amber-950 dark:text-amber-100">
                      System-QGate-v2.0.0-debug.apk
                    </code>{' '}
                    dari GitHub Actions (<em>Build Android APK</em>), lalu menyalinnya ke folder{' '}
                    <code className="font-mono font-semibold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 border border-amber-300/70 dark:border-amber-700/60 text-amber-950 dark:text-amber-100">
                      ./apk-releases
                    </code>{' '}
                    di direktori aplikasi server (tanpa perlu restart PM2), atau membagikannya langsung via WhatsApp/Google Drive.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Panduan instalasi Android */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Cara Install APK di HP Android / Honeywell EDA52
            </h3>
            <ol className="space-y-2.5">
              {installSteps.map((step, index) => (
                <li key={step.title} className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-700/60 text-teal-700 dark:text-teal-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white">
                      {step.title}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-0.5 break-words">
                      {step.body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* Kolom Kanan: QR Download & PWA */}
        <div className="space-y-6">
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 text-center shadow-sm">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-400">
              <QrCode className="w-4 h-4" />
              <span>Scan QR dari Kamera HP</span>
            </div>
            <div className="bg-white p-3.5 rounded-2xl inline-block border border-slate-200 shadow-sm">
              <img
                src={qrUrl}
                alt="QR Code Unduh System-QGate APK"
                className="w-44 h-44 object-contain"
              />
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 break-all font-mono">
              {fullShareUrl}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {release
                ? 'Arahkan kamera HP / scanner ke QR untuk mengunduh APK terbaru.'
                : 'QR langsung aktif otomatis begitu file .apk disimpan di folder apk-releases.'}
            </p>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-sm">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Cloud className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>Alternatif PWA (Browser HTTPS)</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Saat server diakses via <strong>Cloudflare HTTPS</strong>, pengguna bisa langsung memilih{' '}
              <strong>Install App / Tambahkan ke Layar Utama</strong> dari Chrome Android tanpa mengirim file APK ulang.
            </p>
            <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
              <Wifi className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>
                Status saat ini:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {isHttps ? 'HTTPS (Siap Install PWA)' : 'HTTP LAN (Disarankan pakai APK)'}
                </strong>
              </span>
            </div>
            {pwaInstalled ? (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>PWA sudah terpasang di perangkat ini.</span>
              </div>
            ) : installPrompt ? (
              <button
                type="button"
                onClick={triggerPwaInstall}
                className="w-full py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 active:scale-[0.98] text-white text-xs font-bold transition"
              >
                Install Web App (PWA) Sekarang
              </button>
            ) : (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                <span>
                  Di Chrome Android (saat memakai URL HTTPS Cloudflare), ketuk menu <strong>⋮</strong> lalu pilih{' '}
                  <strong>Tambahkan ke layar utama / Install app</strong>.
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
