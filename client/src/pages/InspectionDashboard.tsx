import React, { useCallback, useEffect, useState } from 'react';
import {
    Activity,
    AlertCircle,
    AlertTriangle,
    Calendar,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Download,
    Factory,
    Layers,
    Loader2,
    Package,
    RefreshCw,
    RotateCcw,
    SlidersHorizontal,
    TrendingUp,
    Users,
    Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DropdownMenu } from '../components/DropdownMenu';
import { apiRequest, downloadAuthenticatedFile } from '../utils/api';

interface DashboardSummaryResponse {
    filters: {
        from: string | null;
        to: string | null;
        all_dates: boolean;
        granularity: 'day' | 'week' | 'month';
        check_category: 'all' | 'initial' | 'recheck';
        source_type: 'all' | 'form' | 'excel_import';
    };
    kpis: {
        total_checked: number;
        total_ok: number;
        total_ng: number;
        ng_rate: number | null;
        total_instant_repair: number;
        final_ng: number;
        batch_count: number;
        distinct_parts: number;
        line_count: number;
        anomaly_lines: number;
    };
    trend: {
        period: string;
        total_checked: number;
        total_ok: number;
        total_ng: number;
        total_instant_repair: number;
        ng_rate: number | null;
        batch_count: number;
    }[];
    pareto: {
        ng_type_id: number;
        ng_type_name: string;
        ng_group: string;
        ng_qty: number;
        repair_ok_qty: number;
        share_pct: number;
        cumulative_pct: number;
    }[];
    by_area: {
        working_area_id: number;
        working_area_name: string;
        area_type: string;
        total_checked: number;
        total_ok: number;
        total_ng: number;
        final_ng: number;
        ng_rate: number | null;
        batch_count: number;
    }[];
    by_shift: {
        shift_id: number;
        shift_name: string;
        total_checked: number;
        total_ok: number;
        total_ng: number;
        final_ng: number;
        ng_rate: number | null;
        batch_count: number;
    }[];
    by_inspector: {
        inspector_name: string;
        total_checked: number;
        total_ok: number;
        total_ng: number;
        final_ng: number;
        ng_rate: number | null;
        batch_count: number;
    }[];
    by_customer: {
        customer: string;
        total_checked: number;
        total_ok: number;
        total_ng: number;
        ng_rate: number | null;
    }[];
    by_supplier: {
        supplier: string;
        total_checked: number;
        total_ok: number;
        total_ng: number;
        ng_rate: number | null;
    }[];
    top_ng_parts: {
        part_number: string;
        part_name: string;
        model: string;
        customer: string;
        total_checked: number;
        total_ok: number;
        total_ng: number;
        final_ng: number;
        ng_rate: number | null;
    }[];
    filter_options: {
        working_areas: { id: number; name: string }[];
        shifts: { id: number; name: string }[];
        inspection_types: { id: number; name: string; category: string }[];
        ng_types: { id: number; name: string; ng_group: string }[];
    };
}

interface DrilldownRecord {
    batch_id: number;
    line_id: number;
    receipt_code: string;
    working_date: string;
    working_area_name: string;
    shift_name: string;
    inspection_type_name: string;
    inspector_display: string;
    method_name: string;
    part_number: string;
    part_name: string;
    customer: string;
    manufactured_by: string;
    total_ok: number;
    total_ng: number;
    total_checked: number;
    total_instant_repair: number;
    final_ng: number;
    ng_rate: number | null;
    source_type: string;
    historical_anomaly_flag: boolean;
}

function getJakartaDate(offsetDays = 0): string {
    const base = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
    if (!offsetDays) return base;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(base);
    if (!m) return base;
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + offsetDays))
        .toISOString()
        .slice(0, 10);
}

export const InspectionDashboard: React.FC = () => {
    const { can } = useAuth();
    const canExport = can('inspection_dashboard.export');

    const [fromDate, setFromDate] = useState<string>(() => `${getJakartaDate().slice(0, 7)}-01`);
    const [toDate, setToDate] = useState<string>(() => getJakartaDate());
    const [allDates, setAllDates] = useState<boolean>(false);
    const [granularity, setGranularity] = useState<'day' | 'week' | 'month'>('day');
    const [areaId, setAreaId] = useState('');
    const [shiftId, setShiftId] = useState('');
    const [typeId, setTypeId] = useState('');
    const [checkCategory, setCheckCategory] = useState<'all' | 'initial' | 'recheck'>('all');
    const [sourceType, setSourceType] = useState<'all' | 'form' | 'excel_import'>('all');
    const [plantFilter, setPlantFilter] = useState<'' | 'KIIC' | 'GIIC' | 'CUSTOMER'>('');
    const [ngTypeId, setNgTypeId] = useState('');
    const [customerQ, setCustomerQ] = useState('');
    const [partQ, setPartQ] = useState('');
    const [inspectorQ, setInspectorQ] = useState('');
    const [showMoreFilters, setShowMoreFilters] = useState(false);

    const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
    const [records, setRecords] = useState<DrilldownRecord[]>([]);
    const [recPage, setRecPage] = useState(1);
    const [recTotalPages, setRecTotalPages] = useState(1);
    const [recTotal, setRecTotal] = useState(0);

    const [loadingSummary, setLoadingSummary] = useState(true);
    const [loadingRecords, setLoadingRecords] = useState(true);
    const [exporting, setExporting] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const buildQueryParams = useCallback(() => {
        const params = new URLSearchParams();
        if (allDates) {
            params.set('all_dates', 'true');
        } else {
            if (fromDate) params.set('from', fromDate);
            if (toDate) params.set('to', toDate);
        }
        params.set('granularity', granularity);
        if (areaId) params.set('working_area_id', areaId);
        if (shiftId) params.set('shift_id', shiftId);
        if (typeId) params.set('inspection_type_id', typeId);
        if (checkCategory !== 'all') params.set('check_category', checkCategory);
        if (sourceType !== 'all') params.set('source_type', sourceType);
        if (plantFilter) params.set('plant', plantFilter);
        if (ngTypeId) params.set('ng_type_id', ngTypeId);
        if (customerQ.trim()) params.set('customer', customerQ.trim());
        if (partQ.trim()) params.set('part_q', partQ.trim());
        if (inspectorQ.trim()) params.set('inspector_q', inspectorQ.trim());
        return params;
    }, [
        allDates,
        fromDate,
        toDate,
        granularity,
        areaId,
        shiftId,
        typeId,
        checkCategory,
        sourceType,
        plantFilter,
        ngTypeId,
        customerQ,
        partQ,
        inspectorQ,
    ]);

    const loadSummary = useCallback(async () => {
        setLoadingSummary(true);
        setErrorMsg(null);
        try {
            const params = buildQueryParams();
            const res = await apiRequest<DashboardSummaryResponse & { success: boolean }>(
                `/inspection-dashboard/summary?${params.toString()}`
            );
            setSummary(res);
        } catch (err) {
            setErrorMsg(
                err instanceof Error ? err.message : 'Gagal memuat ringkasan Dashboard Inspeksi.'
            );
        } finally {
            setLoadingSummary(false);
        }
    }, [buildQueryParams]);

    const loadRecords = useCallback(async () => {
        setLoadingRecords(true);
        try {
            const params = buildQueryParams();
            params.set('page', String(recPage));
            params.set('limit', '20');
            const res = await apiRequest<{
                items: DrilldownRecord[];
                pagination: { total: number; total_pages: number };
            }>(`/inspection-dashboard/records?${params.toString()}`);
            setRecords(res.items || []);
            setRecTotal(res.pagination?.total || 0);
            setRecTotalPages(res.pagination?.total_pages || 1);
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat tabel data inspeksi.');
        } finally {
            setLoadingRecords(false);
        }
    }, [buildQueryParams, recPage]);

    useEffect(() => {
        void loadSummary();
    }, [loadSummary]);

    useEffect(() => {
        void loadRecords();
    }, [loadRecords]);

    const handleResetFilters = () => {
        const today = getJakartaDate();
        setFromDate(`${today.slice(0, 7)}-01`);
        setToDate(today);
        setAllDates(false);
        setGranularity('day');
        setAreaId('');
        setShiftId('');
        setTypeId('');
        setCheckCategory('all');
        setSourceType('all');
        setPlantFilter('');
        setNgTypeId('');
        setCustomerQ('');
        setPartQ('');
        setInspectorQ('');
        setRecPage(1);
    };

    const handleExportExcel = async () => {
        if (!canExport || exporting) return;
        setExporting(true);
        try {
            const params = buildQueryParams();
            await downloadAuthenticatedFile(
                `/inspection-dashboard/export?${params.toString()}`,
                `dashboard_inspeksi_${getJakartaDate()}.xlsx`
            );
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekspor Excel.');
        } finally {
            setExporting(false);
        }
    };

    const kpis = summary?.kpis;
    const trendData = summary?.trend || [];
    const paretoData = summary?.pareto || [];
    const areaData = summary?.by_area || [];

    // SVG Trend Dimensions
    const svgW = 640;
    const svgH = 210;
    const padX = 36;
    const padY = 24;
    const maxTrendRate = Math.max(
        1,
        ...trendData.map((t) => (t.ng_rate !== null ? t.ng_rate : 0))
    );
    const trendPoints = trendData.map((t, i) => {
        const x =
            trendData.length === 1
                ? svgW / 2
                : padX + (i / Math.max(1, trendData.length - 1)) * (svgW - padX * 2);
        const rate = t.ng_rate ?? 0;
        const y = svgH - padY - (rate / maxTrendRate) * (svgH - padY * 2);
        return { x, y, ...t };
    });
    const polylinePts = trendPoints.map((p) => `${p.x},${p.y}`).join(' ');
    const areaPts =
        trendPoints.length > 0
            ? `${trendPoints[0].x},${svgH - padY} ${polylinePts} ${
                  trendPoints[trendPoints.length - 1].x
              },${svgH - padY}`
            : '';

    const maxParetoQty = Math.max(1, ...paretoData.map((p) => p.ng_qty));
    const maxAreaNg = Math.max(1, ...areaData.map((a) => a.total_ng));
    const secondaryFilterCount = [
        areaId,
        shiftId,
        typeId,
        checkCategory !== 'all' ? checkCategory : '',
        sourceType !== 'all' ? sourceType : '',
        ngTypeId,
        customerQ.trim(),
        partQ.trim() || inspectorQ.trim(),
    ].filter(Boolean).length;

    const periodLabel = allDates
        ? 'Semua Data'
        : fromDate.endsWith('-01-01')
          ? 'Tahun Ini'
          : 'Periode';

    return (
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 space-y-5">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                        Dashboard Inspeksi
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                        Ringkasan KPI kualitas, tren NG Rate, Pareto defect, kinerja area, shift, dan inspector.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <DropdownMenu
                        label={periodLabel}
                        icon={<Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />}
                        items={[
                            {
                                id: 'month',
                                label: 'Bulan Ini',
                                onClick: () => {
                                    const t = getJakartaDate();
                                    setAllDates(false);
                                    setFromDate(`${t.slice(0, 7)}-01`);
                                    setToDate(t);
                                    setRecPage(1);
                                },
                            },
                            {
                                id: 'year',
                                label: 'Tahun Ini',
                                onClick: () => {
                                    const t = getJakartaDate();
                                    setAllDates(false);
                                    setFromDate(`${t.slice(0, 4)}-01-01`);
                                    setToDate(t);
                                    setRecPage(1);
                                },
                            },
                            {
                                id: 'all',
                                label: 'Semua Data',
                                onClick: () => {
                                    setAllDates(true);
                                    setRecPage(1);
                                },
                            },
                        ]}
                    />
                    <button
                        type="button"
                        onClick={() => {
                            void loadSummary();
                            void loadRecords();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                    >
                        <RefreshCw
                            className={`w-3.5 h-3.5 ${loadingSummary ? 'animate-spin text-teal-500' : ''}`}
                        />
                        <span className="hidden sm:inline">Segarkan</span>
                    </button>
                    {canExport && (
                        <button
                            type="button"
                            disabled={exporting}
                            onClick={() => void handleExportExcel()}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white transition"
                        >
                            {exporting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                <Download className="w-3.5 h-3.5" />
                            )}
                            <span>Unduh Excel</span>
                        </button>
                    )}
                </div>
            </div>

            {errorMsg && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-800 dark:text-rose-200 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                </div>
            )}

            {/* Compact Filter Bar + Collapsible Advanced Analitik Filters */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs items-end">
                    <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-500">Plant</label>
                        <select
                            value={plantFilter}
                            onChange={(e) => {
                                setPlantFilter(e.target.value as '' | 'KIIC' | 'GIIC' | 'CUSTOMER');
                                setRecPage(1);
                            }}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        >
                            <option value="">Semua Plant</option>
                            <option value="KIIC">KIIC (Karawang)</option>
                            <option value="GIIC">GIIC (Cikarang)</option>
                            <option value="CUSTOMER">Customer (Luar Plant)</option>
                        </select>
                    </div>
                    <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-500">Dari Tanggal</label>
                        <input
                            type="date"
                            value={fromDate}
                            onChange={(e) => {
                                setAllDates(false);
                                setFromDate(e.target.value);
                                setRecPage(1);
                            }}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-500">Sampai Tanggal</label>
                        <input
                            type="date"
                            value={toDate}
                            onChange={(e) => {
                                setAllDates(false);
                                setToDate(e.target.value);
                                setRecPage(1);
                            }}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        />
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setShowMoreFilters((v) => !v)}
                            aria-expanded={showMoreFilters}
                            className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                                showMoreFilters || secondaryFilterCount > 0
                                    ? 'border-teal-500/60 bg-teal-50 dark:bg-teal-500/10 text-teal-700 dark:text-teal-300'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                        >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            <span>Filter Lanjutan</span>
                            {secondaryFilterCount > 0 && (
                                <span className="rounded-full bg-teal-600 text-white px-1.5 text-[10px] font-bold">
                                    {secondaryFilterCount}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={handleResetFilters}
                            title="Reset semua filter"
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white transition"
                        >
                            <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>

                {showMoreFilters && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div className="space-y-1">
                        <label className="text-[11px] text-slate-500">Area Kerja</label>
                        <select
                            value={areaId}
                            onChange={(e) => {
                                setAreaId(e.target.value);
                                setRecPage(1);
                            }}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        >
                            <option value="">Semua Area Izin</option>
                            {(summary?.filter_options.working_areas || []).map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="space-y-1">
                        <label className="text-[11px] text-slate-500">Shift</label>
                        <select
                            value={shiftId}
                            onChange={(e) => {
                                setShiftId(e.target.value);
                                setRecPage(1);
                            }}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        >
                            <option value="">Semua Shift</option>
                            {(summary?.filter_options.shifts || []).map((s) => (
                                <option key={s.id} value={s.id}>
                                    {s.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="space-y-1">
                        <label className="text-[11px] text-slate-500">Kategori Pemeriksaan</label>
                        <select
                            value={checkCategory}
                            onChange={(e) => {
                                setCheckCategory(e.target.value as 'all' | 'initial' | 'recheck');
                                setRecPage(1);
                            }}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        >
                            <option value="all">Semua (Initial + Re-Check)</option>
                            <option value="initial">Initial Check Saja</option>
                            <option value="recheck">Re-Check Saja</option>
                        </select>
                    </div>

                    <div className="space-y-1">
                        <label className="text-[11px] text-slate-500">Jenis Inspeksi</label>
                        <select
                            value={typeId}
                            onChange={(e) => {
                                setTypeId(e.target.value);
                                setRecPage(1);
                            }}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        >
                            <option value="">Semua Jenis</option>
                            {(summary?.filter_options.inspection_types || []).map((t) => (
                                <option key={t.id} value={t.id}>
                                    {t.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="space-y-1">
                        <label className="text-[11px] text-slate-500">Jenis NG</label>
                        <select
                            value={ngTypeId}
                            onChange={(e) => {
                                setNgTypeId(e.target.value);
                                setRecPage(1);
                            }}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        >
                            <option value="">Semua Jenis NG</option>
                            {(summary?.filter_options.ng_types || []).map((n) => (
                                <option key={n.id} value={n.id}>
                                    {n.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="space-y-1">
                        <label className="text-[11px] text-slate-500">Sumber Data</label>
                        <select
                            value={sourceType}
                            onChange={(e) => {
                                setSourceType(e.target.value as 'all' | 'form' | 'excel_import');
                                setRecPage(1);
                            }}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        >
                            <option value="all">Semua (Live + Excel Import)</option>
                            <option value="form">Input Form Live</option>
                            <option value="excel_import">Import Excel Historis</option>
                        </select>
                    </div>
                    <div className="space-y-1">
                        <label className="text-[11px] text-slate-500">Customer / Supplier</label>
                        <input
                            type="text"
                            value={customerQ}
                            onChange={(e) => {
                                setCustomerQ(e.target.value);
                                setRecPage(1);
                            }}
                            placeholder="ADM / HPM / MMKI..."
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-[11px] text-slate-500">Cari Part / Inspector</label>
                        <input
                            type="text"
                            value={partQ || inspectorQ}
                            onChange={(e) => {
                                setPartQ(e.target.value);
                                setInspectorQ('');
                                setRecPage(1);
                            }}
                            placeholder="Part number / model..."
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        />
                    </div>
                </div>
                )}
            </div>

            {kpis && kpis.anomaly_lines > 0 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                        Terdapat <strong>{kpis.anomaly_lines}</strong> baris historis hasil import Excel dengan penanda anomali (mis. repair &gt; NG atau tanggal/part lama) dalam cakupan filter saat ini.
                    </span>
                </div>
            )}

            {/* 8 KPI Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-4 space-y-1.5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold uppercase">Total Diperiksa</span>
                        <Activity className="w-4 h-4 text-teal-500" />
                    </div>
                    <p className="text-2xl font-black font-mono text-slate-900 dark:text-white">
                        {(kpis?.total_checked ?? 0).toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-slate-500">Total OK + Total NG</p>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-4 space-y-1.5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold uppercase">Total OK</span>
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    </div>
                    <p className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400">
                        {(kpis?.total_ok ?? 0).toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-slate-500">Lolos pemeriksaan awal</p>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-4 space-y-1.5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold uppercase">Total NG</span>
                        <AlertTriangle className="w-4 h-4 text-rose-500" />
                    </div>
                    <p className="text-2xl font-black font-mono text-rose-600 dark:text-rose-400">
                        {(kpis?.total_ng ?? 0).toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-slate-500">Temuan cacat sebelum repair</p>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-4 space-y-1.5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold uppercase">NG Rate</span>
                        <TrendingUp className="w-4 h-4 text-amber-500" />
                    </div>
                    <p className="text-2xl font-black font-mono text-amber-600 dark:text-amber-400">
                        {kpis?.ng_rate !== null && kpis?.ng_rate !== undefined ? `${kpis.ng_rate}%` : '–'}
                    </p>
                    <p className="text-[11px] text-slate-500">Total NG ÷ Total Diperiksa</p>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-4 space-y-1.5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold uppercase">OK Setelah Repair</span>
                        <Wrench className="w-4 h-4 text-cyan-500" />
                    </div>
                    <p className="text-2xl font-black font-mono text-cyan-600 dark:text-cyan-400">
                        {(kpis?.total_instant_repair ?? 0).toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-slate-500">Instant repair berhasil OK</p>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-4 space-y-1.5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold uppercase">NG Akhir</span>
                        <AlertCircle className="w-4 h-4 text-rose-500" />
                    </div>
                    <p className="text-2xl font-black font-mono text-slate-900 dark:text-white">
                        {(kpis?.final_ng ?? 0).toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-slate-500">Total NG − OK Repair</p>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-4 space-y-1.5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold uppercase">Jumlah Batch</span>
                        <Layers className="w-4 h-4 text-indigo-500" />
                    </div>
                    <p className="text-2xl font-black font-mono text-slate-900 dark:text-white">
                        {(kpis?.batch_count ?? 0).toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-slate-500">{kpis?.line_count ?? 0} baris part</p>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-4 space-y-1.5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold uppercase">Part Berbeda</span>
                        <Package className="w-4 h-4 text-purple-500" />
                    </div>
                    <p className="text-2xl font-black font-mono text-slate-900 dark:text-white">
                        {(kpis?.distinct_parts ?? 0).toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-slate-500">Part unik diperiksa</p>
                </div>
            </div>

            {/* Charts Row 1: Trend + Pareto */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Trend SVG Chart */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 space-y-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                        <div>
                            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                                Tren NG Rate (%)
                            </h2>
                            <p className="text-xs text-slate-500">
                                Perkembangan rasio cacat terhadap total diperiksa
                            </p>
                        </div>
                        <div className="flex gap-1">
                            {(['day', 'week', 'month'] as const).map((g) => (
                                <button
                                    key={g}
                                    type="button"
                                    onClick={() => setGranularity(g)}
                                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                                        granularity === g
                                            ? 'bg-teal-600 text-white'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                    }`}
                                >
                                    {g === 'day' ? 'Hari' : g === 'week' ? 'Minggu' : 'Bulan'}
                                </button>
                            ))}
                        </div>
                    </div>

                    {trendPoints.length === 0 ? (
                        <div className="h-52 flex items-center justify-center text-xs text-slate-500">
                            Belum ada data pada rentang periode ini.
                        </div>
                    ) : (
                        <div className="space-y-2">
                            <svg
                                viewBox={`0 0 ${svgW} ${svgH}`}
                                className="w-full h-52 overflow-visible"
                                role="img"
                                aria-label="Grafik Tren NG Rate"
                            >
                                <defs>
                                    <linearGradient id="ngTrendGrad" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.35" />
                                        <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.02" />
                                    </linearGradient>
                                </defs>
                                {/* Baseline grid */}
                                {[0, 0.5, 1].map((ratio) => {
                                    const y = svgH - padY - ratio * (svgH - padY * 2);
                                    const val = (maxTrendRate * ratio).toFixed(1);
                                    return (
                                        <g key={ratio}>
                                            <line
                                                x1={padX}
                                                y1={y}
                                                x2={svgW - padX}
                                                y2={y}
                                                stroke="currentColor"
                                                className="text-slate-200 dark:text-slate-800"
                                                strokeDasharray="4 4"
                                            />
                                            <text
                                                x={padX - 6}
                                                y={y + 4}
                                                textAnchor="end"
                                                className="fill-slate-400 text-[10px] font-mono"
                                            >
                                                {val}%
                                            </text>
                                        </g>
                                    );
                                })}
                                {areaPts && <polygon points={areaPts} fill="url(#ngTrendGrad)" />}
                                {trendPoints.length > 1 && (
                                    <polyline
                                        fill="none"
                                        stroke="#14b8a6"
                                        strokeWidth="2.5"
                                        points={polylinePts}
                                    />
                                )}
                                {trendPoints.map((pt) => (
                                    <g key={pt.period}>
                                        <circle
                                            cx={pt.x}
                                            cy={pt.y}
                                            r="4"
                                            fill="#14b8a6"
                                            stroke="#0f172a"
                                            strokeWidth="1.5"
                                        >
                                            <title>
                                                {pt.period}: NG Rate {pt.ng_rate ?? 0}% (NG {pt.total_ng} /{' '}
                                                {pt.total_checked})
                                            </title>
                                        </circle>
                                    </g>
                                ))}
                            </svg>
                            <div className="flex justify-between text-[11px] font-mono text-slate-500 px-6">
                                <span>{trendPoints[0]?.period}</span>
                                <span>{trendPoints[trendPoints.length - 1]?.period}</span>
                            </div>
                        </div>
                    )}
                </div>

                {/* Pareto Jenis NG */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 space-y-4 shadow-sm">
                    <div>
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                            Pareto Jenis NG (Top 10)
                        </h2>
                        <p className="text-xs text-slate-500">
                            Jenis defect dominan beserta persentase porsi &amp; kumulatif
                        </p>
                    </div>

                    {paretoData.length === 0 ? (
                        <div className="h-52 flex items-center justify-center text-xs text-slate-500">
                            Belum ada rincian NG pada filter saat ini.
                        </div>
                    ) : (
                        <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                            {paretoData.slice(0, 10).map((p, idx) => (
                                <div key={`${p.ng_type_id}-${idx}`} className="space-y-1 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                            {idx + 1}. {p.ng_type_name}{' '}
                                            <span className="text-[11px] text-slate-400">({p.ng_group})</span>
                                        </span>
                                        <span className="font-mono shrink-0 text-slate-700 dark:text-slate-300">
                                            <strong>{p.ng_qty.toLocaleString('id-ID')}</strong> ({p.share_pct}% ·
                                            kum {p.cumulative_pct}%)
                                        </span>
                                    </div>
                                    <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                        <div
                                            className="h-full rounded-full bg-rose-500"
                                            style={{ width: `${Math.max(3, (p.ng_qty / maxParetoQty) * 100)}%` }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* Charts Row 2: Area + Shift + Inspector */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Area */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 space-y-3 shadow-sm">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Factory className="w-4 h-4 text-teal-500" /> NG per Area Kerja
                    </h2>
                    {areaData.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">Belum ada data area.</p>
                    ) : (
                        <div className="space-y-2.5">
                            {areaData.map((a) => (
                                <div key={a.working_area_id} className="space-y-1 text-xs">
                                    <div className="flex justify-between gap-2">
                                        <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                                            {a.working_area_name}
                                        </span>
                                        <span className="font-mono shrink-0 text-slate-600 dark:text-slate-300">
                                            NG {a.total_ng} ({a.ng_rate ?? 0}%)
                                        </span>
                                    </div>
                                    <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                        <div
                                            className="h-full rounded-full bg-teal-500"
                                            style={{ width: `${Math.max(4, (a.total_ng / maxAreaNg) * 100)}%` }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Shift */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 space-y-3 shadow-sm">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        Perbandingan Shift
                    </h2>
                    {(summary?.by_shift || []).length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">Belum ada data shift.</p>
                    ) : (
                        <div className="space-y-3">
                            {summary?.by_shift.map((s) => (
                                <div
                                    key={s.shift_id}
                                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1"
                                >
                                    <div className="flex justify-between font-semibold">
                                        <span>{s.shift_name}</span>
                                        <span className="font-mono text-amber-600 dark:text-amber-400">
                                            NG Rate {s.ng_rate ?? '–'}%
                                        </span>
                                    </div>
                                    <div className="font-mono text-slate-500 flex justify-between">
                                        <span>Cek: {s.total_checked.toLocaleString('id-ID')}</span>
                                        <span>
                                            OK {s.total_ok} / NG {s.total_ng}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Inspector Ranking */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 space-y-3 shadow-sm">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-indigo-500" /> Ranking Inspector
                    </h2>
                    {(summary?.by_inspector || []).length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">Belum ada data inspector.</p>
                    ) : (
                        <div className="space-y-2 max-h-64 overflow-y-auto pr-1 text-xs">
                            {summary?.by_inspector.map((ins, i) => (
                                <div
                                    key={ins.inspector_name}
                                    className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5"
                                >
                                    <span className="truncate font-medium">
                                        {i + 1}. {ins.inspector_name}
                                    </span>
                                    <span className="font-mono text-slate-500 shrink-0">
                                        {ins.total_checked.toLocaleString('id-ID')} ({ins.ng_rate ?? 0}%)
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* Row 3: Customer/Supplier + Top NG Parts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 space-y-3 shadow-sm">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        NG per Customer &amp; Supplier / Produksi
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                        <div className="space-y-1.5">
                            <div className="font-semibold text-slate-500 uppercase text-[11px]">Customer</div>
                            {(summary?.by_customer || []).map((c) => (
                                <div key={c.customer} className="flex justify-between">
                                    <span className="truncate">{c.customer}</span>
                                    <span className="font-mono">
                                        NG {c.total_ng} ({c.ng_rate ?? 0}%)
                                    </span>
                                </div>
                            ))}
                        </div>
                        <div className="space-y-1.5">
                            <div className="font-semibold text-slate-500 uppercase text-[11px]">
                                Manufactured By / Supplier
                            </div>
                            {(summary?.by_supplier || []).map((s) => (
                                <div key={s.supplier} className="flex justify-between">
                                    <span className="truncate">{s.supplier}</span>
                                    <span className="font-mono">
                                        NG {s.total_ng} ({s.ng_rate ?? 0}%)
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 space-y-3 shadow-sm">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        Part dengan NG Tertinggi
                    </h2>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                                    <th className="py-1.5">Part Number</th>
                                    <th className="py-1.5 text-right">Cek</th>
                                    <th className="py-1.5 text-right">NG</th>
                                    <th className="py-1.5 text-right">NG Rate</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {(summary?.top_ng_parts || []).map((p) => (
                                    <tr key={p.part_number}>
                                        <td className="py-1.5">
                                            <div className="font-mono font-semibold">{p.part_number}</div>
                                            <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                                                {p.part_name || '-'}
                                            </div>
                                        </td>
                                        <td className="py-1.5 text-right font-mono">{p.total_checked}</td>
                                        <td className="py-1.5 text-right font-mono text-rose-500 font-semibold">
                                            {p.total_ng}
                                        </td>
                                        <td className="py-1.5 text-right font-mono">{p.ng_rate ?? 0}%</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* Drilldown Table */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] overflow-hidden shadow-sm">
                <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        Tabel Data Lengkap ({recTotal.toLocaleString('id-ID')} baris)
                    </h2>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                        <thead>
                            <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                                <th className="px-4 py-2.5">Tanggal &amp; Receipt</th>
                                <th className="px-4 py-2.5">Area &amp; Shift</th>
                                <th className="px-4 py-2.5">Inspector</th>
                                <th className="px-4 py-2.5">Part</th>
                                <th className="px-4 py-2.5 text-right">Cek / OK / NG / Rep</th>
                                <th className="px-4 py-2.5 text-right">NG Akhir</th>
                                <th className="px-4 py-2.5">Sumber</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {loadingRecords ? (
                                <tr>
                                    <td colSpan={7} className="px-4 py-8 text-center">
                                        <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-teal-500" />
                                        Memuat data...
                                    </td>
                                </tr>
                            ) : records.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                                        Tidak ada baris data pada filter ini.
                                    </td>
                                </tr>
                            ) : (
                                records.map((r) => (
                                    <tr key={r.line_id}>
                                        <td className="px-4 py-2.5 whitespace-nowrap">
                                            <div className="font-mono font-semibold text-teal-600 dark:text-teal-300">
                                                {r.receipt_code}
                                            </div>
                                            <div className="text-[11px] text-slate-500">{r.working_date}</div>
                                        </td>
                                        <td className="px-4 py-2.5">
                                            <div>{r.working_area_name}</div>
                                            <div className="text-[11px] text-slate-500">{r.shift_name}</div>
                                        </td>
                                        <td className="px-4 py-2.5">{r.inspector_display}</td>
                                        <td className="px-4 py-2.5">
                                            <div className="font-mono font-semibold">{r.part_number}</div>
                                            <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                                                {r.customer || '-'} · {r.part_name || '-'}
                                            </div>
                                        </td>
                                        <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap">
                                            {r.total_checked} /{' '}
                                            <span className="text-emerald-600">{r.total_ok}</span> /{' '}
                                            <span className="text-rose-500">{r.total_ng}</span> /{' '}
                                            <span className="text-teal-600">{r.total_instant_repair}</span>
                                        </td>
                                        <td className="px-4 py-2.5 text-right font-mono font-semibold">
                                            {r.final_ng} ({r.ng_rate ?? 0}%)
                                        </td>
                                        <td className="px-4 py-2.5 whitespace-nowrap">
                                            <span
                                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                                    r.source_type === 'excel_import'
                                                        ? 'bg-indigo-100 text-indigo-700'
                                                        : 'bg-emerald-100 text-emerald-700'
                                                }`}
                                            >
                                                {r.source_type === 'excel_import' ? 'Import' : 'Live'}
                                            </span>
                                            {r.historical_anomaly_flag && (
                                                <span className="ml-1 rounded-full bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-semibold">
                                                    Anomali
                                                </span>
                                            )}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>

                <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-500">
                    <span>
                        Halaman {recPage} dari {recTotalPages}
                    </span>
                    <div className="flex gap-1.5">
                        <button
                            type="button"
                            disabled={recPage <= 1}
                            onClick={() => setRecPage((p) => Math.max(1, p - 1))}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 p-1.5 disabled:opacity-40"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            disabled={recPage >= recTotalPages}
                            onClick={() => setRecPage((p) => Math.min(recTotalPages, p + 1))}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 p-1.5 disabled:opacity-40"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
