import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatBytes } from '../utils/api';
import { DashboardStats } from '../types';
import { 
  Scan, 
  CheckCircle2, 
  AlertTriangle, 
  Folder, 
  FileVideo, 
  HardDrive, 
  Monitor, 
  FileSpreadsheet, 
  QrCode, 
  RefreshCw,
  TrendingUp,
  Clock,
  ArrowUpRight
} from 'lucide-react';

export const Dashboard: React.FC = () => {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchStats = async () => {
    setIsLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; data: DashboardStats }>('/dashboard/stats');
      if (res.success && res.data) {
        setStats(res.data);
      }
    } catch (err) {
      console.error('Failed to load dashboard stats:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
    // Auto-refresh stats every 30 seconds
    const interval = setInterval(fetchStats, 30000);
    return () => clearInterval(interval);
  }, []);

  if (isLoading && !stats) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <RefreshCw className="w-8 h-8 text-teal-400 animate-spin" />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Top Banner & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Quality Gate Control Dashboard
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Overview of quality inspection metrics, active workstations, and barcode scan records.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={fetchStats}
            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-semibold border border-slate-700 transition flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-teal-400' : ''}`} />
            <span>Refresh Data</span>
          </button>

          <Link
            to="/scan"
            className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-teal-900/40"
          >
            <QrCode className="w-4 h-4" />
            <span>Open Scanner</span>
          </Link>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Scan Hari Ini */}
        <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-2 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Scans Today
            </span>
            <div className="p-2 rounded-xl bg-teal-500/10 text-teal-400 border border-teal-500/20">
              <Scan className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-white font-mono">
              {stats?.scans.today_scans ?? 0}
            </span>
            <span className="text-xs text-teal-400 font-semibold">
              ({stats?.scans.today_match_scans ?? 0} Match)
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            Total scans across all stations today
          </p>
        </div>

        {/* Card 2: Match Success Rate */}
        <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-2 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Match Rate
            </span>
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-emerald-400 font-mono">
              {stats?.scans.match_rate ?? '100'}%
            </span>
            <span className="text-xs text-slate-400">
              {stats?.scans.match_scans} / {stats?.scans.total_scans}
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            Ratio of barcodes matching SOP folders
          </p>
        </div>

        {/* Card 3: Barcode Folders & Videos */}
        <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-2 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Folders & Videos
            </span>
            <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <Folder className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-white font-mono">
              {stats?.inventory.total_folders ?? 0}
            </span>
            <span className="text-xs text-cyan-400 font-semibold">
              ({stats?.inventory.total_videos ?? 0} Videos)
            </span>
          </div>
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            <HardDrive className="w-3 h-3" />
            Storage: {formatBytes(stats?.inventory.total_storage_bytes ?? 0)}
          </p>
        </div>

        {/* Card 4: Active Workstations */}
        <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-2 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Active Stations
            </span>
            <div className="p-2 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
              <Monitor className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-white font-mono">
              {stats?.stations.active_computers ?? 0}
            </span>
            <span className="text-xs text-slate-400">
              of {stats?.stations.total_computers ?? 0} Units
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            Registered workstation Primary Keys
          </p>
        </div>
      </div>

      {/* Breakdown by Computer / Station */}
      <div className="p-6 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-white flex items-center gap-2">
              <Monitor className="w-4 h-4 text-teal-400" />
              Scan Activity by Workstation
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Inspection workload distribution across workstations / lines
            </p>
          </div>
          <Link
            to="/logs"
            className="text-xs text-teal-400 hover:text-teal-300 font-semibold flex items-center gap-1"
          >
            <span>View Full Logs</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {stats?.computer_breakdown && stats.computer_breakdown.length > 0 ? (
            stats.computer_breakdown.map((comp) => (
              <div
                key={comp.computer_code}
                className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-slate-700 transition space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-800 text-teal-300 border border-slate-700">
                    {comp.computer_code}
                  </span>
                  <span className="text-xs text-slate-400 font-mono">
                    Today: <strong className="text-white">{comp.today_count}</strong>
                  </span>
                </div>
                <div>
                  <h3 className="text-xs font-bold text-white truncate">{comp.computer_name}</h3>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1">
                    <span>Total Scans: <strong className="text-slate-200">{comp.scan_count}</strong></span>
                    <span className="text-emerald-400 font-semibold">
                      Match: {comp.match_count}
                    </span>
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="col-span-full p-8 text-center text-xs text-slate-400">
              No scan activity recorded yet.
            </div>
          )}
        </div>
      </div>

      {/* Live Recent Scans Feed */}
      <div className="p-6 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-teal-400" />
            Recent 10 Scan Records (Real-Time)
          </h2>
          <Link
            to="/logs"
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-semibold border border-slate-700 transition flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-teal-400" />
            <span>Export Logs to Excel</span>
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 uppercase font-semibold">
                <th className="pb-3 pl-2">Timestamp</th>
                <th className="pb-3">Workstation</th>
                <th className="pb-3">Barcode</th>
                <th className="pb-3">Part / Component</th>
                <th className="pb-3">Status</th>
                <th className="pb-3 text-right pr-2">Videos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {stats?.recent_scans && stats.recent_scans.length > 0 ? (
                stats.recent_scans.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/30 transition">
                    <td className="py-3 pl-2 text-slate-400 font-mono">
                      {new Date(log.created_at).toLocaleString('en-US')}
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-teal-400 font-bold">
                          {log.computer_code}
                        </span>
                        <span className="text-slate-300 truncate max-w-xs">{log.computer_name}</span>
                      </div>
                    </td>
                    <td className="py-3 font-mono font-bold text-white">
                      {log.barcode}
                    </td>
                    <td className="py-3 text-slate-300">
                      {log.part_name || '-'}
                    </td>
                    <td className="py-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          log.status === 'MATCH'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : 'bg-rose-950 text-rose-300 border border-rose-800'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="py-3 pr-2 text-right font-mono text-slate-400">
                      {log.videos_count > 0 ? (
                        <span className="text-teal-400 font-bold">{log.videos_count} Video{log.videos_count > 1 ? 's' : ''}</span>
                      ) : (
                        '-'
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No scan history recorded yet.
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
