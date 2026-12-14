import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { apiRequest, formatBytes } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { usePlant } from '../context/PlantContext';
import { DashboardStats, PlantDashboardSummary } from '../types';
import { DashboardSkeleton } from '../components/Skeleton';
import { RollingNumber } from '../components/RollingNumber';
import {
  Scan,
  Folder,
  HardDrive,
  Monitor,
  FileSpreadsheet,
  QrCode,
  RefreshCw,
  TrendingUp,
  Clock,
  ArrowUpRight,
  Building2,
  Database,
  FileVideo,
} from 'lucide-react';

type DashboardScope = 'ALL' | 'KIIC' | 'GIIC';

const PLANT_META: Record<'KIIC' | 'GIIC', { city: string; label: string; dot: string; badge: string; ring: string }> = {
  KIIC: {
    city: 'Karawang',
    label: 'Area KIIC',
    dot: 'bg-teal-500',
    badge: 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800',
    ring: 'ring-1 ring-teal-500/40 border-teal-300 dark:border-teal-700',
  },
  GIIC: {
    city: 'Cikarang',
    label: 'Area GIIC',
    dot: 'bg-indigo-500',
    badge: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
    ring: 'ring-1 ring-indigo-500/40 border-indigo-300 dark:border-indigo-700',
  },
};

export const Dashboard: React.FC = () => {
  const { user } = useAuth();
  const { activePlant, canSwitchPlants, switchPlant } = usePlant();
  const [scope, setScope] = useState<DashboardScope>(() => (canSwitchPlants ? 'ALL' : activePlant));
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const prefersReduced = useReducedMotion();
  const dashboardScopeRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (prefersReduced || !stats) return;
      gsap.from('.dash-stagger-card', {
        y: 14,
        opacity: 0,
        duration: 0.42,
        stagger: 0.055,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      });
    },
    { scope: dashboardScopeRef, dependencies: [Boolean(stats)] }
  );

  useEffect(() => {
    if (!canSwitchPlants) {
      setScope(activePlant);
    }
  }, [canSwitchPlants, activePlant]);

  const fetchStats = useCallback(async () => {
    setIsLoading(true);
    try {
      const qs = scope === 'ALL' ? '' : `?plant=${scope}`;
      const res = await apiRequest<{ success: boolean; data: DashboardStats }>(`/dashboard/stats${qs}`);
      if (res.success && res.data) {
        setStats(res.data);
      }
    } catch (err) {
      console.error('Failed to load dashboard stats:', err);
    } finally {
      setIsLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void fetchStats();
    const interval = setInterval(() => void fetchStats(), 30000);
    return () => clearInterval(interval);
  }, [fetchStats]);

  const hasMenu = (key: string) => Boolean(user?.menus?.some((m) => m.key === key));

  const handleSelectScope = (next: DashboardScope) => {
    setScope(next);
    if (next === 'KIIC' || next === 'GIIC') {
      switchPlant(next);
    }
  };

  const targetPlantSlug = (scope === 'ALL' ? activePlant : scope).toLowerCase();

  if (isLoading && !stats) {
    return <DashboardSkeleton label="Memuat Dashboard Quality Gate..." />;
  }

  return (
    <div ref={dashboardScopeRef} className="p-5 sm:p-6 space-y-6 max-w-7xl mx-auto">
      {/* Page Header & Area Filter */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Dashboard Quality Gate
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Ringkasan scan SOP, workstation aktif, dan performa area pabrik
            {scope === 'ALL' ? ' (KIIC & GIIC)' : ` — ${PLANT_META[scope].label} (${PLANT_META[scope].city})`}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canSwitchPlants && (
            <div
              role="group"
              aria-label="Filter tampilan area pabrik"
              className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold"
            >
              {([
                { id: 'ALL', label: 'Semua Area' },
                { id: 'KIIC', label: 'KIIC' },
                { id: 'GIIC', label: 'GIIC' },
              ] as const).map((tab) => {
                const selected = scope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectScope(tab.id)}
                    aria-pressed={selected}
                    className={`relative px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer ${
                      selected
                        ? 'text-slate-900 dark:text-white'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="dashboard-scope-pill"
                        transition={
                          prefersReduced
                            ? { duration: 0.01 }
                            : { type: 'spring', stiffness: 450, damping: 32 }
                        }
                        className="absolute inset-0 rounded-lg bg-white dark:bg-slate-800 shadow-sm border border-slate-200/80 dark:border-slate-700"
                      />
                    )}
                    {tab.id !== 'ALL' && (
                      <span
                        className={`relative z-10 w-1.5 h-1.5 rounded-full ${
                          tab.id === 'KIIC' ? 'bg-teal-500' : 'bg-indigo-500'
                        }`}
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={() => void fetchStats()}
            className="px-3 py-2 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-800 transition flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-teal-500' : ''}`} />
            <span>Refresh</span>
          </button>

          <Link
            to="/scan"
            className="px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 shadow-sm"
          >
            <QrCode className="w-4 h-4" />
            <span>Buka Scanner</span>
          </Link>
        </div>
      </div>

      {/* Categorized Side-by-Side Area Overview for Super Admin, Admin, Supervisor */}
      {canSwitchPlants && stats?.plant_summary && (
        <section aria-label="Ringkasan per Area Pabrik" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {(['KIIC', 'GIIC'] as const).map((plantKey) => {
            const pStats: PlantDashboardSummary = stats.plant_summary![plantKey];
            const meta = PLANT_META[plantKey];
            const isSelected = scope === plantKey;
            const slug = plantKey.toLowerCase();
            const matchPct =
              pStats.total_scans > 0 ? ((pStats.match_scans / pStats.total_scans) * 100).toFixed(1) : '100.0';

            return (
              <div
                key={plantKey}
                className={`p-5 rounded-2xl bg-white dark:bg-[#111827] border transition ${
                  isSelected ? meta.ring : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center ${meta.badge}`}>
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white">{meta.label}</h2>
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {meta.city}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Match Rate {matchPct}% ({pStats.total_scans.toLocaleString('id-ID')} total scan)
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSelectScope(isSelected ? 'ALL' : plantKey)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                      isSelected
                        ? meta.badge
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    {isSelected ? 'Sedang Difilter' : `Fokus ${plantKey}`}
                  </button>
                </div>

                {/* Plant Key Figures */}
                <div className="grid grid-cols-3 gap-2 sm:gap-3 mt-4">
                  <div className="min-w-0 p-2.5 sm:p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800/80">
                    <span className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 dark:text-slate-400 block truncate">
                      Scan Hari Ini
                    </span>
                    <span className="text-base sm:text-lg font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-0.5 block">
                      <RollingNumber value={pStats.today_scans} />
                    </span>
                  </div>
                  <div className="min-w-0 p-2.5 sm:p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800/80">
                    <span className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 dark:text-slate-400 block truncate">
                      Folder / Video
                    </span>
                    <span className="text-base sm:text-lg font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-0.5 block">
                      <RollingNumber value={pStats.total_folders} />
                      <span className="text-[11px] sm:text-xs font-medium text-slate-400 ml-0.5 sm:ml-1">/ {pStats.total_videos}</span>
                    </span>
                  </div>
                  <div className="min-w-0 p-2.5 sm:p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800/80">
                    <span className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 dark:text-slate-400 block truncate">
                      Workstation
                    </span>
                    <span className="text-base sm:text-lg font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-0.5 block">
                      <RollingNumber value={pStats.active_computers} />
                      <span className="text-[11px] sm:text-xs font-medium text-slate-400 ml-0.5 sm:ml-1">/ {pStats.total_computers}</span>
                    </span>
                  </div>
                </div>

                {/* Quick Area Links */}
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-2 text-[11px] font-medium">
                  {hasMenu(`videos.${slug}`) && (
                    <Link
                      to={`/videos/${slug}`}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 flex items-center gap-1 transition"
                    >
                      <FileVideo className="w-3 h-3" />
                      <span>Video {plantKey}</span>
                    </Link>
                  )}
                  {hasMenu(`master.${slug}`) && (
                    <Link
                      to={`/master/${slug}`}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 flex items-center gap-1 transition"
                    >
                      <Database className="w-3 h-3" />
                      <span>Data Master {plantKey}</span>
                    </Link>
                  )}
                  {hasMenu(`workstations.${slug}`) && (
                    <Link
                      to={`/computers/${slug}`}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 flex items-center gap-1 transition"
                    >
                      <Monitor className="w-3 h-3" />
                      <span>Workstation</span>
                    </Link>
                  )}
                  {hasMenu(`scan_logs.${slug}`) && (
                    <Link
                      to={`/logs/${slug}`}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 flex items-center gap-1 transition"
                    >
                      <FileSpreadsheet className="w-3 h-3" />
                      <span>Log Scan</span>
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="dash-stagger-card p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Scan Hari Ini
            </span>
            <div className="p-2 rounded-lg bg-teal-50 dark:bg-teal-500/10 text-teal-600 dark:text-teal-400">
              <Scan className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <RollingNumber
              value={stats?.scans.today_scans ?? 0}
              className="text-3xl font-bold text-slate-900 dark:text-white font-mono"
            />
            <span className="text-xs text-teal-600 dark:text-teal-400 font-semibold">
              ({stats?.scans.today_match_scans ?? 0} Match)
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Total scan seluruh workstation hari ini
          </p>
        </div>

        <div className="dash-stagger-card p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Tingkat Match SOP
            </span>
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <RollingNumber
              value={Number(stats?.scans.match_rate ?? 100)}
              decimals={1}
              suffix="%"
              className="text-3xl font-bold text-emerald-600 dark:text-emerald-400 font-mono"
            />
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              {stats?.scans.match_scans ?? 0} / {stats?.scans.total_scans ?? 0}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Rasio barcode yang cocok dengan folder SOP
          </p>
        </div>

        <div className="dash-stagger-card p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Folder &amp; Video SOP
            </span>
            <div className="p-2 rounded-lg bg-sky-50 dark:bg-sky-500/10 text-sky-600 dark:text-sky-400">
              <Folder className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <RollingNumber
              value={stats?.inventory.total_folders ?? 0}
              className="text-3xl font-bold text-slate-900 dark:text-white font-mono"
            />
            <span className="text-xs text-sky-600 dark:text-sky-400 font-semibold">
              ({stats?.inventory.total_videos ?? 0} Video)
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <HardDrive className="w-3 h-3" />
            Penyimpanan: {formatBytes(stats?.inventory.total_storage_bytes ?? 0)}
          </p>
        </div>

        <div className="dash-stagger-card p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Workstation Aktif
            </span>
            <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Monitor className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <RollingNumber
              value={stats?.stations.active_computers ?? 0}
              className="text-3xl font-bold text-slate-900 dark:text-white font-mono"
            />
            <span className="text-xs text-slate-500 dark:text-slate-400">
              dari {stats?.stations.total_computers ?? 0} Unit
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Workstation terdaftar pada {scope === 'ALL' ? 'KIIC & GIIC' : scope}
          </p>
        </div>
      </div>

      {/* Breakdown by Computer / Station */}
      <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Monitor className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Aktivitas Scan per Workstation
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Distribusi beban inspeksi berdasarkan workstation / line
            </p>
          </div>
          <Link
            to={`/logs/${targetPlantSlug}`}
            className="text-xs text-teal-600 dark:text-teal-400 hover:underline font-semibold flex items-center gap-1"
          >
            <span>Lihat Semua Log</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {stats?.computer_breakdown && stats.computer_breakdown.length > 0 ? (
            stats.computer_breakdown.map((comp) => {
              const compPlant = comp.plant === 'GIIC' ? 'GIIC' : 'KIIC';
              return (
                <div
                  key={`${comp.computer_code}-${compPlant}`}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-white dark:bg-slate-800 text-teal-700 dark:text-teal-300 border border-slate-200 dark:border-slate-700">
                        {comp.computer_code}
                      </span>
                      {scope === 'ALL' && (
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${PLANT_META[compPlant].badge}`}>
                          {compPlant}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono shrink-0">
                      Hari ini: <strong className="text-slate-900 dark:text-white">{comp.today_count}</strong>
                    </span>
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {comp.computer_name}
                    </h3>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      <span>
                        Total Scan: <strong className="text-slate-800 dark:text-slate-200">{comp.scan_count}</strong>
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        Match: {comp.match_count}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="col-span-full p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada aktivitas scan pada area ini.
            </div>
          )}
        </div>
      </div>

      {/* Live Recent Scans Feed */}
      <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            10 Scan Terakhir (Real-Time)
          </h2>
          <Link
            to={`/logs/${targetPlantSlug}`}
            className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold border border-slate-200 dark:border-slate-700 transition flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            <span>Ekspor Log ke Excel</span>
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase font-semibold">
                <th className="pb-3 pl-2">Waktu</th>
                <th className="pb-3">Area</th>
                <th className="pb-3">Workstation</th>
                <th className="pb-3">Barcode</th>
                <th className="pb-3">Part / Komponen</th>
                <th className="pb-3">Status</th>
                <th className="pb-3 text-right pr-2">Video</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {stats?.recent_scans && stats.recent_scans.length > 0 ? (
                stats.recent_scans.map((log) => {
                  const logPlant = log.plant === 'GIIC' ? 'GIIC' : 'KIIC';
                  return (
                    <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                      <td className="py-3 pl-2 text-slate-500 dark:text-slate-400 font-mono whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString('id-ID')}
                      </td>
                      <td className="py-3">
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${PLANT_META[logPlant].badge}`}>
                          {logPlant}
                        </span>
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-teal-700 dark:text-teal-400 font-semibold">
                            {log.computer_code}
                          </span>
                          <span className="text-slate-700 dark:text-slate-300 truncate max-w-[180px]">
                            {log.computer_name}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 font-mono font-semibold text-slate-900 dark:text-white">
                        {log.barcode}
                      </td>
                      <td className="py-3 text-slate-600 dark:text-slate-300">
                        {log.part_name || '-'}
                      </td>
                      <td className="py-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                            log.status === 'MATCH'
                              ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : 'bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="py-3 pr-2 text-right font-mono text-slate-500 dark:text-slate-400">
                        {log.videos_count > 0 ? (
                          <span className="text-teal-600 dark:text-teal-400 font-semibold">
                            {log.videos_count} Video
                          </span>
                        ) : (
                          '-'
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada riwayat scan pada area ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
