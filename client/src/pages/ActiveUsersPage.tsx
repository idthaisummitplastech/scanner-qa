import React, { useCallback, useEffect, useState } from 'react';
import {
    Activity,
    AlertCircle,
    Globe,
    Laptop,
    MonitorSmartphone,
    Radio,
    RefreshCw,
    Smartphone,
    Users,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { toFriendlyErrorMessage } from '../utils/friendlyError';
import { TableRowsSkeleton } from '../components/Skeleton';

interface LiveSessionRow {
    session_key: string;
    user_id: number;
    username: string;
    name: string;
    employee_id: string | null;
    role_name: string | null;
    assigned_computer_code: string | null;
    platform: 'web' | 'android_apk' | 'pwa';
    device_label: string;
    current_route: string;
    plant: string;
    ip_address: string;
    started_at: string;
    last_seen_at: string;
    currently_online: boolean;
    idle_seconds: number;
}

interface PresenceSummary {
    online_sessions: number;
    unique_users_online: number;
    online_web: number;
    online_apk: number;
    online_pwa: number;
    recent_24h_sessions: number;
    kiic_online: number;
    giic_online: number;
    customer_online: number;
}

const ROUTE_LABELS: Record<string, string> = {
    '/': 'Scanner Publik',
    '/scan': 'Scanner Mode',
    '/dashboard': 'Dashboard Utama',
    '/inspections/new': 'Input Inspeksi',
    '/inspections': 'Riwayat Input',
    '/trouble-registration': 'Trouble Registration',
    '/inspection-dashboard': 'Dashboard Inspeksi',
    '/master/kiic': 'Data Master (KIIC)',
    '/master/giic': 'Data Master (GIIC)',
    '/barcodes/kiic': 'Cetak Barcode (KIIC)',
    '/barcodes/giic': 'Cetak Barcode (GIIC)',
    '/videos/kiic': 'Folders & Videos (KIIC)',
    '/videos/giic': 'Folders & Videos (GIIC)',
    '/users': 'Manajemen User',
    '/roles': 'Manajemen Role',
    '/active-users': 'Monitor User Aktif',
    '/api-studio': 'API Studio Eksternal',
    '/sop': 'Panduan & SOP',
    '/audit': 'Audit Log',
};

function formatIdle(sec: number): string {
    if (sec < 10) return 'Baru saja';
    if (sec < 60) return `${sec} dtk lalu`;
    const mins = Math.floor(sec / 60);
    if (mins < 60) return `${mins} mnt lalu`;
    const hrs = Math.floor(mins / 60);
    return `${hrs} jam lalu`;
}

export const ActiveUsersPage: React.FC = () => {
    const [sessions, setSessions] = useState<LiveSessionRow[]>([]);
    const [summary, setSummary] = useState<PresenceSummary>({
        online_sessions: 0,
        unique_users_online: 0,
        online_web: 0,
        online_apk: 0,
        online_pwa: 0,
        recent_24h_sessions: 0,
        kiic_online: 0,
        giic_online: 0,
        customer_online: 0,
    });
    const [platformFilter, setPlatformFilter] = useState<'' | 'web' | 'android_apk' | 'pwa'>('');
    const [plantFilter, setPlantFilter] = useState<'' | 'KIIC' | 'GIIC' | 'CUSTOMER'>('');
    const [onlineOnly, setOnlineOnly] = useState(false);
    const [autoRefresh, setAutoRefresh] = useState(true);
    const [loading, setLoading] = useState(true);
    const [lastUpdated, setLastUpdated] = useState<string>('');
    const [error, setError] = useState<string | null>(null);

    const fetchSessions = useCallback(async () => {
        try {
            const params = new URLSearchParams();
            if (platformFilter) params.set('platform', platformFilter);
            if (plantFilter) params.set('plant', plantFilter);
            if (onlineOnly) params.set('online_only', 'true');
            const res = await apiRequest<{
                summary: PresenceSummary;
                sessions: LiveSessionRow[];
                server_time: string;
            }>(`/presence/active?${params.toString()}`);
            setSessions(res.sessions || []);
            if (res.summary) setSummary(res.summary);
            setLastUpdated(
                new Date(res.server_time || Date.now()).toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                })
            );
            setError(null);
        } catch (err) {
            setError(toFriendlyErrorMessage(err, 'Gagal memuat daftar pengguna yang sedang aktif.'));
        } finally {
            setLoading(false);
        }
    }, [platformFilter, plantFilter, onlineOnly]);

    useEffect(() => {
        setLoading(true);
        void fetchSessions();
    }, [fetchSessions]);

    useEffect(() => {
        if (!autoRefresh) return;
        const timer = window.setInterval(() => void fetchSessions(), 15000);
        return () => window.clearInterval(timer);
    }, [autoRefresh, fetchSessions]);

    return (
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 space-y-5">
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                        <Radio className="w-6 h-6 text-emerald-500 animate-pulse shrink-0" />
                        <span>Monitor User Aktif (Web &amp; APK)</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                        Pantau real-time seluruh pengguna yang sedang membuka aplikasi lewat Browser Web, PWA, maupun APK Android (Honeywell EDA52).
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={autoRefresh}
                            onChange={(e) => setAutoRefresh(e.target.checked)}
                            className="rounded border-slate-400 text-teal-600"
                        />
                        Auto-refresh 15 dtk
                    </label>
                    <button
                        type="button"
                        onClick={() => void fetchSessions()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 px-3.5 py-2 text-xs font-semibold text-white"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                        Segarkan {lastUpdated ? `(${lastUpdated})` : ''}
                    </button>
                </div>
            </header>

            {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs sm:text-sm text-rose-800 dark:text-rose-200 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {/* KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-[#111827] p-4">
                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                        <span>User Online</span>
                        <Users className="w-4 h-4" />
                    </div>
                    <p className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                        {summary.unique_users_online}
                    </p>
                    <p className="text-[11px] text-slate-500">{summary.online_sessions} sesi aktif sekarang</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
                        <span>Browser Web</span>
                        <Laptop className="w-4 h-4 text-sky-500" />
                    </div>
                    <p className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-1">
                        {summary.online_web}
                    </p>
                    <p className="text-[11px] text-slate-500">Chrome / Edge / Firefox</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
                        <span>APK Android</span>
                        <Smartphone className="w-4 h-4 text-teal-500" />
                    </div>
                    <p className="text-2xl font-black font-mono text-teal-600 dark:text-teal-400 mt-1">
                        {summary.online_apk}
                    </p>
                    <p className="text-[11px] text-slate-500">EDA52 / HP Android</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
                        <span>PWA Mobile</span>
                        <MonitorSmartphone className="w-4 h-4 text-indigo-500" />
                    </div>
                    <p className="text-2xl font-black font-mono text-indigo-600 dark:text-indigo-400 mt-1">
                        {summary.online_pwa}
                    </p>
                    <p className="text-[11px] text-slate-500">Aplikasi layar utama</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
                        <span>Per Lokasi Online</span>
                        <Activity className="w-4 h-4 text-amber-500" />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-mono font-bold">
                        <span className="rounded bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 px-1.5 py-0.5">
                            KIIC: {summary.kiic_online}
                        </span>
                        <span className="rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 px-1.5 py-0.5">
                            GIIC: {summary.giic_online}
                        </span>
                        <span className="rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 px-1.5 py-0.5">
                            CUST: {summary.customer_online}
                        </span>
                    </div>
                </div>
            </div>

            {/* Filter Bar */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                    {([
                        ['', 'Semua Platform'],
                        ['web', 'Web Browser'],
                        ['android_apk', 'APK Android'],
                        ['pwa', 'PWA'],
                    ] as const).map(([val, label]) => (
                        <button
                            key={val || 'all'}
                            type="button"
                            onClick={() => setPlatformFilter(val)}
                            className={`rounded-lg px-3 py-1.5 font-semibold border transition ${
                                platformFilter === val
                                    ? 'bg-teal-600 border-teal-600 text-white'
                                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <select
                        value={plantFilter}
                        onChange={(e) => setPlantFilter(e.target.value as '' | 'KIIC' | 'GIIC' | 'CUSTOMER')}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-800 dark:text-slate-100"
                    >
                        <option value="">Semua Plant</option>
                        <option value="KIIC">KIIC</option>
                        <option value="GIIC">GIIC</option>
                        <option value="CUSTOMER">Customer</option>
                    </select>
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer text-slate-700 dark:text-slate-200">
                        <input
                            type="checkbox"
                            checked={onlineOnly}
                            onChange={(e) => setOnlineOnly(e.target.checked)}
                            className="rounded border-slate-400 text-teal-600"
                        />
                        Online Saja (3 mnt terakhir)
                    </label>
                </div>
            </div>

            {/* Live Sessions Table */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                        <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                                <th className="px-4 py-3">Status</th>
                                <th className="px-4 py-3">Pengguna &amp; Role</th>
                                <th className="px-4 py-3">Platform &amp; Perangkat</th>
                                <th className="px-4 py-3">Halaman Aktif</th>
                                <th className="px-4 py-3">Plant / IP</th>
                                <th className="px-4 py-3 text-right">Aktivitas Terakhir</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {loading ? (
                                <TableRowsSkeleton rows={5} columns={6} label="Memuat sesi pengguna aktif..." />
                            ) : sessions.length === 0 ? (
                                <tr>
                                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                                        Belum ada sesi pengguna yang sesuai filter dalam 24 jam terakhir.
                                    </td>
                                </tr>
                            ) : (
                                sessions.map((s) => (
                                    <tr key={s.session_key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                                        <td className="px-4 py-3 whitespace-nowrap">
                                            {s.currently_online ? (
                                                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 px-2.5 py-0.5 text-[11px] font-bold">
                                                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                                    Online
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-2.5 py-0.5 text-[11px] font-medium">
                                                    <span className="w-2 h-2 rounded-full bg-slate-400" />
                                                    Idle / Offline
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3">
                                            <div className="font-semibold text-slate-900 dark:text-white">
                                                {s.name}{' '}
                                                <span className="font-normal text-slate-500">@{s.username}</span>
                                            </div>
                                            <div className="text-[11px] text-slate-500 flex flex-wrap gap-1.5 mt-0.5">
                                                <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.2 font-semibold text-slate-700 dark:text-slate-300">
                                                    {s.role_name || 'User'}
                                                </span>
                                                {s.employee_id && <span className="font-mono">NIK: {s.employee_id}</span>}
                                                {s.assigned_computer_code && (
                                                    <span className="font-mono text-teal-600 dark:text-teal-400">
                                                        {s.assigned_computer_code}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-4 py-3">
                                            <div className="flex items-center gap-1.5">
                                                {s.platform === 'android_apk' ? (
                                                    <span className="inline-flex items-center gap-1 rounded-md bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 px-2 py-0.5 text-[11px] font-bold">
                                                        <Smartphone className="w-3 h-3" /> APK Android
                                                    </span>
                                                ) : s.platform === 'pwa' ? (
                                                    <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 px-2 py-0.5 text-[11px] font-bold">
                                                        <MonitorSmartphone className="w-3 h-3" /> PWA
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 rounded-md bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200 px-2 py-0.5 text-[11px] font-bold">
                                                        <Globe className="w-3 h-3" /> Web
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[200px]">
                                                {s.device_label}
                                            </div>
                                        </td>
                                        <td className="px-4 py-3">
                                            <div className="font-medium text-slate-800 dark:text-slate-200">
                                                {ROUTE_LABELS[s.current_route] || s.current_route}
                                            </div>
                                            <div className="font-mono text-[10px] text-slate-400">
                                                {s.current_route}
                                            </div>
                                        </td>
                                        <td className="px-4 py-3 whitespace-nowrap">
                                            <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                                {s.plant || 'KIIC'}
                                            </span>
                                            <div className="font-mono text-[10px] text-slate-500 mt-0.5">
                                                {s.ip_address || '-'}
                                            </div>
                                        </td>
                                        <td className="px-4 py-3 text-right whitespace-nowrap font-mono text-slate-600 dark:text-slate-300">
                                            <div>{formatIdle(s.idle_seconds)}</div>
                                            <div className="text-[10px] text-slate-400">
                                                {new Date(s.last_seen_at).toLocaleTimeString('id-ID')}
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};
