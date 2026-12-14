import React, { useCallback, useEffect, useState } from 'react';
import {
    AlertCircle,
    Check,
    CheckCircle2,
    Cloud,
    Copy,
    ExternalLink,
    Globe,
    Loader2,
    QrCode,
    RefreshCw,
    Save,
    Server,
    ShieldCheck,
    Smartphone,
    Wifi,
    X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, formatBytes } from '../utils/api';
import { toFriendlyErrorMessage } from '../utils/friendlyError';
import { hapticSuccess, hapticTap } from '../utils/haptics';
import { FormPageSkeleton, Skeleton } from '../components/Skeleton';

type ServerMode = 'lan_dev' | 'internet' | 'auto';

interface AppRuntimeConfig {
    primary_server_url: string;
    public_internet_url: string;
    fallback_server_urls: string[];
    active_mode: ServerMode;
    effective_url: string;
    force_switch_clients: boolean;
    apk_version_label: string;
    apk_release_notes: string;
    updated_at: string;
    updated_by_name?: string | null;
}

interface ApkReleaseMeta {
    filename: string;
    versionName: string;
    versionCode: number;
    sizeBytes: number;
    sha256: string;
    releasedAt: string;
    notes: string;
}

export const ServerConfigPage: React.FC = () => {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const [primaryUrl, setPrimaryUrl] = useState('http://192.168.2.10:3011');
    const [internetUrl, setInternetUrl] = useState('');
    const [fallbacksText, setFallbacksText] = useState('http://192.168.2.10:3011');
    const [activeMode, setActiveMode] = useState<ServerMode>('lan_dev');
    const [forceSwitch, setForceSwitch] = useState(true);
    const [apkVersion, setApkVersion] = useState('2.0.0');
    const [apkNotes, setApkNotes] = useState('');

    const [effectiveUrl, setEffectiveUrl] = useState('http://192.168.2.10:3011');
    const [updatedMeta, setUpdatedMeta] = useState<{ at: string; by: string | null } | null>(null);
    const [qrDataUrl, setQrDataUrl] = useState('');
    const [apkRelease, setApkRelease] = useState<ApkReleaseMeta | null>(null);

    const [testingField, setTestingField] = useState<'primary' | 'internet' | null>(null);
    const [probeResult, setProbeResult] = useState<{
        field: 'primary' | 'internet';
        ok: boolean;
        message: string;
    } | null>(null);
    const [copied, setCopied] = useState(false);
    const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const loadConfig = useCallback(async () => {
        setLoading(true);
        try {
            const res = await apiRequest<{
                config: AppRuntimeConfig;
                qr_data_url: string;
                apk_release: ApkReleaseMeta | null;
            }>('/app-config');
            const c = res.config;
            setPrimaryUrl(c.primary_server_url || 'http://192.168.2.10:3011');
            setInternetUrl(c.public_internet_url || '');
            setFallbacksText((c.fallback_server_urls || []).join('\n'));
            setActiveMode(c.active_mode || 'lan_dev');
            setForceSwitch(Boolean(c.force_switch_clients));
            setApkVersion(c.apk_version_label || '2.0.0');
            setApkNotes(c.apk_release_notes || '');
            setEffectiveUrl(c.effective_url || c.primary_server_url);
            setUpdatedMeta({ at: c.updated_at, by: c.updated_by_name || null });
            setQrDataUrl(res.qr_data_url || '');
            setApkRelease(res.apk_release || null);
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal memuat konfigurasi server & APK.'),
            });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadConfig();
    }, [loadConfig]);

    const handleTestUrl = async (field: 'primary' | 'internet') => {
        const target = field === 'primary' ? primaryUrl.trim() : internetUrl.trim();
        if (!target) {
            setProbeResult({
                field,
                ok: false,
                message: 'Isi alamat URL terlebih dahulu sebelum menguji koneksi.',
            });
            return;
        }
        hapticTap();
        setTestingField(field);
        setProbeResult(null);
        try {
            const res = await apiRequest<{ ok: boolean; message: string; normalized?: string }>(
                '/app-config/test-url',
                {
                    method: 'POST',
                    body: JSON.stringify({ url: target }),
                }
            );
            setProbeResult({ field, ok: Boolean(res.ok), message: res.message });
            if (res.ok && res.normalized) {
                hapticSuccess();
                if (field === 'primary') setPrimaryUrl(res.normalized);
                else setInternetUrl(res.normalized);
            }
        } catch (err) {
            setProbeResult({
                field,
                ok: false,
                message: toFriendlyErrorMessage(err, 'Gagal menguji alamat URL server.'),
            });
        } finally {
            setTestingField(null);
        }
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (saving) return;
        hapticTap();
        setSaving(true);
        setBanner(null);
        try {
            const res = await apiRequest<{
                config: AppRuntimeConfig;
                qr_data_url: string;
                message?: string;
            }>('/app-config', {
                method: 'PUT',
                body: JSON.stringify({
                    primary_server_url: primaryUrl.trim(),
                    public_internet_url: internetUrl.trim(),
                    fallback_server_urls: fallbacksText
                        .split(/[\n,]+/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    active_mode: activeMode,
                    force_switch_clients: forceSwitch,
                    apk_version_label: apkVersion.trim() || '2.0.0',
                    apk_release_notes: apkNotes.trim(),
                }),
            });
            setEffectiveUrl(res.config.effective_url);
            setQrDataUrl(res.qr_data_url || '');
            setUpdatedMeta({ at: res.config.updated_at, by: res.config.updated_by_name || null });
            hapticSuccess();
            setBanner({
                type: 'success',
                text: res.message || 'Konfigurasi server & APK berhasil disimpan.',
            });
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal menyimpan konfigurasi server.'),
            });
        } finally {
            setSaving(false);
        }
    };

    const copyEffectiveUrl = () => {
        hapticTap();
        void navigator.clipboard?.writeText(effectiveUrl);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
    };

    if (loading && !updatedMeta && !qrDataUrl) {
        return <FormPageSkeleton label="Memuat konfigurasi Server & APK..." />;
    }

    return (
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 space-y-5">
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
                        <span className="w-9 h-9 rounded-xl neu-icon-badge text-teal-600 dark:text-teal-400 inline-flex items-center justify-center shrink-0">
                            <Server className="w-5 h-5" />
                        </span>
                        <span>Konfigurasi Server &amp; APK Android</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                        Kelola alamat server LAN (<span className="font-mono">192.168.2.10:3011</span>) dan transisi ke domain Internet publik agar seluruh APK Android otomatis berpindah tanpa perlu install ulang.
                    </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => navigate('/download-app')}
                        className="neu-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                        <Smartphone className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                        <span>Halaman Unduh APK</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => void loadConfig()}
                        className="neu-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-teal-500' : ''}`} />
                        <span className="hidden sm:inline">Segarkan</span>
                    </button>
                </div>
            </header>

            {banner && (
                <div
                    role="status"
                    className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm ${
                        banner.type === 'success'
                            ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                            : 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
                    }`}
                >
                    <div className="flex items-center gap-2">
                        {banner.type === 'success' ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                            <AlertCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{banner.text}</span>
                    </div>
                    <button type="button" onClick={() => setBanner(null)} className="p-1 opacity-75 hover:opacity-100">
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}

            {/* Active Endpoint Status Strip */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
                <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 px-2.5 py-0.5 text-[11px] font-bold">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                            Endpoint Aktif Sekarang
                        </span>
                        <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 uppercase">
                            {activeMode === 'internet'
                                ? 'Mode Internet Publik'
                                : activeMode === 'auto'
                                  ? 'Mode Auto (Internet + Fallback LAN)'
                                  : 'Mode LAN Dev Pabrik'}
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <code className="font-mono text-sm sm:text-base font-bold text-teal-700 dark:text-teal-300 break-all">
                            {effectiveUrl}
                        </code>
                        <button
                            type="button"
                            onClick={copyEffectiveUrl}
                            className="neu-pill inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                        >
                            {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            {copied ? 'Tersalin' : 'Salin'}
                        </button>
                    </div>
                    {updatedMeta && (
                        <p className="text-[11px] text-slate-500">
                            Terakhir diperbarui: {new Date(updatedMeta.at).toLocaleString('id-ID')}
                            {updatedMeta.by ? ` oleh ${updatedMeta.by}` : ''}
                        </p>
                    )}
                </div>

                {apkRelease ? (
                    <div className="rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/70 dark:bg-teal-950/25 px-4 py-3 text-xs space-y-1 shrink-0">
                        <div className="font-bold text-teal-900 dark:text-teal-200 flex items-center gap-1.5">
                            <Smartphone className="w-4 h-4" /> APK Tersedia di Server
                        </div>
                        <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                            {apkRelease.filename} · v{apkRelease.versionName} ({formatBytes(apkRelease.sizeBytes)})
                        </div>
                    </div>
                ) : (
                    <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 shrink-0">
                        Folder rilis server belum memiliki file APK (upload ke <code className="font-mono">server/apk-releases/</code>).
                    </div>
                )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left 8 Cols: Form */}
                <form
                    onSubmit={(e) => void handleSave(e)}
                    className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 sm:p-6 space-y-5 shadow-sm text-xs"
                >
                    <div className="space-y-2.5">
                        <label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 block">
                            1. Pilih Mode Koneksi Server APK &amp; Klien
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {(
                                [
                                    {
                                        key: 'lan_dev' as const,
                                        title: 'LAN Wi-Fi Pabrik',
                                        desc: 'Fokus IP lokal 192.168.2.10:3011 untuk jaringan internal pabrik.',
                                        icon: Wifi,
                                    },
                                    {
                                        key: 'internet' as const,
                                        title: 'Internet Publik (HTTPS)',
                                        desc: 'Gunakan domain HTTPS agar bisa diakses dari luar pabrik / mana saja.',
                                        icon: Globe,
                                    },
                                    {
                                        key: 'auto' as const,
                                        title: 'Auto (Internet + LAN)',
                                        desc: 'Utamakan Internet HTTPS, otomatis pindah ke LAN jika internet putus.',
                                        icon: Cloud,
                                    },
                                ] as const
                            ).map((opt) => {
                                const Icon = opt.icon;
                                const selected = activeMode === opt.key;
                                return (
                                    <button
                                        key={opt.key}
                                        type="button"
                                        onClick={() => {
                                            hapticTap();
                                            setActiveMode(opt.key);
                                        }}
                                        className={`text-left rounded-xl p-3.5 border transition-all duration-200 ${
                                            selected
                                                ? 'border-teal-500 bg-teal-50/80 dark:bg-teal-950/35 shadow-sm ring-2 ring-teal-500/20'
                                                : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2 mb-1.5">
                                            <Icon
                                                className={`w-4 h-4 ${
                                                    selected ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400'
                                                }`}
                                            />
                                            <span className="font-bold text-slate-900 dark:text-white">
                                                {opt.title}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                                            {opt.desc}
                                        </p>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Primary LAN URL */}
                    <div className="space-y-1.5">
                        <label className="font-semibold text-slate-700 dark:text-slate-200 block">
                            2. URL Server LAN Utama (Default APK Dev) *
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                            <input
                                type="url"
                                required
                                value={primaryUrl}
                                onChange={(e) => setPrimaryUrl(e.target.value)}
                                placeholder="http://192.168.2.10:3011"
                                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 font-mono text-xs text-slate-900 dark:text-white"
                            />
                            <button
                                type="button"
                                disabled={testingField !== null}
                                onClick={() => void handleTestUrl('primary')}
                                className="neu-btn inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 shrink-0"
                            >
                                {testingField === 'primary' ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500" />
                                ) : (
                                    <Wifi className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                                )}
                                Tes Koneksi
                            </button>
                        </div>
                        {probeResult?.field === 'primary' && (
                            <p className={`text-[11px] font-medium ${probeResult.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}>
                                {probeResult.message}
                            </p>
                        )}
                    </div>

                    {/* Public Internet URL */}
                    <div className="space-y-1.5">
                        <label className="font-semibold text-slate-700 dark:text-slate-200 block">
                            3. URL Internet Publik / Cloudflare Tunnel (HTTPS — Untuk Akses Dari Mana Saja)
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                            <input
                                type="url"
                                value={internetUrl}
                                onChange={(e) => setInternetUrl(e.target.value)}
                                placeholder="https://qgate.perusahaan.com"
                                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 font-mono text-xs text-slate-900 dark:text-white"
                            />
                            <button
                                type="button"
                                disabled={testingField !== null}
                                onClick={() => void handleTestUrl('internet')}
                                className="neu-btn inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 shrink-0"
                            >
                                {testingField === 'internet' ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                                ) : (
                                    <Globe className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                                )}
                                Tes URL Internet
                            </button>
                        </div>
                        <p className="text-[11px] text-slate-500">
                            Isi domain HTTPS Anda nanti saat sudah siap online ke internet. Domain publik wajib memakai <code className="font-mono">https://</code> demi keamanan login &amp; kamera.
                        </p>
                        {probeResult?.field === 'internet' && (
                            <p className={`text-[11px] font-medium ${probeResult.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}>
                                {probeResult.message}
                            </p>
                        )}
                    </div>

                    {/* Fallback URLs */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <label className="space-y-1.5 block">
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                                Daftar URL Cadangan (Failover, 1 URL per baris)
                            </span>
                            <textarea
                                rows={3}
                                value={fallbacksText}
                                onChange={(e) => setFallbacksText(e.target.value)}
                                placeholder={'http://192.168.2.10:3011\nhttp://192.168.2.10:3010'}
                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-white"
                            />
                        </label>
                        <div className="space-y-3">
                            <label className="space-y-1 block">
                                <span className="font-semibold text-slate-700 dark:text-slate-200">
                                    Label Versi APK
                                </span>
                                <input
                                    type="text"
                                    value={apkVersion}
                                    onChange={(e) => setApkVersion(e.target.value)}
                                    placeholder="2.0.0"
                                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-white"
                                />
                            </label>
                            <label className="space-y-1 block">
                                <span className="font-semibold text-slate-700 dark:text-slate-200">
                                    Catatan Rilis / Pengumuman
                                </span>
                                <input
                                    type="text"
                                    value={apkNotes}
                                    onChange={(e) => setApkNotes(e.target.value)}
                                    placeholder="Contoh: Migrasi ke domain internet HTTPS"
                                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                                />
                            </label>
                        </div>
                    </div>

                    {/* Auto-Switch Toggle */}
                    <label className="flex items-start gap-3 rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/60 dark:bg-teal-950/20 p-3.5 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={forceSwitch}
                            onChange={(e) => setForceSwitch(e.target.checked)}
                            className="mt-0.5 rounded border-slate-400 text-teal-600 focus:ring-teal-500"
                        />
                        <div className="space-y-0.5">
                            <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                                Sinkronisasi &amp; Migrasi Otomatis Semua APK Android
                            </span>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                Saat diaktifkan, setiap HP/Honeywell EDA52 yang sedang terhubung ke server lama akan menguji URL baru dan berpindah otomatis begitu URL baru aktif — tanpa perlu menyetting ulang HP satu per satu.
                            </p>
                        </div>
                    </label>

                    <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
                        <button
                            type="submit"
                            disabled={saving}
                            className="neu-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold text-white disabled:opacity-60"
                        >
                            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                            <span>Simpan &amp; Terapkan Konfigurasi</span>
                        </button>
                    </div>
                </form>

                {/* Right 4 Cols: Scannable QR Config + Migration Guide */}
                <div className="lg:col-span-4 space-y-4">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 text-center space-y-3 shadow-sm">
                        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                            <QrCode className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                            <span>QR Code Konfigurasi Cepat APK</span>
                        </div>
                        {qrDataUrl ? (
                            <div className="inline-block p-3 rounded-2xl bg-white border border-slate-200 shadow-inner">
                                <img
                                    src={qrDataUrl}
                                    alt="QR Konfigurasi Server System-QGate"
                                    className="w-44 h-44 mx-auto"
                                />
                            </div>
                        ) : (
                            <Skeleton className="w-44 h-44 mx-auto rounded-2xl" />
                        )}
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                            Untuk HP baru di luar jaringan pabrik: buka APK -&gt; <strong>Atur Server</strong> -&gt; <strong>Scan QR Config</strong> lalu pindai kode di atas.
                        </p>
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-2.5 text-xs shadow-sm">
                        <h3 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <ExternalLink className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                            Cara Mudah Pindah ke URL Internet Nanti
                        </h3>
                        <ol className="list-decimal pl-4 space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                            <li>Aktifkan domain HTTPS / Cloudflare Tunnel yang mengarah ke server System-QGate.</li>
                            <li>Masukkan alamat <code className="font-mono">https://...</code> di kolom <strong>URL Internet Publik</strong> lalu klik <strong>Tes URL Internet</strong> hingga hijau.</li>
                            <li>Pilih mode <strong>Internet Publik</strong> atau <strong>Auto (Internet + LAN)</strong>, centang <strong>Migrasi Otomatis</strong>, lalu klik <strong>Simpan</strong>.</li>
                            <li>Semua APK Android akan berpindah otomatis tanpa perlu install ulang!</li>
                        </ol>
                    </div>
                </div>
            </div>
        </div>
    );
};
