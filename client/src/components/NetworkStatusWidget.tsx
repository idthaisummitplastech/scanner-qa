import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Activity,
    ArrowDown,
    ArrowUp,
    Database,
    Globe,
    Loader2,
    Network,
    RefreshCw,
    Server,
    WifiOff,
    Zap,
} from 'lucide-react';
import { resolveApiUrl } from '../utils/api';
import { hapticTap } from '../utils/haptics';

interface PingPayload {
    ok: boolean;
    serverTime: number;
    serverProcessMs: number;
    dbOk: boolean;
    dbLatencyMs: number | null;
    inFlightRequests: number;
    recentRps: number;
    loadLevel: 'optimal' | 'moderate' | 'busy';
    connectionScope: 'intranet' | 'internet';
    uptimeSeconds: number;
}

interface NetworkConnectionLike {
    effectiveType?: string;
    downlink?: number;
    rtt?: number;
    type?: string;
}

interface TelemetryState {
    online: boolean;
    reachable: boolean;
    pingMs: number | null;
    jitterMs: number | null;
    dbLatencyMs: number | null;
    dbOk: boolean;
    downloadMbps: number | null;
    uploadMbps: number | null;
    serverBurstRps: number | null;
    serverBurstAvgMs: number | null;
    serverSuccessRate: number | null;
    loadLevel: 'optimal' | 'moderate' | 'busy';
    inFlightRequests: number;
    connectionScope: 'intranet' | 'internet';
    browserLinkType: string | null;
    historyMs: number[];
    lastUpdatedAt: Date | null;
}

type QualityGrade = 'excellent' | 'good' | 'fair' | 'poor' | 'offline';

function readBrowserConnection(): NetworkConnectionLike | null {
    const nav = navigator as Navigator & {
        connection?: NetworkConnectionLike;
        mozConnection?: NetworkConnectionLike;
        webkitConnection?: NetworkConnectionLike;
    };
    return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

function formatMbps(mbps: number | null): string {
    if (mbps === null || !Number.isFinite(mbps)) return '—';
    if (mbps >= 100) return `${Math.round(mbps)} Mbps`;
    if (mbps >= 10) return `${mbps.toFixed(1)} Mbps`;
    return `${mbps.toFixed(2)} Mbps`;
}

function formatCompactMbps(mbps: number | null): string {
    if (mbps === null || !Number.isFinite(mbps)) return '';
    if (mbps >= 100) return `${Math.round(mbps)} Mbps`;
    return `${mbps.toFixed(1)} Mbps`;
}

function estimateTransferSeconds(megabytes: number, mbps: number | null): string {
    if (!mbps || mbps <= 0) return '—';
    const sec = (megabytes * 8) / mbps;
    if (sec < 0.2) return '< 0,2 dtk';
    if (sec < 10) return `~${sec.toFixed(1).replace('.', ',')} dtk`;
    return `~${Math.round(sec)} dtk`;
}

function makeUploadPayload(bytes: number): Uint8Array {
    const arr = new Uint8Array(bytes);
    let s = 0x9e3779b9;
    for (let i = 0; i < arr.length; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        arr[i] = s & 0xff;
    }
    return arr;
}

export const NetworkStatusWidget: React.FC = () => {
    const [isOpen, setIsOpen] = useState(false);
    const [testingStage, setTestingStage] = useState<string | null>(null);
    const [hoveredSampleIdx, setHoveredSampleIdx] = useState<number | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const runningFullTestRef = useRef(false);
    const autoExpandedBenchDoneRef = useRef(false);

    const [telemetry, setTelemetry] = useState<TelemetryState>(() => {
        const conn = readBrowserConnection();
        return {
            online: typeof navigator !== 'undefined' ? navigator.onLine : true,
            reachable: true,
            pingMs: null,
            jitterMs: null,
            dbLatencyMs: null,
            dbOk: true,
            downloadMbps: conn?.downlink && conn.downlink > 0 ? conn.downlink : null,
            uploadMbps: null,
            serverBurstRps: null,
            serverBurstAvgMs: null,
            serverSuccessRate: null,
            loadLevel: 'optimal',
            inFlightRequests: 0,
            connectionScope: 'intranet',
            browserLinkType: conn?.type || conn?.effectiveType || null,
            historyMs: [],
            lastUpdatedAt: null,
        };
    });

    const singlePing = useCallback(async (withDb = true): Promise<{ rttMs: number; data: PingPayload } | null> => {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 5000);
        try {
            const t0 = performance.now();
            const url = resolveApiUrl(`/network/ping?db=${withDb ? '1' : '0'}&t=${Date.now()}`);
            const res = await fetch(url, {
                method: 'GET',
                cache: 'no-store',
                signal: controller.signal,
            });
            if (!res.ok) return null;
            const data = (await res.json()) as PingPayload;
            const rttMs = Math.max(1, Math.round(performance.now() - t0));
            return { rttMs, data };
        } catch {
            return null;
        } finally {
            window.clearTimeout(timeoutId);
        }
    }, []);

    const measureDownloadMbps = useCallback(async (bytes: number): Promise<{ mbps: number; elapsedMs: number } | null> => {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 8000);
        try {
            const t0 = performance.now();
            const url = resolveApiUrl(`/network/probe?bytes=${bytes}&t=${Date.now()}`);
            const res = await fetch(url, {
                method: 'GET',
                cache: 'no-store',
                signal: controller.signal,
            });
            if (!res.ok) return null;
            const buf = await res.arrayBuffer();
            const elapsedMs = Math.max(1, performance.now() - t0);
            const mbps = (buf.byteLength * 8) / (elapsedMs / 1000) / 1_000_000;
            return { mbps, elapsedMs };
        } catch {
            return null;
        } finally {
            window.clearTimeout(timeoutId);
        }
    }, []);

    const measureUploadMbps = useCallback(async (bytes: number): Promise<number | null> => {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 8000);
        try {
            const payload = makeUploadPayload(bytes);
            const t0 = performance.now();
            const url = resolveApiUrl(`/network/probe?t=${Date.now()}`);
            const res = await fetch(url, {
                method: 'POST',
                cache: 'no-store',
                headers: { 'Content-Type': 'application/octet-stream' },
                body: payload as unknown as BodyInit,
                signal: controller.signal,
            });
            if (!res.ok) return null;
            await res.json();
            const elapsedMs = Math.max(1, performance.now() - t0);
            return (bytes * 8) / (elapsedMs / 1000) / 1_000_000;
        } catch {
            return null;
        } finally {
            window.clearTimeout(timeoutId);
        }
    }, []);

    // Lightweight passive heartbeat (<200 bytes)
    const runQuickPing = useCallback(async () => {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setTelemetry((prev) => ({ ...prev, online: false, reachable: false }));
            return;
        }
        const sample = await singlePing(true);
        const conn = readBrowserConnection();
        if (!sample) {
            setTelemetry((prev) => ({
                ...prev,
                online: navigator.onLine,
                reachable: false,
                lastUpdatedAt: new Date(),
            }));
            return;
        }
        setTelemetry((prev) => {
            const nextHistory = [...prev.historyMs.slice(-11), sample.rttMs];
            let jitter = prev.jitterMs;
            if (nextHistory.length >= 2) {
                let sumDiff = 0;
                for (let i = 1; i < nextHistory.length; i++) {
                    sumDiff += Math.abs(nextHistory[i] - nextHistory[i - 1]);
                }
                jitter = Math.round(sumDiff / (nextHistory.length - 1));
            }
            return {
                ...prev,
                online: true,
                reachable: true,
                pingMs: sample.rttMs,
                jitterMs: jitter,
                dbLatencyMs: sample.data.dbLatencyMs,
                dbOk: sample.data.dbOk,
                loadLevel: sample.data.loadLevel,
                inFlightRequests: sample.data.inFlightRequests,
                connectionScope: sample.data.connectionScope,
                browserLinkType: conn?.type || conn?.effectiveType || prev.browserLinkType,
                historyMs: nextHistory,
                lastUpdatedAt: new Date(),
            };
        });
    }, [singlePing]);

    // Full interactive speed + server request capability benchmark (on-demand)
    const runFullBenchmark = useCallback(async () => {
        if (runningFullTestRef.current) return;
        runningFullTestRef.current = true;
        setTestingStage('Mengukur ping & jitter...');

        try {
            if (!navigator.onLine) {
                setTelemetry((prev) => ({ ...prev, online: false, reachable: false }));
                return;
            }

            // 1. 4 sequential pings -> accurate RTT + Jitter + DB latency
            const samples: number[] = [];
            let latestPingData: PingPayload | null = null;
            for (let i = 0; i < 4; i++) {
                const res = await singlePing(i === 0 || i === 3);
                if (res) {
                    samples.push(res.rttMs);
                    latestPingData = res.data;
                }
            }

            if (!samples.length || !latestPingData) {
                setTelemetry((prev) => ({
                    ...prev,
                    online: navigator.onLine,
                    reachable: false,
                    lastUpdatedAt: new Date(),
                }));
                return;
            }

            const avgPing = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
            let jitter = 0;
            if (samples.length >= 2) {
                let diffSum = 0;
                for (let i = 1; i < samples.length; i++) {
                    diffSum += Math.abs(samples[i] - samples[i - 1]);
                }
                jitter = Math.round(diffSum / (samples.length - 1));
            }

            // 2. Download throughput probe (256 KB; adaptive 512 KB on fast LAN)
            setTestingStage('Uji kecepatan unduh...');
            let dl = await measureDownloadMbps(256 * 1024);
            if (dl && dl.elapsedMs < 18) {
                const fastDl = await measureDownloadMbps(512 * 1024);
                if (fastDl) dl = fastDl;
            }

            // 3. Upload throughput probe (128 KB)
            setTestingStage('Uji kecepatan unggah...');
            const ulMbps = await measureUploadMbps(128 * 1024);

            // 4. Controlled 5-request concurrent server capability burst
            setTestingStage('Uji kapasitas request server...');
            const burstCount = 5;
            const burstStart = performance.now();
            const burstResults = await Promise.all(
                Array.from({ length: burstCount }, () => singlePing(false))
            );
            const burstTotalMs = Math.max(1, performance.now() - burstStart);
            const succeeded = burstResults.filter((r): r is NonNullable<typeof r> => r !== null);
            const burstRps = Number(((succeeded.length * 1000) / burstTotalMs).toFixed(1));
            const burstAvgMs = succeeded.length
                ? Math.round(succeeded.reduce((a, r) => a + r.rttMs, 0) / succeeded.length)
                : null;
            const successRate = Math.round((succeeded.length / burstCount) * 100);

            const conn = readBrowserConnection();
            setTelemetry((prev) => ({
                ...prev,
                online: true,
                reachable: true,
                pingMs: avgPing,
                jitterMs: jitter,
                dbLatencyMs: latestPingData!.dbLatencyMs,
                dbOk: latestPingData!.dbOk,
                downloadMbps: dl ? Number(dl.mbps.toFixed(2)) : prev.downloadMbps,
                uploadMbps: ulMbps !== null ? Number(ulMbps.toFixed(2)) : prev.uploadMbps,
                serverBurstRps: burstRps,
                serverBurstAvgMs: burstAvgMs,
                serverSuccessRate: successRate,
                loadLevel: latestPingData!.loadLevel,
                inFlightRequests: latestPingData!.inFlightRequests,
                connectionScope: latestPingData!.connectionScope,
                browserLinkType: conn?.type || conn?.effectiveType || prev.browserLinkType,
                historyMs: [...prev.historyMs, ...samples].slice(-12),
                lastUpdatedAt: new Date(),
            }));
        } finally {
            runningFullTestRef.current = false;
            setTestingStage(null);
        }
    }, [singlePing, measureDownloadMbps, measureUploadMbps]);

    // Initial lightweight measurement on mount + passive 30s ping when tab is visible
    useEffect(() => {
        let alive = true;
        const init = async () => {
            await runQuickPing();
            if (!alive || !navigator.onLine) return;
            // Single lightweight 128 KB initial download probe so Navbar immediately displays real Mbps
            const dl = await measureDownloadMbps(128 * 1024);
            if (alive && dl) {
                setTelemetry((prev) => ({
                    ...prev,
                    downloadMbps: Number(dl.mbps.toFixed(2)),
                    lastUpdatedAt: new Date(),
                }));
            }
        };
        void init();

        const interval = window.setInterval(() => {
            if (document.visibilityState === 'visible' && !runningFullTestRef.current) {
                void runQuickPing();
            }
        }, 30000);

        const handleOnline = () => {
            setTelemetry((prev) => ({ ...prev, online: true }));
            void runQuickPing();
        };
        const handleOffline = () => {
            setTelemetry((prev) => ({ ...prev, online: false, reachable: false }));
        };

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            alive = false;
            window.clearInterval(interval);
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, [runQuickPing, measureDownloadMbps]);

    // Trigger full benchmark once when user first expands the panel so Upload & Server Capacity populate immediately
    useEffect(() => {
        if (isOpen && !autoExpandedBenchDoneRef.current && telemetry.online) {
            autoExpandedBenchDoneRef.current = true;
            void runFullBenchmark();
        }
    }, [isOpen, telemetry.online, runFullBenchmark]);

    // Close popover on outside click or Escape
    useEffect(() => {
        if (!isOpen) return;
        const onDown = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsOpen(false);
        };
        document.addEventListener('pointerdown', onDown);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onDown);
            document.removeEventListener('keydown', onKey);
        };
    }, [isOpen]);

    const grade: QualityGrade = useMemo(() => {
        if (!telemetry.online || !telemetry.reachable) return 'offline';
        const ping = telemetry.pingMs ?? 50;
        const dl = telemetry.downloadMbps ?? 10;
        if (!telemetry.dbOk) return 'poor';
        if (ping <= 35 && dl >= 15) return 'excellent';
        if (ping <= 90 && dl >= 5) return 'good';
        if (ping <= 220 && dl >= 1.5) return 'fair';
        return 'poor';
    }, [telemetry]);

    const gradeMeta = useMemo(() => {
        switch (grade) {
            case 'excellent':
                return {
                    label: 'Sangat Cepat',
                    bars: 4,
                    dotCls: 'bg-emerald-500',
                    textCls: 'text-emerald-700 dark:text-emerald-300',
                    badgeCls:
                        'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300',
                    barColor: '#10b981',
                    strokeColor: '#10b981',
                };
            case 'good':
                return {
                    label: 'Stabil',
                    bars: 3,
                    dotCls: 'bg-teal-500',
                    textCls: 'text-teal-700 dark:text-teal-300',
                    badgeCls:
                        'bg-teal-50 dark:bg-teal-950/60 border-teal-200 dark:border-teal-700/60 text-teal-700 dark:text-teal-300',
                    barColor: '#14b8a6',
                    strokeColor: '#14b8a6',
                };
            case 'fair':
                return {
                    label: 'Cukup',
                    bars: 2,
                    dotCls: 'bg-amber-500',
                    textCls: 'text-amber-700 dark:text-amber-300',
                    badgeCls:
                        'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-700/60 text-amber-700 dark:text-amber-300',
                    barColor: '#f59e0b',
                    strokeColor: '#f59e0b',
                };
            case 'poor':
                return {
                    label: 'Lambat',
                    bars: 1,
                    dotCls: 'bg-rose-500',
                    textCls: 'text-rose-700 dark:text-rose-300',
                    badgeCls:
                        'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-700/60 text-rose-700 dark:text-rose-300',
                    barColor: '#f43f5e',
                    strokeColor: '#f43f5e',
                };
            default:
                return {
                    label: 'Offline',
                    bars: 0,
                    dotCls: 'bg-rose-600',
                    textCls: 'text-rose-700 dark:text-rose-300',
                    badgeCls:
                        'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300',
                    barColor: '#e11d48',
                    strokeColor: '#e11d48',
                };
        }
    }, [grade]);

    const sparklineData = useMemo(() => {
        const pts = telemetry.historyMs;
        if (!pts.length) return null;
        const min = Math.min(...pts);
        const max = Math.max(...pts);
        const avg = Math.round(pts.reduce((a, b) => a + b, 0) / pts.length);
        const w = 320;
        const h = 58;
        const padX = 8;
        const padY = 8;
        const span = Math.max(10, max - min);
        const coords = pts.map((val, idx) => {
            const x =
                pts.length === 1
                    ? w / 2
                    : padX + (idx / (pts.length - 1)) * (w - padX * 2);
            const y = h - padY - ((val - min) / span) * (h - padY * 2);
            return { x, y, val };
        });
        const linePath = coords
            .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
            .join(' ');
        const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${h} L ${coords[0].x.toFixed(1)} ${h} Z`;
        return { min, max, avg, w, h, coords, linePath, areaPath };
    }, [telemetry.historyMs]);

    const insightText = useMemo(() => {
        if (!telemetry.online) {
            return 'Perangkat sedang offline. Periksa sambungan Wi-Fi / kabel LAN sebelum menyimpan inspeksi.';
        }
        if (!telemetry.reachable) {
            return 'Server QGate tidak merespons. Pastikan layanan backend aktif atau cek URL server.';
        }
        if (!telemetry.dbOk) {
            return 'Server aktif tetapi koneksi database sedang terganggu. Hubungi Admin IT.';
        }
        if (telemetry.jitterMs !== null && telemetry.jitterMs > 40) {
            return 'Jitter cukup tinggi — sinyal Wi-Fi kurang stabil, mungkin terjadi jeda saat unggah foto.';
        }
        if (grade === 'excellent') {
            return telemetry.connectionScope === 'intranet'
                ? 'Koneksi Intranet LAN sangat prima — streaming Video SOP, scan barcode, & unggah 3 foto berjalan instan.'
                : 'Koneksi Internet sangat cepat — seluruh fitur inspeksi, video SOP, dan cetak PDF siap lancar.';
        }
        if (grade === 'good') {
            return 'Koneksi stabil dan kapasitas server optimal untuk input inspeksi maupun pemutaran SOP.';
        }
        return 'Koneksi terasa lambat — disarankan hindari unggah foto beruntun atau pindah ke area sinyal lebih kuat.';
    }, [telemetry, grade]);

    const dlPercent = Math.min(100, Math.round(((telemetry.downloadMbps ?? 0) / 100) * 100));
    const ulPercent = Math.min(100, Math.round(((telemetry.uploadMbps ?? 0) / 50) * 100));

    return (
        <div className="relative" ref={containerRef}>
            {/* Compact Interactive Navbar Pill */}
            <button
                type="button"
                onClick={() => {
                    hapticTap();
                    setIsOpen((prev) => !prev);
                }}
                aria-expanded={isOpen}
                aria-label="Detail kecepatan koneksi dan kapasitas server"
                title="Status Koneksi & Kapasitas Server — klik untuk detail & uji kecepatan"
                className={`inline-flex items-center gap-1.5 sm:gap-2 rounded-lg border px-2 sm:px-2.5 py-1.5 text-[11px] font-semibold active:scale-95 transition-all ${
                    isOpen
                        ? 'border-teal-500 ring-2 ring-teal-500/20 bg-teal-50/70 dark:bg-teal-950/40 text-slate-900 dark:text-white'
                        : grade === 'offline' || grade === 'poor'
                          ? 'border-rose-300 dark:border-rose-700/70 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-teal-500/60 hover:bg-slate-50 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200'
                }`}
            >
                {grade === 'offline' ? (
                    <WifiOff className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                ) : (
                    <span className="inline-flex items-end gap-[2px] h-3.5 shrink-0" aria-hidden="true">
                        {[1, 2, 3, 4].map((level) => (
                            <span
                                key={level}
                                className={`w-[3px] rounded-full transition-all duration-300 ${
                                    level <= gradeMeta.bars
                                        ? gradeMeta.dotCls
                                        : 'bg-slate-300 dark:bg-slate-700'
                                }`}
                                style={{ height: `${level * 25}%` }}
                            />
                        ))}
                    </span>
                )}

                {testingStage ? (
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-teal-700 dark:text-teal-300">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span className="hidden sm:inline">Menguji...</span>
                    </span>
                ) : grade === 'offline' ? (
                    <span className="font-mono text-rose-700 dark:text-rose-300">Offline</span>
                ) : (
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                        {telemetry.downloadMbps !== null && (
                            <span className="hidden md:inline text-slate-900 dark:text-white">
                                {formatCompactMbps(telemetry.downloadMbps)}
                            </span>
                        )}
                        {telemetry.downloadMbps !== null && telemetry.pingMs !== null && (
                            <span className="hidden md:inline text-slate-400 dark:text-slate-600">·</span>
                        )}
                        <span className={gradeMeta.textCls}>
                            {telemetry.pingMs !== null ? `${telemetry.pingMs}ms` : '...'}
                        </span>
                    </span>
                )}
            </button>

            {/* Interactive Telemetry Popover */}
            {isOpen && (
                <div
                    role="dialog"
                    aria-label="Panel telemetri jaringan dan server"
                    data-lenis-prevent
                    className="fixed inset-x-3 top-[calc(3.75rem+env(safe-area-inset-top,0px))] max-h-[calc(100dvh-5.5rem)] overflow-y-auto overscroll-contain sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[390px] sm:max-h-[80vh] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] shadow-2xl z-50 text-left animate-catch-pop"
                >
                    {/* Header */}
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                    className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full border ${gradeMeta.badgeCls}`}
                                >
                                    <span
                                        className={`w-1.5 h-1.5 rounded-full ${gradeMeta.dotCls} ${
                                            grade !== 'offline' ? 'animate-pulse' : ''
                                        }`}
                                    />
                                    {gradeMeta.label}
                                </span>
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300/80 dark:border-slate-700">
                                    {telemetry.connectionScope === 'intranet' ? (
                                        <Network className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                                    ) : (
                                        <Globe className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                                    )}
                                    <span>
                                        {telemetry.connectionScope === 'intranet'
                                            ? 'Intranet LAN'
                                            : 'Internet / HTTPS'}
                                    </span>
                                    {telemetry.browserLinkType && (
                                        <span className="uppercase opacity-75">
                                            · {telemetry.browserLinkType}
                                        </span>
                                    )}
                                </span>
                            </div>
                        </div>

                        <button
                            type="button"
                            disabled={Boolean(testingStage)}
                            onClick={() => {
                                hapticTap();
                                void runFullBenchmark();
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 active:scale-95 disabled:opacity-60 px-2.5 py-1.5 text-[11px] font-semibold text-white transition shrink-0"
                        >
                            <RefreshCw className={`w-3 h-3 ${testingStage ? 'animate-spin' : ''}`} />
                            <span>{testingStage ? 'Menguji' : 'Uji Lengkap'}</span>
                        </button>
                    </div>

                    <div className="p-4 space-y-3.5">
                        {testingStage && (
                            <div className="rounded-lg border border-teal-500/30 bg-teal-50/70 dark:bg-teal-950/30 px-3 py-1.5 text-[11px] font-medium text-teal-800 dark:text-teal-200 flex items-center gap-2">
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600 dark:text-teal-400 shrink-0" />
                                <span>{testingStage}</span>
                            </div>
                        )}

                        {/* 2x2 Interactive Telemetry Cards */}
                        <div className="grid grid-cols-2 gap-2.5">
                            {/* Download Speed */}
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3 space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                                    <span className="inline-flex items-center gap-1 font-semibold">
                                        <ArrowDown className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                                        Unduh
                                    </span>
                                    <span className="text-[10px]">Video SOP</span>
                                </div>
                                <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                    {formatMbps(telemetry.downloadMbps)}
                                </p>
                                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                    <div
                                        className="h-full rounded-full transition-all duration-500"
                                        style={{
                                            width: `${Math.max(4, dlPercent)}%`,
                                            backgroundColor: gradeMeta.barColor,
                                        }}
                                    />
                                </div>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                    Video 10 MB: {estimateTransferSeconds(10, telemetry.downloadMbps)}
                                </p>
                            </div>

                            {/* Upload Speed */}
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3 space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                                    <span className="inline-flex items-center gap-1 font-semibold">
                                        <ArrowUp className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                                        Unggah
                                    </span>
                                    <span className="text-[10px]">Foto Inspeksi</span>
                                </div>
                                <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                    {formatMbps(telemetry.uploadMbps)}
                                </p>
                                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                    <div
                                        className="h-full rounded-full bg-indigo-500 transition-all duration-500"
                                        style={{
                                            width: `${telemetry.uploadMbps !== null ? Math.max(4, ulPercent) : 0}%`,
                                        }}
                                    />
                                </div>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                    Foto 1 MB: {estimateTransferSeconds(1, telemetry.uploadMbps)}
                                </p>
                            </div>

                            {/* Ping, Jitter & DB Latency */}
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3 space-y-1">
                                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                                    <span className="inline-flex items-center gap-1 font-semibold">
                                        <Activity className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                        Latensi
                                    </span>
                                    <span className="inline-flex items-center gap-0.5 text-[10px]">
                                        <Database className="w-2.5 h-2.5" />
                                        {telemetry.dbOk
                                            ? telemetry.dbLatencyMs !== null
                                                ? `${telemetry.dbLatencyMs}ms`
                                                : 'OK'
                                            : 'Err'}
                                    </span>
                                </div>
                                <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                    {telemetry.pingMs !== null ? `${telemetry.pingMs} ms` : '—'}
                                </p>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                                    Jitter: {telemetry.jitterMs !== null ? `±${telemetry.jitterMs} ms` : '—'}
                                </p>
                            </div>

                            {/* Server Request Capability */}
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3 space-y-1">
                                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                                    <span className="inline-flex items-center gap-1 font-semibold">
                                        <Server className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                        Server
                                    </span>
                                    <span
                                        className={`text-[10px] font-semibold ${
                                            telemetry.loadLevel === 'optimal'
                                                ? 'text-emerald-700 dark:text-emerald-400'
                                                : telemetry.loadLevel === 'moderate'
                                                  ? 'text-amber-700 dark:text-amber-400'
                                                  : 'text-rose-700 dark:text-rose-400'
                                        }`}
                                    >
                                        {telemetry.loadLevel === 'optimal'
                                            ? 'Optimal'
                                            : telemetry.loadLevel === 'moderate'
                                              ? 'Sedang'
                                              : 'Sibuk'}
                                    </span>
                                </div>
                                <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                    {telemetry.serverBurstRps !== null
                                        ? `${telemetry.serverBurstRps} req/s`
                                        : '—'}
                                </p>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                                    {telemetry.serverSuccessRate !== null
                                        ? `Sukses ${telemetry.serverSuccessRate}% · ${telemetry.serverBurstAvgMs ?? '-'}ms`
                                        : 'Klik Uji Lengkap'}
                                </p>
                            </div>
                        </div>

                        {/* Interactive Live Latency Sparkline */}
                        {sparklineData && (
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 p-3 space-y-1.5">
                                <div className="flex items-center justify-between text-[11px]">
                                    <span className="font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1">
                                        <Zap className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                                        Grafik Stabilitas Ping ({telemetry.historyMs.length} sampel)
                                    </span>
                                    <span className="font-mono text-[10px] text-slate-600 dark:text-slate-400">
                                        {hoveredSampleIdx !== null && sparklineData.coords[hoveredSampleIdx]
                                            ? `Sampel #${hoveredSampleIdx + 1}: ${sparklineData.coords[hoveredSampleIdx].val} ms`
                                            : `Min ${sparklineData.min} · Avg ${sparklineData.avg} · Max ${sparklineData.max} ms`}
                                    </span>
                                </div>
                                <svg
                                    viewBox={`0 0 ${sparklineData.w} ${sparklineData.h}`}
                                    className="w-full h-14 overflow-visible"
                                    onMouseLeave={() => setHoveredSampleIdx(null)}
                                >
                                    <defs>
                                        <linearGradient id="qgateNetSparkFill" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stopColor={gradeMeta.strokeColor} stopOpacity="0.28" />
                                            <stop offset="100%" stopColor={gradeMeta.strokeColor} stopOpacity="0.02" />
                                        </linearGradient>
                                    </defs>
                                    <path d={sparklineData.areaPath} fill="url(#qgateNetSparkFill)" />
                                    <path
                                        d={sparklineData.linePath}
                                        fill="none"
                                        stroke={gradeMeta.strokeColor}
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    />
                                    {sparklineData.coords.map((pt, idx) => (
                                        <g key={idx}>
                                            <circle
                                                cx={pt.x}
                                                cy={pt.y}
                                                r={hoveredSampleIdx === idx ? 4.5 : 2.8}
                                                fill={gradeMeta.strokeColor}
                                                className="transition-all cursor-pointer"
                                                onMouseEnter={() => setHoveredSampleIdx(idx)}
                                                onClick={() => setHoveredSampleIdx(idx)}
                                            />
                                        </g>
                                    ))}
                                </svg>
                            </div>
                        )}

                        {/* Shopfloor Insight + Footer */}
                        <div className="rounded-xl bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                            {insightText}
                        </div>

                        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 pt-0.5">
                            <span>Aman Intranet &amp; Internet (uji lokal tanpa server luar)</span>
                            <span className="font-mono">
                                {telemetry.lastUpdatedAt
                                    ? telemetry.lastUpdatedAt.toLocaleTimeString('id-ID', {
                                          hour: '2-digit',
                                          minute: '2-digit',
                                          second: '2-digit',
                                      })
                                    : '—'}
                            </span>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
