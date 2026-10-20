import React, { useState, useEffect } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiRequest, getToken } from '../utils/api';
import { ScanLog, Computer } from '../types';
import { 
  FileSpreadsheet, 
  Calendar, 
  Monitor, 
  Filter, 
  RotateCcw, 
  Download, 
  Search, 
  ChevronLeft, 
  ChevronRight, 
  Clock, 
  CheckCircle2, 
  AlertTriangle,
  Loader2,
  Info,
  FileText
} from 'lucide-react';

export const LogsPage: React.FC = () => {
  const [logs, setLogs] = useState<ScanLog[]>([]);
  const [computers, setComputers] = useState<Computer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [todayOnly, setTodayOnly] = useState(false);
  const [selectedComputer, setSelectedComputer] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  // Load computers list for filter dropdown
  const fetchComputers = async () => {
    try {
      const res = await apiRequest<{ success: boolean; computers: Computer[] }>('/scan/computers');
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
  }, []);

  useEffect(() => {
    fetchLogs(1);
  }, [fromDate, toDate, todayOnly, selectedComputer, statusFilter]);

  const handleResetFilter = () => {
    setFromDate('');
    setToDate('');
    setTodayOnly(false);
    setSelectedComputer('ALL');
    setStatusFilter('ALL');
    setSearch('');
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

      const token = getToken();
      const response = await fetch(`/api/logs/export?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error('Gagal mengekspor file excel.');
      }

      // Read Content-Disposition header to get generated filename
      const disposition = response.headers.get('Content-Disposition');
      let filename = `log_quality_${new Date().getTime()}.xlsx`;
      if (disposition && disposition.indexOf('filename=') !== -1) {
        const matches = /filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/.exec(disposition);
        if (matches != null && matches[1]) {
          filename = matches[1].replace(/['"]/g, '');
        }
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(err.message || 'Gagal mengekspor log.');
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
      params.append('limit', '500');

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
      }>(`/logs?${params.toString()}`);

      if (!res.success || !res.data) {
        throw new Error('Gagal mengambil data untuk ekspor PDF.');
      }

      const rowsData = res.data;
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

      // Title header
      doc.setFillColor(15, 118, 110);
      doc.rect(14, 10, 269, 16, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.text('SYSTEM-QGATE - LOG QUALITY INSPECTION REPORT', 18, 20);

      // Subtitle
      doc.setTextColor(51, 65, 85);
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      const filterInfo = selectedComputer === 'ALL' ? 'Semua Stasiun' : `Stasiun: ${selectedComputer}`;
      doc.text(`Waktu Unduh: ${new Date().toLocaleString('id-ID')} | Filter: ${filterInfo} | Total: ${rowsData.length} Scan`, 14, 32);

      // AutoTable
      autoTable(doc, {
        startY: 36,
        head: [['No', 'Waktu Scan', 'Kode Stasiun', 'Nama Stasiun / Komputer', 'Barcode Discan', 'Part / Komponen', 'Status', 'Jml Video']],
        body: rowsData.map((row, idx) => [
          idx + 1,
          new Date(row.created_at).toLocaleString('id-ID'),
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
          if (data.section === 'body' && data.column.index === 6) {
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
      doc.save(`log_quality_${timestamp}.pdf`);
    } catch (err: any) {
      alert(err.message || 'Gagal mengekspor log ke PDF.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Log Pemindaian Quality Gate & Ekspor Laporan
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Data riwayat pemindaian barcode dari seluruh stasiun komputer. 
            Dapat diekspor ke format Excel (.xlsx) dengan multi-sheet dan dokumen PDF (.pdf).
          </p>
        </div>

        {/* Export Buttons */}
        <div className="flex items-center gap-3">
          {/* Excel Export Button */}
          <button
            onClick={handleExportExcel}
            disabled={isExporting || totalRecords === 0}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-emerald-950"
            title="Unduh log ke file Excel (.xlsx)"
          >
            {isExporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>Ekspor Excel (.xlsx)</span>
          </button>

          {/* PDF Export Button */}
          <button
            onClick={handleExportPdf}
            disabled={isExportingPdf || totalRecords === 0}
            className="px-4 py-2.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-rose-950"
            title="Unduh log ke file PDF (.pdf)"
          >
            {isExportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
            <span>Ekspor PDF (.pdf)</span>
          </button>
        </div>
      </div>

      {/* Notice on Multi-sheet Excel Generation */}
      <div className="p-3.5 rounded-xl bg-teal-950/40 border border-teal-800/60 flex items-center gap-3 text-xs text-teal-200">
        <Info className="w-4 h-4 text-teal-400 shrink-0" />
        <span>
          <strong>Fitur Multi-Sheet Excel:</strong>{' '}
          {selectedComputer === 'ALL'
            ? 'Anda memilih "Semua Komputer". Hasil ekspor Excel akan otomatis dibuatkan Sheet terpisah untuk masing-masing stasiun komputer (nama file: log_quality_{timestamp}.xlsx).'
            : `Hasil ekspor Excel akan difokuskan khusus untuk stasiun ${selectedComputer}.`}
        </span>
      </div>

      {/* Filter Control Card */}
      <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-teal-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Filter Log Inspeksi
            </h2>
          </div>

          <button
            onClick={handleResetFilter}
            className="text-xs text-slate-400 hover:text-white flex items-center gap-1 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Filter</span>
          </button>
        </div>

        {/* Filter Inputs Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Quick Preset: Hari Ini */}
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">Preset Cepat</label>
            <button
              onClick={handleToggleToday}
              className={`w-full py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 border ${
                todayOnly
                  ? 'bg-teal-600 text-white border-teal-500 shadow-md'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-600'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>{todayOnly ? '✓ Filter: Hari Ini Saja' : '⚡ Hari Ini Saja'}</span>
            </button>
          </div>

          {/* Date Range: From */}
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">Dari Tanggal</label>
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
            <label className="block text-xs font-semibold text-slate-400 mb-1">Sampai Tanggal</label>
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
            <label className="block text-xs font-semibold text-slate-400 mb-1">Stasiun Komputer</label>
            <div className="relative">
              <select
                value={selectedComputer}
                onChange={(e) => setSelectedComputer(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-teal-500"
              >
                <option value="ALL">Semua Komputer (Multi-Sheet)</option>
                {computers.map((comp) => (
                  <option key={comp.computer_code} value={comp.computer_code}>
                    {comp.computer_code} - {comp.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Secondary Row: Status & Search */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          {/* Status Filter */}
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">Status Hasil</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-teal-500"
            >
              <option value="ALL">Semua Status (MATCH & NOT FOUND)</option>
              <option value="MATCH">Hanya MATCH</option>
              <option value="NOT_FOUND">Hanya NOT FOUND</option>
            </select>
          </div>

          {/* Search Query */}
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-400 mb-1">Pencarian Barcode / Part</label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder="Ketik barcode atau nama komponen..."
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
                Cari
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Log Data Table */}
      <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="text-xs text-slate-400">
            Ditemukan <strong className="text-white">{totalRecords}</strong> rekaman log inspeksi
          </div>

          {/* Pagination controls */}
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">
              Halaman {currentPage} dari {totalPages || 1}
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

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 uppercase font-semibold">
                <th className="pb-3 pl-2">No</th>
                <th className="pb-3">Waktu Scan (Timestamp)</th>
                <th className="pb-3">Stasiun Komputer</th>
                <th className="pb-3">Barcode Discan</th>
                <th className="pb-3">Part / Komponen</th>
                <th className="pb-3">Status</th>
                <th className="pb-3 text-right pr-2">Video</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-medium">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 text-teal-400 animate-spin mx-auto mb-2" />
                    Memuat data log...
                  </td>
                </tr>
              ) : logs.length > 0 ? (
                logs.map((log, index) => (
                  <tr key={log.id} className="hover:bg-slate-800/30 transition">
                    <td className="py-3 pl-2 font-mono text-slate-500">
                      {(currentPage - 1) * 20 + index + 1}
                    </td>
                    <td className="py-3 font-mono text-slate-300">
                      {new Date(log.created_at).toLocaleString('id-ID')}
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
                        <span className="text-teal-400 font-bold">{log.videos_count} Video</span>
                      ) : (
                        '-'
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    Tidak ada data log yang sesuai dengan kriteria filter.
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
