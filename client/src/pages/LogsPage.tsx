import React, { useState, useEffect } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiRequest, downloadAuthenticatedFile, saveOrDownloadBlob } from '../utils/api';
import { ScanLog, Computer } from '../types';
import { 
  Calendar, 
  Filter, 
  RotateCcw, 
  Download, 
  Search, 
  ChevronLeft, 
  ChevronRight, 
  Loader2,
  Info,
  FileSpreadsheet,
  FileText,
  Lock
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStation } from '../context/StationContext';
import { DropdownMenu } from '../components/DropdownMenu';
import { detectAutoPlantFromGps, PlantCode } from '../utils/plantLocation';

interface LogsPageProps {
  forcedPlant?: PlantCode;
}

export const LogsPage: React.FC<LogsPageProps> = ({ forcedPlant }) => {
  const { user } = useAuth();
  const canViewAllLogs = user?.permissions?.includes('scan_logs.view_all') ?? false;
  const { computerCode } = useStation();

  // Users without all-workstation permission default to their assigned station.
  const defaultStation = !canViewAllLogs ? (user?.assigned_computer_code || computerCode || 'PC-LINE-01') : 'ALL';

  const [logs, setLogs] = useState<ScanLog[]>([]);
  const [computers, setComputers] = useState<Computer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [plantFilter, setPlantFilter] = useState<'ALL' | PlantCode>(forcedPlant || 'ALL');
  const [gpsPlantNote, setGpsPlantNote] = useState<string>('');

  // Filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [todayOnly, setTodayOnly] = useState(false);
  const [selectedComputer, setSelectedComputer] = useState(defaultStation);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  // Sync forcedPlant or auto-detect via GPS when no subnav plant is forced
  useEffect(() => {
    if (forcedPlant) {
      setPlantFilter(forcedPlant);
      setGpsPlantNote(`Mode Plant ${forcedPlant} (${forcedPlant === 'KIIC' ? 'Karawang' : 'Cikarang'})`);
      return;
    }
    let alive = true;
    void detectAutoPlantFromGps(user?.plant).then((res) => {
      if (!alive) return;
      setPlantFilter(res.plant);
      setGpsPlantNote(res.message);
    });
    return () => {
      alive = false;
    };
  }, [forcedPlant, user?.plant]);

  // Load computers list for filter dropdown
  const fetchComputers = async () => {
    try {
      const qs = plantFilter !== 'ALL' ? `?plant=${plantFilter}` : '';
      const res = await apiRequest<{ success: boolean; computers: Computer[] }>(`/scan/computers${qs}`);
      if (res.success) {
        setComputers(res.computers);
      }
    } catch (err) {
      console.warn('Failed to load computers:', err);
    }
  };

  // Fetch logs based on active filters
  const fetchLogs = async (page = 1) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      params.append('page', page.toString());
      params.append('limit', '20');

      if (plantFilter !== 'ALL') {
        params.append('plant', plantFilter);
      }

      if (todayOnly) {
        params.append('today_only', 'true');
      } else {
        if (fromDate) params.append('from_date', fromDate);
        if (toDate) params.append('to_date', toDate);
      }

      if (selectedComputer !== 'ALL') {
        params.append('computer_code', selectedComputer);
      }

      if (statusFilter !== 'ALL') {
        params.append('status', statusFilter);
      }

      if (search.trim()) {
        params.append('search', search.trim());
      }

      const res = await apiRequest<{
        success: boolean;
        data: ScanLog[];
        pagination: {
          page: number;
          limit: number;
          total_records: number;
          total_pages: number;
        };
      }>(`/logs?${params.toString()}`);

      if (res.success) {
        setLogs(res.data);
        setCurrentPage(res.pagination.page);
        setTotalPages(res.pagination.total_pages);
        setTotalRecords(res.pagination.total_records);
      }
    } catch (err) {
      console.error('Failed to load logs:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchComputers();
  }, [plantFilter]);

  useEffect(() => {
    if (!canViewAllLogs) {
      const station = user?.assigned_computer_code || computerCode || 'PC-LINE-01';
      setSelectedComputer(station);
    }
  }, [canViewAllLogs, user?.assigned_computer_code, computerCode]);

  useEffect(() => {
    fetchLogs(1);
  }, [fromDate, toDate, todayOnly, selectedComputer, statusFilter, plantFilter]);

  const handleResetFilter = () => {
    setFromDate('');
    setToDate('');
    setTodayOnly(false);
    setSelectedComputer(!canViewAllLogs ? (user?.assigned_computer_code || computerCode || 'PC-LINE-01') : 'ALL');
    setStatusFilter('ALL');
    setSearch('');
    if (!forcedPlant) setPlantFilter('ALL');
  };

  const handleToggleToday = () => {
    if (!todayOnly) {
      setFromDate('');
      setToDate('');
      setTodayOnly(true);
    } else {
      setTodayOnly(false);
    }
  };

  // Handle Excel Export (with multi-sheet per computer name!)
  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const params = new URLSearchParams();
      if (plantFilter !== 'ALL') {
        params.append('plant', plantFilter);
      }
      if (todayOnly) {
        params.append('today_only', 'true');
      } else {
        if (fromDate) params.append('from_date', fromDate);
        if (toDate) params.append('to_date', toDate);
      }

      if (selectedComputer !== 'ALL') {
        params.append('computer_code', selectedComputer);
      }

      if (statusFilter !== 'ALL') {
        params.append('status', statusFilter);
      }

      if (search.trim()) {
        params.append('search', search.trim());
      }

      const plantSuffix = plantFilter !== 'ALL' ? `_${plantFilter.toLowerCase()}` : '';
      await downloadAuthenticatedFile(`/logs/export?${params.toString()}`, `log_quality${plantSuffix}_${Date.now()}.xlsx`);
    } catch (err: unknown) {
      alert((err instanceof Error ? err.message : String(err)) || 'Failed to export logs.');
    } finally {
      setIsExporting(false);
    }
  };

  // Handle PDF Export
  const handleExportPdf = async () => {
    setIsExportingPdf(true);
    try {
      const params = new URLSearchParams();
      params.append('page', '1');
      params.append('limit', '10000');
      params.append('export', 'true');
      if (plantFilter !== 'ALL') {
        params.append('plant', plantFilter);
      }

      if (todayOnly) {
        params.append('today_only', 'true');
      } else {
        if (fromDate) params.append('from_date', fromDate);
        if (toDate) params.append('to_date', toDate);
      }

      if (selectedComputer !== 'ALL') {
        params.append('computer_code', selectedComputer);
      }

      if (statusFilter !== 'ALL') {
        params.append('status', statusFilter);
      }

      if (search.trim()) {
        params.append('search', search.trim());
      }

      const res = await apiRequest<{
        success: boolean;
        data: ScanLog[];
        pagination?: { total_records: number };
      }>(`/logs?${params.toString()}`);

      if (!res.success || !res.data) {
        throw new Error('Failed to fetch data for PDF export.');
      }

      const rowsData = res.data;
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

      // Title header
      doc.setFillColor(15, 118, 110);
      doc.rect(14, 10, 269, 16, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.text(`SYSTEM-QGATE - QUALITY INSPECTION LOG REPORT${plantFilter !== 'ALL' ? ` (${plantFilter})` : ''}`, 18, 20);

      // Subtitle
      doc.setTextColor(51, 65, 85);
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      const filterInfo = `${plantFilter === 'ALL' ? 'All Plants' : `Plant: ${plantFilter}`} | ${selectedComputer === 'ALL' ? 'All Workstations' : `Workstation: ${selectedComputer}`}`;
      const totalCount = res.pagination?.total_records ?? rowsData.length;
      doc.text(`Exported At: ${new Date().toLocaleString('en-US')} | Filter: ${filterInfo} | Total: ${totalCount} Scans`, 14, 32);

      // AutoTable
      autoTable(doc, {
        startY: 36,
        head: [['#', 'Scan Timestamp', 'Plant', 'Station Code', 'Workstation Name', 'Scanned Barcode', 'Part / Component', 'Status', 'Videos']],
        body: rowsData.map((row, idx) => [
          idx + 1,
          new Date(row.created_at).toLocaleString('en-US'),
          row.plant || 'KIIC',
          row.computer_code || '-',
          row.computer_name || '-',
          row.barcode,
          row.part_name || '-',
          row.status === 'MATCH' ? 'MATCH' : 'NOT FOUND',
          row.videos_count || 0
        ]),
        theme: 'striped',
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 7) {
            if (data.cell.raw === 'MATCH') {
              data.cell.styles.textColor = [6, 95, 70];
              data.cell.styles.fontStyle = 'bold';
            } else {
              data.cell.styles.textColor = [153, 27, 27];
              data.cell.styles.fontStyle = 'bold';
            }
          }
        }
      });

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const plantSuffix = plantFilter !== 'ALL' ? `_${plantFilter.toLowerCase()}` : '';
      await saveOrDownloadBlob(doc.output('blob'), `log_quality${plantSuffix}_${timestamp}.pdf`);
    } catch (err: unknown) {
      alert((err instanceof Error ? err.message : String(err)) || 'Failed to export logs to PDF.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div className="px-3.5 sm:px-6 py-4 sm:py-6 space-y-5 max-w-7xl mx-auto">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Log Scan Quality Gate{forcedPlant ? ` · ${forcedPlant}` : ''}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Riwayat pemindaian barcode dari workstation ({gpsPlantNote || 'KIIC & GIIC'}).
          </p>
        </div>

        {/* Clean Single Export Dropdown */}
        <div className="flex items-center gap-2 shrink-0">
          <DropdownMenu
            label={isExporting || isExportingPdf ? 'Mengekspor...' : 'Ekspor Log'}
            icon={
              isExporting || isExportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500" />
              ) : (
                <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              )
            }
            disabled={isExporting || isExportingPdf || totalRecords === 0}
            menuWidthClass="w-60"
            items={[
              {
                id: 'excel',
                label: 'Ekspor ke Excel (.xlsx)',
                description: 'Multi-sheet per workstation',
                icon: <FileSpreadsheet className="w-4 h-4 text-slate-400" />,
                disabled: isExporting || totalRecords === 0,
                onClick: () => void handleExportExcel(),
              },
              {
                id: 'pdf',
                label: 'Ekspor ke PDF (.pdf)',
                description: 'Laporan siap cetak (A4 landscape)',
                icon: <FileText className="w-4 h-4 text-slate-400" />,
                disabled: isExportingPdf || totalRecords === 0,
                onClick: () => void handleExportPdf(),
              },
            ]}
          />
        </div>
      </div>

      {/* Notice on Multi-sheet Excel Generation & Workstation Scope */}
      <div className={`p-3.5 rounded-xl border flex items-center gap-3 text-xs ${
        !canViewAllLogs
          ? 'bg-slate-900/80 border-teal-800/60 text-slate-300' 
          : 'bg-teal-950/40 border-teal-800/60 text-teal-200'
      }`}>
        {!canViewAllLogs ? (
          <>
            <Lock className="w-4 h-4 text-teal-400 shrink-0" />
            <span>
              <strong>Station Scoped Access:</strong> You are logged in as an Operator assigned to Workstation{' '}
              <strong className="text-teal-400 font-mono">{user?.assigned_computer_code || computerCode}</strong>.
              Report viewing and export downloads are restricted to this line.
            </span>
          </>
        ) : (
          <>
            <Info className="w-4 h-4 text-teal-400 shrink-0" />
            <span>
              <strong>Multi-Sheet Excel Feature:</strong>{' '}
              {selectedComputer === 'ALL'
                ? 'You selected "All Workstations". Excel export will automatically generate separate sheets for each workstation (filename: log_quality_{timestamp}.xlsx).'
                : `Excel export will focus specifically on workstation ${selectedComputer}.`}
            </span>
          </>
        )}
      </div>

      {/* Filter Control Card */}
      <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-4 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-teal-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Inspection Log Filters
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {!forcedPlant && (
              <div className="inline-flex rounded-xl border border-slate-700 overflow-hidden text-xs font-bold">
                {(['ALL', 'KIIC', 'GIIC'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPlantFilter(p)}
                    className={`px-3 py-1 transition ${
                      plantFilter === p
                        ? p === 'GIIC'
                          ? 'bg-purple-600 text-white'
                          : 'bg-teal-600 text-white'
                        : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    {p === 'ALL' ? 'Semua' : p}
                  </button>
                ))}
              </div>
            )}
            <button
              onClick={handleResetFilter}
              className="text-xs text-slate-400 hover:text-white flex items-center gap-1 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
          </div>
        </div>

        {/* Filter Inputs Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Quick Preset: Today Only */}
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">Quick Preset</label>
            <button
              onClick={handleToggleToday}
              className={`w-full py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 border ${
                todayOnly
                  ? 'bg-teal-600 text-white border-teal-500 shadow-md'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-600'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>{todayOnly ? '✓ Filter: Today Only' : '⚡ Today Only'}</span>
            </button>
          </div>

          {/* Date Range: From */}
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">From Date</label>
            <input
              type="date"
              disabled={todayOnly}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white disabled:opacity-40 focus:outline-none focus:border-teal-500"
            />
          </div>

          {/* Date Range: To */}
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">To Date</label>
            <input
              type="date"
              disabled={todayOnly}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white disabled:opacity-40 focus:outline-none focus:border-teal-500"
            />
          </div>

          {/* Computer / Workstation Filter */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-400">Workstation</label>
              {!canViewAllLogs && (
                <span className="flex items-center gap-1 text-[10px] text-teal-400 font-mono">
                  <Lock className="w-3 h-3" /> Locked Line
                </span>
              )}
            </div>
            <div className="relative">
              {!canViewAllLogs ? (
                <div className="w-full px-3 py-2 bg-slate-900/90 border border-teal-500/40 rounded-xl text-xs text-teal-300 font-mono font-bold flex items-center gap-2 cursor-not-allowed">
                  <Lock className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                  <span className="truncate">{user?.assigned_computer_code || computerCode || 'PC-LINE-01'}</span>
                </div>
              ) : (
                <select
                  value={selectedComputer}
                  onChange={(e) => setSelectedComputer(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-teal-500"
                >
                  <option value="ALL">All Workstations (Multi-Sheet)</option>
                  {computers.map((comp) => (
                    <option key={comp.computer_code} value={comp.computer_code}>
                      {comp.computer_code} - {comp.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </div>

        {/* Secondary Row: Status & Search */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          {/* Status Filter */}
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">Inspection Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-teal-500"
            >
              <option value="ALL">All Statuses (MATCH & NOT FOUND)</option>
              <option value="MATCH">MATCH Only</option>
              <option value="NOT_FOUND">NOT FOUND Only</option>
            </select>
          </div>

          {/* Search Query */}
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-400 mb-1">Search Barcode / Part</label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder="Enter barcode or part name..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && fetchLogs(1)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-teal-500"
                />
              </div>
              <button
                onClick={() => fetchLogs(1)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-semibold border border-slate-700 transition"
              >
                Search
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Log Data Table */}
      <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="text-xs text-slate-400">
            Found <strong className="text-white">{totalRecords}</strong> inspection log records
          </div>

          {/* Pagination controls */}
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">
              Page {currentPage} of {totalPages || 1}
            </span>
            <button
              onClick={() => fetchLogs(currentPage - 1)}
              disabled={currentPage <= 1 || isLoading}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => fetchLogs(currentPage + 1)}
              disabled={currentPage >= totalPages || isLoading}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white transition"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Card View */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800 -mx-2 px-2">
          {isLoading ? (
            <div className="py-10 text-center text-xs text-slate-400">
              <Loader2 className="w-5 h-5 text-teal-400 animate-spin mx-auto mb-2" />
              Memuat log scan...
            </div>
          ) : logs.length > 0 ? (
            logs.map((log) => (
              <div key={log.id} className="py-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-slate-900 dark:text-white truncate">
                    {log.barcode}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 border ${
                      log.status === 'MATCH'
                        ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                        : 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                    }`}
                  >
                    {log.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  {log.part_name || 'Part tidak terdaftar'}
                </p>
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="font-mono truncate">
                    {log.computer_code} · {log.plant || 'KIIC'}
                  </span>
                  <span className="shrink-0">{new Date(log.created_at).toLocaleString('id-ID')}</span>
                </div>
              </div>
            ))
          ) : (
            <div className="py-10 text-center text-xs text-slate-500">
              Tidak ada data log scan pada filter ini.
            </div>
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 uppercase font-semibold">
                <th className="pb-3 pl-2">#</th>
                <th className="pb-3">Scan Timestamp</th>
                <th className="pb-3">Plant</th>
                <th className="pb-3">Workstation</th>
                <th className="pb-3">Scanned Barcode</th>
                <th className="pb-3">Part / Component</th>
                <th className="pb-3">Status</th>
                <th className="pb-3 text-right pr-2">Videos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-medium">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 text-teal-400 animate-spin mx-auto mb-2" />
                    Loading inspection logs...
                  </td>
                </tr>
              ) : logs.length > 0 ? (
                logs.map((log, index) => (
                  <tr key={log.id} className="hover:bg-slate-800/30 transition">
                    <td className="py-3 pl-2 font-mono text-slate-500">
                      {(currentPage - 1) * 20 + index + 1}
                    </td>
                    <td className="py-3 font-mono text-slate-300">
                      {new Date(log.created_at).toLocaleString('en-US')}
                    </td>
                    <td className="py-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          (log.plant || 'KIIC') === 'GIIC'
                            ? 'bg-purple-950/70 text-purple-300 border-purple-700'
                            : 'bg-teal-950/70 text-teal-300 border-teal-700'
                        }`}
                      >
                        {log.plant || 'KIIC'}
                      </span>
                    </td>
                    <td className="py-3">
                      <div>
                        <span className="font-mono text-[11px] font-bold text-teal-400">
                          {log.computer_code}
                        </span>
                        <p className="text-[11px] text-slate-400 truncate max-w-xs">{log.computer_name}</p>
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
                        <span className="text-teal-400 font-bold">{log.videos_count} {log.videos_count === 1 ? 'Video' : 'Videos'}</span>
                      ) : (
                        '-'
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    No scan log records match the filter criteria.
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
