import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Activity,
  AlertOctagon,
  BarChart3,
  Building2,
  Calendar,
  Camera,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers,
  Package,
  PieChart,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  apiRequest,
  buildClientHeaders,
  downloadAuthenticatedFile,
  resolveApiUrl,
  saveOrDownloadBlob,
} from '../utils/api';
import { RollingNumber } from '../components/RollingNumber';
import { Skeleton } from '../components/Skeleton';
import { hapticTap } from '../utils/haptics';

gsap.registerPlugin(useGSAP);

interface PlantSummary {
  plant: 'KIIC' | 'GIIC' | 'CUSTOMER';
  reoccurrence_parts: number;
  combinations: number;
  unique_ng_types: number;
  unique_spesifik_parts: number;
  reoccurrence_clusters: number;
  total_ng_qty: number;
  total_repair_ok: number;
}

interface DoughnutSlice {
  label: string;
  ng_type_id?: number;
  cluster_count: number;
  unique_parts: number;
  combinations?: number;
  total_ng_qty: number;
  plants?: string[];
  pct: number;
}

interface BarPartItem {
  plant: string;
  part_number: string;
  part_name: string;
  model: string;
  occurrences: number;
  max_same_day: number;
  total_ng_qty: number;
  ng_types: string;
  last_occurred_date: string;
}

interface BarSpesifikItem {
  plant: string;
  spesifik_part_ng: string;
  cluster_count: number;
  unique_parts: number;
  total_ng_qty: number;
  last_occurred_date: string;
}

interface ClusterRow {
  plant: string;
  working_date: string;
  part_number: string;
  part_name: string;
  model: string;
  ng_type_id: number;
  ng_type_name: string;
  spesifik_part_ng: string;
  reoccurrence_same_day: number;
  all_time_occurrences: number;
  last_occurred_date: string;
  last_occurred_at: string;
  total_ng_qty: number;
  total_repair_ok: number;
  batch_count: number;
}

interface PhotoRef {
  id: number;
  original_name?: string;
}

interface MasterReportRow {
  no: number;
  batch_id: number;
  receipt_code: string;
  working_date: string;
  working_shift: string;
  plant: string;
  location: string;
  working_area: string;
  part_number: string;
  part_name: string;
  model: string;
  checking_method: string;
  total_ok: number;
  total_ng: number;
  total_ok_instant_repair: number;
  ng_type_id: number;
  ng_type_name: string;
  problem: string;
  defect_ng_qty: number;
  defect_repair_ok: number;
  remark: string;
  reoccurrence_time_problem: number;
  all_time_occurrences: number;
  last_occurred_date: string;
  last_occurred_at: string;
  inspector_name: string;
  photos: PhotoRef[];
}

interface ReoccurrencePayload {
  filters: {
    plant: string;
    date_from: string;
    date_to: string;
    part: string;
    ng_type_id: number | null;
    spesifik_part_ng: string;
    min_count: number;
  };
  kpis: {
    total_reoccurrence_parts: number;
    total_reoccurrence_combinations: number;
    total_unique_ng_types: number;
    total_unique_spesifik_parts: number;
    total_clusters: number;
    total_incident_rows: number;
    total_ng_qty: number;
    total_repair_ok: number;
    by_plant: PlantSummary[];
  };
  doughnut_by_ng_type: DoughnutSlice[];
  doughnut_by_plant: DoughnutSlice[];
  bar_by_part: BarPartItem[];
  bar_by_spesifik: BarSpesifikItem[];
  clusters: ClusterRow[];
  items: MasterReportRow[];
  filter_options: {
    ng_types: Array<{ id: number; name: string }>;
    spesifik_parts: string[];
  };
}

// High-contrast, colorblind-safe palette (Teal, Indigo, Amber, Rose, Sky, Slate)
const SLICE_PALETTE = [
  '#0d9488',
  '#4f46e5',
  '#d97706',
  '#e11d48',
  '#0284c7',
  '#64748b',
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function buildDonutArcPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startDeg: number,
  endDeg: number
): string {
  const sweep = Math.min(359.8, Math.max(0.5, endDeg - startDeg));
  const actualEnd = startDeg + sweep;
  const p1 = polarToCartesian(cx, cy, outerR, startDeg);
  const p2 = polarToCartesian(cx, cy, outerR, actualEnd);
  const p3 = polarToCartesian(cx, cy, innerR, actualEnd);
  const p4 = polarToCartesian(cx, cy, innerR, startDeg);
  const largeArc = sweep > 180 ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

const AuthDefectThumb: React.FC<{
  photoId: number;
  alt: string;
  onOpen: (src: string, title: string) => void;
}> = ({ photoId, alt, onOpen }) => {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let objUrl = '';
    const load = async () => {
      try {
        const res = await fetch(resolveApiUrl(`/inspections/photos/${photoId}`), {
          headers: buildClientHeaders(),
        });
        if (!res.ok) return;
        const blob = await res.blob();
        objUrl = URL.createObjectURL(blob);
        if (alive) setSrc(objUrl);
      } catch {
        // ignore thumbnail error
      }
    };
    void load();
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [photoId]);

  if (!src) {
    return (
      <span className="inline-flex w-9 h-9 rounded-lg bg-slate-200/80 dark:bg-slate-800 items-center justify-center text-slate-400">
        <Camera className="w-3.5 h-3.5" />
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        hapticTap();
        onOpen(src, alt);
      }}
      className="w-9 h-9 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 hover:ring-2 hover:ring-teal-500 transition shrink-0 cursor-pointer"
      title={`Perbesar ${alt}`}
    >
      <img src={src} alt={alt} className="w-full h-full object-cover" loading="lazy" />
    </button>
  );
};

export const ReoccurrencePage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const prefersReduced = useReducedMotion();

  const [plant, setPlant] = useState<string>(searchParams.get('plant') || '');
  const [part, setPart] = useState<string>(searchParams.get('part') || '');
  const [ngTypeId, setNgTypeId] = useState<string>(searchParams.get('ng_type_id') || '');
  const [spesifikPartNg, setSpesifikPartNg] = useState<string>(
    searchParams.get('spesifik_part_ng') || ''
  );
  const [dateFrom, setDateFrom] = useState<string>(searchParams.get('date_from') || '');
  const [dateTo, setDateTo] = useState<string>(searchParams.get('date_to') || '');
  const [minCount, setMinCount] = useState<number>(
    Number(searchParams.get('min_count')) === 1 ? 1 : 2
  );

  const [data, setData] = useState<ReoccurrencePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState<string | null>(null);

  const [doughnutMode, setDoughnutMode] = useState<'ng' | 'plant'>('ng');
  const [activeSliceIdx, setActiveSliceIdx] = useState<number | null>(null);
  const [barMode, setBarMode] = useState<'part' | 'spesifik'>('part');
  const [tableTab, setTableTab] = useState<'master' | 'clusters'>('master');

  const [drawerTitle, setDrawerTitle] = useState<string>('');
  const [drawerSubtitle, setDrawerSubtitle] = useState<string>('');
  const [drawerRows, setDrawerRows] = useState<MasterReportRow[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);

  const kpiGridRef = useRef<HTMLDivElement>(null);

  // Sync URL query params (e.g. when navigated from Bell Notification dropdown)
  useEffect(() => {
    const p = searchParams.get('plant');
    const pt = searchParams.get('part');
    const df = searchParams.get('date_from');
    const dt = searchParams.get('date_to');
    const sp = searchParams.get('spesifik_part_ng');
    if (p !== null) setPlant(p);
    if (pt !== null) setPart(pt);
    if (df !== null) setDateFrom(df);
    if (dt !== null) setDateTo(dt);
    if (sp !== null) setSpesifikPartNg(sp);
  }, [searchParams]);

  const buildQueryString = useCallback(() => {
    const qs = new URLSearchParams();
    if (plant) qs.set('plant', plant);
    if (part.trim()) qs.set('part', part.trim());
    if (ngTypeId) qs.set('ng_type_id', ngTypeId);
    if (spesifikPartNg.trim()) qs.set('spesifik_part_ng', spesifikPartNg.trim());
    if (dateFrom) qs.set('date_from', dateFrom);
    if (dateTo) qs.set('date_to', dateTo);
    qs.set('min_count', String(minCount));
    return qs.toString();
  }, [plant, part, ngTypeId, spesifikPartNg, dateFrom, dateTo, minCount]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = buildQueryString();
      const res = await apiRequest<ReoccurrencePayload>(`/reoccurrence?${qs}`);
      setData(res);
      setActiveSliceIdx(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memuat data Re-Occurrence Problem.'
      );
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // GSAP Bento Wave Stagger on KPI cards (ui-ux-pro-max Preset #8)
  useGSAP(
    () => {
      if (prefersReduced || loading || !data || !kpiGridRef.current) return;
      const cards = kpiGridRef.current.querySelectorAll('.reocc-kpi-card');
      if (!cards.length) return;
      gsap.fromTo(
        cards,
        { opacity: 0, y: 18, scale: 0.96 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: 0.55,
          stagger: { each: 0.07, from: 'start' },
          ease: 'power3.out',
          clearProps: 'transform',
        }
      );
    },
    { scope: kpiGridRef, dependencies: [loading, data?.kpis.total_incident_rows, prefersReduced] }
  );

  // Close drawer / lightbox on Escape
  useEffect(() => {
    if (!drawerOpen && !lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightbox) setLightbox(null);
        else setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, lightbox]);

  const handleResetFilters = () => {
    hapticTap();
    setPlant('');
    setPart('');
    setNgTypeId('');
    setSpesifikPartNg('');
    setDateFrom('');
    setDateTo('');
    setMinCount(2);
    setSearchParams({});
  };

  const handleExportServer = async (format: 'xlsx' | 'csv') => {
    hapticTap();
    setExporting(format);
    try {
      const qs = buildQueryString();
      const stamp = new Date().toISOString().slice(0, 10);
      await downloadAuthenticatedFile(
        `/reoccurrence/export?format=${format}&${qs}`,
        `reoccurrence_report_${stamp}.${format}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor laporan.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportPdf = async () => {
    if (!data) return;
    hapticTap();
    setExporting('pdf');
    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const stamp = new Date().toISOString().slice(0, 10);

      doc.setFillColor(13, 148, 136);
      doc.rect(0, 0, 297, 22, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(14);
      doc.text('System-QGate — Laporan Re-Occurrence Problem & Master Quality Report', 12, 11);
      doc.setFontSize(8.5);
      doc.text(
        `Dicetak: ${new Date().toLocaleString('id-ID')}  |  Filter Plant: ${plant || 'Semua'}  |  Ambang: >= ${minCount}x/hari`,
        12,
        17
      );

      // Summary by Plant Table
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10);
      doc.text('1. Ringkasan Re-Occurrence per Plant (KIIC / GIIC / Customer)', 12, 30);

      autoTable(doc, {
        startY: 33,
        head: [
          [
            'Plant',
            'Part Re-Occurrence',
            'Kombinasi (Part+NG+Spesifik)',
            'Jenis NG Berulang',
            'Spesifik Part NG',
            'Cluster Hari',
            'Total NG Qty',
            'Total Repair OK',
          ],
        ],
        body: data.kpis.by_plant.map((p) => [
          p.plant,
          p.reoccurrence_parts,
          p.combinations,
          p.unique_ng_types,
          p.unique_spesifik_parts,
          p.reoccurrence_clusters,
          p.total_ng_qty,
          p.total_repair_ok,
        ]),
        theme: 'grid',
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [15, 118, 110], textColor: 255 },
      });

      const nextY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 68;
      doc.setFontSize(10);
      doc.text(`2. Detail Master Quality Report (${data.items.length} baris)`, 12, nextY + 8);

      autoTable(doc, {
        startY: nextY + 11,
        head: [
          [
            'No',
            'Date',
            'Shift',
            'Plant',
            'Location / Area',
            'Part Number',
            'Part Name',
            'Model',
            'Method',
            'OK',
            'NG',
            'Repair OK',
            'Jenis NG',
            'Problem (Spesifik)',
            'Re-Occur',
            'Last Occurred',
          ],
        ],
        body: data.items.slice(0, 250).map((r) => [
          r.no,
          r.working_date,
          r.working_shift,
          r.plant,
          `${r.location || '-'} / ${r.working_area || '-'}`,
          r.part_number,
          r.part_name,
          r.model,
          r.checking_method,
          r.total_ok,
          r.total_ng,
          r.total_ok_instant_repair,
          r.ng_type_name,
          r.problem,
          `${r.reoccurrence_time_problem}x`,
          r.last_occurred_date,
        ]),
        theme: 'striped',
        styles: { fontSize: 6.8, cellPadding: 1.5 },
        headStyles: { fillColor: [30, 41, 59], textColor: 255 },
      });

      const blob = doc.output('blob');
      await saveOrDownloadBlob(blob, `reoccurrence_report_${stamp}.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat file PDF.');
    } finally {
      setExporting(null);
    }
  };

  const doughnutSlices = useMemo(() => {
    if (!data) return [];
    return doughnutMode === 'ng' ? data.doughnut_by_ng_type : data.doughnut_by_plant;
  }, [data, doughnutMode]);

  const computedArcs = useMemo(() => {
    const total = doughnutSlices.reduce((s, x) => s + x.cluster_count, 0) || 1;
    let cursor = 0;
    return doughnutSlices.map((slice, idx) => {
      const sweep = (slice.cluster_count / total) * 360;
      const start = cursor;
      const end = cursor + sweep;
      cursor = end;
      const midAngle = start + sweep / 2;
      const midRad = ((midAngle - 90) * Math.PI) / 180;
      return {
        slice,
        idx,
        color: SLICE_PALETTE[idx % SLICE_PALETTE.length],
        path: buildDonutArcPath(110, 110, 86, 52, start, end),
        explodeX: Math.cos(midRad) * 12,
        explodeY: Math.sin(midRad) * 12,
      };
    });
  }, [doughnutSlices]);

  const openDrillDown = (title: string, subtitle: string, matcher: (row: MasterReportRow) => boolean) => {
    if (!data) return;
    hapticTap();
    setDrawerTitle(title);
    setDrawerSubtitle(subtitle);
    setDrawerRows(data.items.filter(matcher));
    setDrawerOpen(true);
  };

  const activeSlice = activeSliceIdx !== null ? computedArcs[activeSliceIdx] : null;
  const totalDoughnutClusters = doughnutSlices.reduce((s, x) => s + x.cluster_count, 0);

  const maxBarValue = useMemo(() => {
    if (!data) return 1;
    if (barMode === 'part') {
      return Math.max(1, ...data.bar_by_part.map((b) => b.occurrences));
    }
    return Math.max(1, ...data.bar_by_spesifik.map((b) => b.cluster_count));
  }, [data, barMode]);

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
      {/* Header Banner */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
              <AlertOctagon className="w-3.5 h-3.5" />
              Re-Occurrence Monitor
            </span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-teal-500/10 text-teal-700 dark:text-teal-300 border border-teal-500/25">
              Ambang Alert: &ge; {minCount}&times; / hari
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Re-Occurrence Problem &amp; Master Quality Report
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Pantau masalah NG yang muncul berulang pada Plant, Part, Jenis NG, dan Spesifik Part NG yang sama beserta{' '}
            <strong className="text-slate-800 dark:text-slate-200">Last Occurred Date</strong> untuk keputusan manajemen.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleExportServer('xlsx')}
            disabled={Boolean(exporting) || loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{exporting === 'xlsx' ? 'Menyiapkan...' : 'Excel'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportServer('csv')}
            disabled={Boolean(exporting) || loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white shadow-sm transition active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting === 'csv' ? 'Menyiapkan...' : 'CSV'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={Boolean(exporting) || loading || !data}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{exporting === 'pdf' ? 'Menyusun PDF...' : 'PDF'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              hapticTap();
              void fetchData();
            }}
            className="neu-pill inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            title="Muat ulang data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Muat Ulang</span>
          </button>
        </div>
      </div>

      {/* Filter Panel */}
      <div className="glass-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            Filter Analitik Aktual
          </span>
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Filter
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Plant
            </label>
            <select
              value={plant}
              onChange={(e) => setPlant(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="">Semua Plant</option>
              <option value="KIIC">KIIC (Karawang)</option>
              <option value="GIIC">GIIC (Cikarang)</option>
              <option value="CUSTOMER">Customer</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Part Number / Name
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={part}
                onChange={(e) => setPart(e.target.value)}
                placeholder="Cari part / model..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-2.5 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Jenis NG
            </label>
            <select
              value={ngTypeId}
              onChange={(e) => setNgTypeId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="">Semua Jenis NG</option>
              {(data?.filter_options.ng_types || []).map((n) => (
                <option key={n.id} value={String(n.id)}>
                  {n.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Spesifik Part NG
            </label>
            <input
              type="text"
              value={spesifikPartNg}
              onChange={(e) => setSpesifikPartNg(e.target.value)}
              placeholder="Contoh: Bawah / Bracket..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Dari Tanggal
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Sampai Tanggal
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Mode Ambang
            </label>
            <select
              value={String(minCount)}
              onChange={(e) => setMinCount(Number(e.target.value) === 1 ? 1 : 2)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="2">&ge; 2&times;/hari (Alert)</option>
              <option value="1">Semua NG (&ge; 1&times;)</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/50 px-4 py-3 text-xs font-semibold text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="p-1 rounded-lg hover:bg-rose-200/50 dark:hover:bg-rose-900/50"
            aria-label="Tutup pesan error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Primary KPI Cards (GSAP Bento Wave Stagger + Rolling Numbers) */}
      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-card rounded-2xl p-4 space-y-2.5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-8 w-20" />
              <Skeleton className="h-3 w-40" />
            </div>
          ))}
        </div>
      ) : data ? (
        <>
          <div ref={kpiGridRef} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <motion.div
              whileHover={prefersReduced ? undefined : { y: -3 }}
              transition={{ type: 'spring', stiffness: 360, damping: 24 }}
              className="reocc-kpi-card glass-card rounded-2xl p-4 border-l-4 border-l-rose-500"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  Part Re-Occurrence
                </span>
                <span className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                  <Package className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
                <RollingNumber value={data.kpis.total_reoccurrence_parts} />
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 ml-1.5">
                  part unik
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Total NG: <strong className="text-rose-600 dark:text-rose-400">{data.kpis.total_ng_qty.toLocaleString('id-ID')}</strong> pcs &middot; Repair OK:{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">{data.kpis.total_repair_ok.toLocaleString('id-ID')}</strong>
              </p>
            </motion.div>

            <motion.div
              whileHover={prefersReduced ? undefined : { y: -3 }}
              transition={{ type: 'spring', stiffness: 360, damping: 24 }}
              className="reocc-kpi-card glass-card rounded-2xl p-4 border-l-4 border-l-teal-500"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  Kombinasi Part + NG + Spesifik
                </span>
                <span className="w-8 h-8 rounded-xl bg-teal-500/15 text-teal-600 dark:text-teal-400 flex items-center justify-center">
                  <Layers className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
                <RollingNumber value={data.kpis.total_reoccurrence_combinations} />
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 ml-1.5">
                  pola masalah
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                <strong className="text-slate-700 dark:text-slate-200">{data.kpis.total_clusters}</strong> cluster harian &middot;{' '}
                <strong>{data.kpis.total_incident_rows}</strong> baris laporan
              </p>
            </motion.div>

            <motion.div
              whileHover={prefersReduced ? undefined : { y: -3 }}
              transition={{ type: 'spring', stiffness: 360, damping: 24 }}
              className="reocc-kpi-card glass-card rounded-2xl p-4 border-l-4 border-l-indigo-500"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  Jenis NG Sama Berulang
                </span>
                <span className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <Activity className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
                <RollingNumber value={data.kpis.total_unique_ng_types} />
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 ml-1.5">
                  jenis NG
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Ragam kategori defect pada filter aktif
              </p>
            </motion.div>

            <motion.div
              whileHover={prefersReduced ? undefined : { y: -3 }}
              transition={{ type: 'spring', stiffness: 360, damping: 24 }}
              className="reocc-kpi-card glass-card rounded-2xl p-4 border-l-4 border-l-amber-500"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  Spesifik Part NG Sama
                </span>
                <span className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
                <RollingNumber value={data.kpis.total_unique_spesifik_parts} />
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 ml-1.5">
                  titik spesifik
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Klik plant atau grafik untuk drill-down detail
              </p>
            </motion.div>
          </div>

          {/* Per-Plant Management Breakdown Cards (answers KIIC / GIIC / Customer questions instantly) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {data.kpis.by_plant.map((pl) => {
              const selected = plant === pl.plant;
              const accent =
                pl.plant === 'KIIC'
                  ? 'text-teal-700 dark:text-teal-300 bg-teal-500/10 border-teal-500/30'
                  : pl.plant === 'GIIC'
                    ? 'text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 border-indigo-500/30'
                    : 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30';
              return (
                <button
                  key={pl.plant}
                  type="button"
                  onClick={() => {
                    hapticTap();
                    setPlant(selected ? '' : pl.plant);
                  }}
                  className={`text-left glass-card rounded-2xl p-4 transition-all cursor-pointer border ${
                    selected
                      ? 'ring-2 ring-teal-500 border-teal-500/50'
                      : 'border-slate-200/80 dark:border-slate-800 hover:border-teal-400/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <span className={`text-xs font-extrabold px-2 py-0.5 rounded-lg border ${accent}`}>
                        Plant {pl.plant}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {selected ? 'Filter Aktif (Klik Reset)' : 'Klik untuk Filter'}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-xl bg-slate-100/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-2">
                      <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Part</p>
                      <p className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums">
                        {pl.reoccurrence_parts}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-100/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-2">
                      <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Kombinasi</p>
                      <p className="text-base font-extrabold text-teal-700 dark:text-teal-300 tabular-nums">
                        {pl.combinations}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-100/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-2">
                      <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Jenis NG</p>
                      <p className="text-base font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                        {pl.unique_ng_types}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-100/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-2">
                      <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Spesifik</p>
                      <p className="text-base font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                        {pl.unique_spesifik_parts}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Charts Row: Exploded Doughnut Chart + ScaleX Animated Horizontal Bar Chart */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Exploded Doughnut Chart */}
            <div className="xl:col-span-5 glass-card rounded-2xl p-4 sm:p-5 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <PieChart className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    Exploded Doughnut Re-Occurrence
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Sorot atau klik segmen untuk explode &amp; lihat detail kejadian
                  </p>
                </div>

                <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/80 border border-slate-300/60 dark:border-slate-800">
                  {(['ng', 'plant'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setDoughnutMode(m);
                        setActiveSliceIdx(null);
                      }}
                      className={`relative px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        doughnutMode === m
                          ? 'text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {doughnutMode === m && (
                        <motion.span
                          layoutId="reocc-doughnut-mode"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg bg-teal-600 shadow-sm"
                        />
                      )}
                      <span className="relative z-10">{m === 'ng' ? 'Per Jenis NG' : 'Per Plant'}</span>
                    </button>
                  ))}
                </div>
              </div>

              {computedArcs.length === 0 ? (
                <div className="flex-1 min-h-[240px] flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 gap-2">
                  <PieChart className="w-9 h-9 opacity-40" />
                  <p>Belum ada data Re-Occurrence sesuai filter saat ini.</p>
                  {minCount === 2 && (
                    <button
                      type="button"
                      onClick={() => setMinCount(1)}
                      className="text-teal-600 dark:text-teal-400 font-bold hover:underline cursor-pointer"
                    >
                      Tampilkan Semua Kejadian NG (&ge; 1&times;)
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row items-center gap-4 flex-1">
                  <div className="relative w-[220px] h-[220px] shrink-0">
                    <svg
                      viewBox="0 0 220 220"
                      className="w-full h-full overflow-visible"
                      role="img"
                      aria-label="Grafik Exploded Doughnut Re-Occurrence"
                    >
                      {computedArcs.map((arc) => {
                        const isExploded = activeSliceIdx === arc.idx;
                        return (
                          <motion.path
                            key={`${doughnutMode}-${arc.slice.label}`}
                            d={arc.path}
                            fill={arc.color}
                            stroke="var(--donut-stroke, rgba(255,255,255,0.65))"
                            strokeWidth={isExploded ? 2.5 : 1.5}
                            tabIndex={0}
                            role="button"
                            aria-label={`${arc.slice.label}: ${arc.slice.cluster_count} cluster (${arc.slice.pct}%)`}
                            initial={prefersReduced ? false : { opacity: 0, scale: 0.88 }}
                            animate={{
                              opacity: activeSliceIdx === null || isExploded ? 1 : 0.45,
                              scale: 1,
                              x: isExploded && !prefersReduced ? arc.explodeX : 0,
                              y: isExploded && !prefersReduced ? arc.explodeY : 0,
                            }}
                            transition={{
                              type: 'spring',
                              stiffness: 340,
                              damping: 24,
                              delay: prefersReduced ? 0 : arc.idx * 0.04,
                            }}
                            style={{ transformOrigin: '110px 110px', cursor: 'pointer' }}
                            onMouseEnter={() => setActiveSliceIdx(arc.idx)}
                            onMouseLeave={() => setActiveSliceIdx(null)}
                            onFocus={() => setActiveSliceIdx(arc.idx)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openDrillDown(
                                  `Detail ${doughnutMode === 'ng' ? 'Jenis NG' : 'Plant'}: ${arc.slice.label}`,
                                  `${arc.slice.cluster_count} cluster • ${arc.slice.total_ng_qty} pcs NG`,
                                  (row) =>
                                    doughnutMode === 'ng'
                                      ? arc.slice.label === 'Lainnya'
                                        ? true
                                        : row.ng_type_name === arc.slice.label
                                      : row.plant === arc.slice.label
                                );
                              } else if (e.key === 'Escape') {
                                setActiveSliceIdx(null);
                              }
                            }}
                            onClick={() => {
                              openDrillDown(
                                `Detail ${doughnutMode === 'ng' ? 'Jenis NG' : 'Plant'}: ${arc.slice.label}`,
                                `${arc.slice.cluster_count} cluster • ${arc.slice.total_ng_qty} pcs NG`,
                                (row) =>
                                  doughnutMode === 'ng'
                                    ? arc.slice.label === 'Lainnya'
                                      ? true
                                      : row.ng_type_name === arc.slice.label
                                    : row.plant === arc.slice.label
                              );
                            }}
                          />
                        );
                      })}
                    </svg>
                    {/* Center KPI readout */}
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate max-w-[96px]">
                        {activeSlice ? activeSlice.slice.label : 'Total Cluster'}
                      </span>
                      <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                        {activeSlice ? activeSlice.slice.cluster_count : totalDoughnutClusters}
                      </span>
                      <span className="text-[11px] font-semibold text-teal-600 dark:text-teal-400">
                        {activeSlice ? `${activeSlice.slice.pct}%` : `${data.kpis.total_ng_qty} pcs NG`}
                      </span>
                    </div>
                  </div>

                  <div className="flex-1 w-full space-y-1.5">
                    {computedArcs.map((arc) => {
                      const isActive = activeSliceIdx === arc.idx;
                      return (
                        <button
                          key={arc.slice.label}
                          type="button"
                          onMouseEnter={() => setActiveSliceIdx(arc.idx)}
                          onMouseLeave={() => setActiveSliceIdx(null)}
                          onClick={() =>
                            openDrillDown(
                              `Detail ${doughnutMode === 'ng' ? 'Jenis NG' : 'Plant'}: ${arc.slice.label}`,
                              `${arc.slice.cluster_count} cluster • ${arc.slice.total_ng_qty} pcs NG`,
                              (row) =>
                                doughnutMode === 'ng'
                                  ? arc.slice.label === 'Lainnya'
                                    ? true
                                    : row.ng_type_name === arc.slice.label
                                  : row.plant === arc.slice.label
                            )
                          }
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-left transition cursor-pointer ${
                            isActive
                              ? 'bg-slate-200/80 dark:bg-slate-800/90'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: arc.color }}
                            />
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                              {arc.slice.label}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 text-[11px] tabular-nums">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {arc.slice.cluster_count}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                              {arc.slice.pct}%
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Animated Horizontal Bar Chart (scaleX compositor growth + Last Occurred Date) */}
            <div className="xl:col-span-7 glass-card rounded-2xl p-4 sm:p-5 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <BarChart3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    Ranking Frekuensi &amp; Last Occurred Date
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Klik baris batang untuk membuka daftar foto &amp; riwayat kejadiannya
                  </p>
                </div>

                <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/80 border border-slate-300/60 dark:border-slate-800">
                  {(['part', 'spesifik'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setBarMode(m);
                      }}
                      className={`relative px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        barMode === m
                          ? 'text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {barMode === m && (
                        <motion.span
                          layoutId="reocc-bar-mode"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg bg-indigo-600 shadow-sm"
                        />
                      )}
                      <span className="relative z-10">
                        {m === 'part' ? 'Per Part' : 'Per Spesifik Part NG'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 flex-1 max-h-[340px] overflow-y-auto pr-1" data-lenis-prevent>
                {barMode === 'part' ? (
                  data.bar_by_part.length === 0 ? (
                    <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                      Belum ada Part yang memenuhi ambang filter.
                    </p>
                  ) : (
                    data.bar_by_part.map((b, idx) => {
                      const ratio = Math.max(0.08, b.occurrences / maxBarValue);
                      return (
                        <button
                          key={`${b.plant}-${b.part_number}`}
                          type="button"
                          onClick={() =>
                            openDrillDown(
                              `Part ${b.part_number} (${b.plant})`,
                              `${b.part_name || b.model} • Terakhir muncul ${b.last_occurred_date}`,
                              (row) => row.plant === b.plant && row.part_number === b.part_number
                            )
                          }
                          className="w-full text-left group rounded-xl p-2.5 bg-slate-50/80 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800/80 border border-slate-200/70 dark:border-slate-800 transition cursor-pointer"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-700 dark:text-teal-300 shrink-0">
                                {b.plant}
                              </span>
                              <span className="font-mono text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                {b.part_number}
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate hidden sm:inline">
                                {b.part_name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 text-[11px]">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold">
                                <Clock className="w-3 h-3" />
                                Terakhir: {b.last_occurred_date}
                              </span>
                              <span className="font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                                {b.occurrences}&times; ({b.total_ng_qty} NG)
                              </span>
                            </div>
                          </div>
                          <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                            <motion.div
                              initial={prefersReduced ? false : { scaleX: 0 }}
                              animate={{ scaleX: ratio }}
                              transition={{
                                duration: 0.65,
                                delay: prefersReduced ? 0 : idx * 0.04,
                                ease: [0.22, 1, 0.36, 1],
                              }}
                              style={{ transformOrigin: 'left center' }}
                              className="h-full w-full rounded-full bg-gradient-to-r from-teal-500 to-indigo-500"
                            />
                          </div>
                        </button>
                      );
                    })
                  )
                ) : data.bar_by_spesifik.length === 0 ? (
                  <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                    Belum ada Spesifik Part NG yang memenuhi ambang filter.
                  </p>
                ) : (
                  data.bar_by_spesifik.map((s, idx) => {
                    const ratio = Math.max(0.08, s.cluster_count / maxBarValue);
                    return (
                      <button
                        key={`${s.plant}-${s.spesifik_part_ng}`}
                        type="button"
                        onClick={() =>
                          openDrillDown(
                            `Spesifik Part NG: ${s.spesifik_part_ng} (${s.plant})`,
                            `${s.unique_parts} part terdampak • Terakhir muncul ${s.last_occurred_date}`,
                            (row) =>
                              row.plant === s.plant && row.problem === s.spesifik_part_ng
                          )
                        }
                        className="w-full text-left group rounded-xl p-2.5 bg-slate-50/80 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800/80 border border-slate-200/70 dark:border-slate-800 transition cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 shrink-0">
                              {s.plant}
                            </span>
                            <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                              {s.spesifik_part_ng}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                              ({s.unique_parts} part)
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 text-[11px]">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold">
                              <Clock className="w-3 h-3" />
                              Terakhir: {s.last_occurred_date}
                            </span>
                            <span className="font-extrabold text-indigo-600 dark:text-indigo-400 tabular-nums">
                              {s.cluster_count} cluster ({s.total_ng_qty} NG)
                            </span>
                          </div>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                          <motion.div
                            initial={prefersReduced ? false : { scaleX: 0 }}
                            animate={{ scaleX: ratio }}
                            transition={{
                              duration: 0.65,
                              delay: prefersReduced ? 0 : idx * 0.04,
                              ease: [0.22, 1, 0.36, 1],
                            }}
                            style={{ transformOrigin: 'left center' }}
                            className="h-full w-full rounded-full bg-gradient-to-r from-amber-500 to-rose-500"
                          />
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Master Quality Report & Re-Occurrence Clusters Table */}
          <div className="glass-card rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/80 border border-slate-300/60 dark:border-slate-800">
                {(['master', 'clusters'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setTableTab(t);
                    }}
                    className={`relative px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      tableTab === t
                        ? 'text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tableTab === t && (
                      <motion.span
                        layoutId="reocc-table-view"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-lg bg-teal-600 shadow-sm"
                      />
                    )}
                    <span className="relative z-10">
                      {t === 'master'
                        ? `Master Quality Report (${data.items.length})`
                        : `Cluster Re-Occurrence (${data.clusters.length})`}
                    </span>
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Klik foto untuk memperbesar &middot; Klik baris untuk detail lengkap
              </span>
            </div>

            {tableTab === 'master' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100/90 dark:bg-slate-900/90 text-[10px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2.5 px-3">No.</th>
                      <th className="py-2.5 px-3">Date &amp; Shift</th>
                      <th className="py-2.5 px-3">Plant / Location / Area</th>
                      <th className="py-2.5 px-3">Part &amp; Model</th>
                      <th className="py-2.5 px-3">Checking Method</th>
                      <th className="py-2.5 px-3 text-right">OK / NG / Repair</th>
                      <th className="py-2.5 px-3">Jenis NG &amp; Problem (Spesifik)</th>
                      <th className="py-2.5 px-3 text-center">Re-Occurrence</th>
                      <th className="py-2.5 px-3">Last Occurred Date</th>
                      <th className="py-2.5 px-3">Picture</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                    {data.items.length === 0 ? (
                      <tr>
                        <td
                          colSpan={10}
                          className="py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                        >
                          Tidak ada data pada filter yang dipilih.
                        </td>
                      </tr>
                    ) : (
                      data.items.map((row) => (
                        <tr
                          key={`${row.batch_id}-${row.no}`}
                          onClick={() =>
                            openDrillDown(
                              `${row.part_number} — ${row.ng_type_name}`,
                              `${row.plant} • ${row.problem} • Terakhir muncul ${row.last_occurred_date}`,
                              (item) =>
                                item.plant === row.plant &&
                                item.part_number === row.part_number &&
                                item.ng_type_id === row.ng_type_id &&
                                item.problem === row.problem
                            )
                          }
                          className="hover:bg-teal-50/40 dark:hover:bg-teal-950/20 transition cursor-pointer"
                        >
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-500">{row.no}</td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-bold text-slate-900 dark:text-white">{row.working_date}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{row.working_shift}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-teal-300 mr-1">
                              {row.plant}
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {row.location || '-'}
                            </span>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {row.working_area || '-'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-mono font-bold text-slate-900 dark:text-white">
                              {row.part_number}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[180px]">
                              {row.part_name}
                            </div>
                            {row.model && (
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                Model: {row.model}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                            {row.checking_method || '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums">
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">{row.total_ok}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="font-bold text-rose-600 dark:text-rose-400">{row.total_ng}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="font-bold text-sky-600 dark:text-sky-400">
                              {row.total_ok_instant_repair}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-rose-700 dark:text-rose-300">{row.ng_type_name}</div>
                            <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              {row.problem}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                                row.reoccurrence_time_problem >= 3
                                  ? 'bg-rose-600 text-white shadow-sm'
                                  : row.reoccurrence_time_problem >= 2
                                    ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40'
                                    : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {row.reoccurrence_time_problem}&times; / hari
                            </span>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                              Total: {row.all_time_occurrences}&times;
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-800 dark:text-slate-200">
                              <Calendar className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                              {row.last_occurred_date}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            {row.photos.length === 0 ? (
                              <span className="text-[11px] text-slate-400">-</span>
                            ) : (
                              <div className="flex items-center gap-1">
                                {row.photos.slice(0, 3).map((ph) => (
                                  <AuthDefectThumb
                                    key={ph.id}
                                    photoId={ph.id}
                                    alt={`${row.part_number} - ${row.ng_type_name}`}
                                    onOpen={(src, title) => setLightbox({ src, title })}
                                  />
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100/90 dark:bg-slate-900/90 text-[10px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2.5 px-3">Plant</th>
                      <th className="py-2.5 px-3">Tanggal</th>
                      <th className="py-2.5 px-3">Part Number &amp; Name</th>
                      <th className="py-2.5 px-3">Jenis NG</th>
                      <th className="py-2.5 px-3">Spesifik Part NG</th>
                      <th className="py-2.5 px-3 text-center">Re-Occurrence</th>
                      <th className="py-2.5 px-3 text-right">NG Qty / Repair OK</th>
                      <th className="py-2.5 px-3">Last Occurred Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                    {data.clusters.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8}
                          className="py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                        >
                          Tidak ada cluster Re-Occurrence pada filter aktif.
                        </td>
                      </tr>
                    ) : (
                      data.clusters.map((c, idx) => (
                        <tr
                          key={`${c.plant}-${c.working_date}-${c.part_number}-${c.ng_type_id}-${idx}`}
                          onClick={() =>
                            openDrillDown(
                              `Cluster ${c.part_number} (${c.plant})`,
                              `${c.ng_type_name} · ${c.spesifik_part_ng} · ${c.reoccurrence_same_day}x pada ${c.working_date}`,
                              (row) =>
                                row.plant === c.plant &&
                                row.working_date === c.working_date &&
                                row.part_number === c.part_number &&
                                row.ng_type_id === c.ng_type_id &&
                                row.problem === c.spesifik_part_ng
                            )
                          }
                          className="hover:bg-teal-50/40 dark:hover:bg-teal-950/20 transition cursor-pointer"
                        >
                          <td className="py-2.5 px-3 font-bold text-teal-700 dark:text-teal-300">{c.plant}</td>
                          <td className="py-2.5 px-3 font-semibold whitespace-nowrap">{c.working_date}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-mono font-bold text-slate-900 dark:text-white">{c.part_number}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{c.part_name}</div>
                          </td>
                          <td className="py-2.5 px-3 font-bold text-rose-700 dark:text-rose-300">
                            {c.ng_type_name}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-200">
                            {c.spesifik_part_ng}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span className="inline-flex px-2.5 py-0.5 rounded-full bg-rose-600 text-white font-extrabold text-[11px] tabular-nums">
                              {c.reoccurrence_same_day}&times;
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            <span className="font-bold text-rose-600 dark:text-rose-400">{c.total_ng_qty}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">{c.total_repair_ok}</span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-bold text-slate-800 dark:text-slate-200">
                            {c.last_occurred_date}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}

      {/* Drill-Down Slide-Over Drawer */}
      <AnimatePresence>
        {drawerOpen && (
          <div
            className="fixed inset-0 z-50 flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-label={drawerTitle}
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerOpen(false)}
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            />
            <motion.aside
              initial={prefersReduced ? false : { x: '100%' }}
              animate={{ x: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { x: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="relative z-10 w-full max-w-xl h-full glass-modal shadow-2xl flex flex-col"
            >
              <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                    {drawerTitle}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{drawerSubtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Tutup panel detail"
                  className="p-2 rounded-xl neu-pill text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div
                className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 overscroll-contain"
                data-lenis-prevent
              >
                {drawerRows.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-8">
                    Tidak ada rincian baris untuk pilihan ini.
                  </p>
                ) : (
                  drawerRows.map((item) => (
                    <div
                      key={`${item.batch_id}-${item.no}`}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-extrabold text-teal-700 dark:text-teal-300">
                          {item.receipt_code}
                        </span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300">
                          {item.reoccurrence_time_problem}&times; / hari
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                        <div>
                          <span className="text-slate-400 block">Tanggal &amp; Shift</span>
                          <strong>
                            {item.working_date} ({item.working_shift})
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Last Occurred Date</span>
                          <strong className="text-amber-700 dark:text-amber-300">
                            {item.last_occurred_date}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Location / Area</span>
                          <strong>
                            {item.location || '-'} / {item.working_area || '-'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">OK / NG / Repair</span>
                          <strong>
                            {item.total_ok} / {item.total_ng} / {item.total_ok_instant_repair}
                          </strong>
                        </div>
                      </div>
                      <div className="text-xs text-slate-800 dark:text-slate-200">
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          {item.ng_type_name}
                        </span>{' '}
                        &mdash; {item.problem}
                        {item.remark && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                            Remark: {item.remark}
                          </p>
                        )}
                      </div>
                      {item.photos.length > 0 && (
                        <div className="flex items-center gap-2 pt-1">
                          {item.photos.map((ph) => (
                            <AuthDefectThumb
                              key={ph.id}
                              photoId={ph.id}
                              alt={`${item.part_number} - ${item.ng_type_name}`}
                              onOpen={(src, title) => setLightbox({ src, title })}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Photo Lightbox */}
      <AnimatePresence>
        {lightbox && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            onClick={() => setLightbox(null)}
          >
            <motion.div
              initial={prefersReduced ? false : { opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-3xl w-full bg-slate-950 rounded-2xl overflow-hidden border border-slate-700 shadow-2xl"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
                <span className="text-xs font-bold text-white truncate">{lightbox.title}</span>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                  aria-label="Tutup foto"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 flex justify-center bg-black">
                <img
                  src={lightbox.src}
                  alt={lightbox.title}
                  className="max-h-[75vh] w-auto object-contain rounded-lg"
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default ReoccurrencePage;
