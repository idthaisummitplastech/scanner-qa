import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  Download,
  Layers,
  Loader2,
  MapPin,
  Minus,
  Package,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Sliders,
  Trash2,
} from 'lucide-react';
import { apiRequest, isNativeAndroid, saveOrDownloadBlob } from '../utils/api';
import { Skeleton } from '../components/Skeleton';
import {
  A4_LAYOUT_PRESETS,
  A4LayoutPreset,
  BarcodeCodeMode,
  BarcodeLabelItem,
  generateBarcodeSheetPdf,
  renderCode128DataUrl,
  renderQrDataUrl,
} from '../utils/barcodeGenerator';

type PlantCode = 'KIIC' | 'GIIC';
type SourceTab = 'parts' | 'areas' | 'subparts' | 'qgates' | 'ng_types' | 'references';

interface PartRow {
  id: number;
  plant?: PlantCode;
  part_number: string;
  check_area_code: string;
  material_description: string;
  model: string;
  customer: string;
  is_active: boolean;
  barcode_aliases?: string[];
}

interface AreaRow {
  id: number;
  code: string;
  name: string;
  area_type: 'internal' | 'external';
  plant: string;
  site_plant?: string;
  source_check_areas?: string[];
  is_active: boolean;
}

interface SubpartRow {
  id: number;
  code: string;
  name: string;
  plant: PlantCode;
  parts?: { id: number; part_number: string }[];
  part_variants?: { id: number; part_number: string }[];
  is_active: boolean;
}

interface QGateRow {
  id: number;
  code: string;
  name: string;
  plant: PlantCode;
  working_area_name?: string | null;
  is_active: boolean;
}

interface NgTypeRow {
  id: number;
  code: string;
  name: string;
  ng_group: string;
  plant?: string;
  is_active: boolean;
}

interface RefRow {
  id: number;
  code: string;
  name: string;
  start_time?: string | null;
  end_time?: string | null;
  category?: string;
  is_active: boolean;
}

interface QueuedEntry {
  item: BarcodeLabelItem;
  copies: number;
}

interface RenderedAsset {
  qr: string;
  bc: string;
}

export const BarcodeGeneratorPage: React.FC<{ forcedPlant?: PlantCode }> = ({ forcedPlant }) => {
  const [plant, setPlant] = useState<PlantCode>(forcedPlant || 'KIIC');
  const [tab, setTab] = useState<SourceTab>('parts');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Master data states
  const [parts, setParts] = useState<PartRow[]>([]);
  const [partTotal, setPartTotal] = useState(0);
  const [partPage, setPartPage] = useState(1);
  const [partSearch, setPartSearch] = useState('');
  const [partCheckArea, setPartCheckArea] = useState('');
  const [partAreaFilter, setPartAreaFilter] = useState('');
  const [checkAreas, setCheckAreas] = useState<string[]>([]);

  const [areas, setAreas] = useState<AreaRow[]>([]);
  const [areaScopeFilter, setAreaScopeFilter] = useState<'all' | 'internal' | 'external'>('all');
  const [areaSearch, setAreaSearch] = useState('');

  const [subparts, setSubparts] = useState<SubpartRow[]>([]);
  const [subpartSearch, setSubpartSearch] = useState('');

  const [qgates, setQgates] = useState<QGateRow[]>([]);
  const [qgateSearch, setQgateSearch] = useState('');

  const [ngTypes, setNgTypes] = useState<NgTypeRow[]>([]);
  const [ngTotal, setNgTotal] = useState(0);
  const [ngPage, setNgPage] = useState(1);
  const [ngSearch, setNgSearch] = useState('');
  const [ngGroupFilter, setNgGroupFilter] = useState('');
  const [ngGroups, setNgGroups] = useState<string[]>([]);

  const [shifts, setShifts] = useState<RefRow[]>([]);
  const [inspTypes, setInspTypes] = useState<RefRow[]>([]);
  const [methods, setMethods] = useState<RefRow[]>([]);
  const [refSearch, setRefSearch] = useState('');

  // Print queue & layout config
  const [queue, setQueue] = useState<Record<string, QueuedEntry>>({});
  const [preset, setPreset] = useState<A4LayoutPreset>('standard_8');
  const [codeMode, setCodeMode] = useState<BarcodeCodeMode>('both');
  const [showCutGuides, setShowCutGuides] = useState(true);
  const [busyMode, setBusyMode] = useState<'pdf' | 'print' | null>(null);
  const [renderedMap, setRenderedMap] = useState<Record<string, RenderedAsset>>({});

  useEffect(() => {
    if (forcedPlant && forcedPlant !== plant) {
      setPlant(forcedPlant);
      setPartPage(1);
      setNgPage(1);
      setPartAreaFilter('');
    }
  }, [forcedPlant, plant]);

  const loadAuxMasters = useCallback(async () => {
    try {
      const [aRes, spRes, qgRes, shRes, tRes, mRes] = await Promise.all([
        apiRequest<{ items: AreaRow[] }>(`/master/areas`),
        apiRequest<{ items: SubpartRow[] }>(`/master/subparts?plant=${plant}`),
        apiRequest<{ items: QGateRow[] }>(`/master/qgates?plant=${plant}`),
        apiRequest<{ items: RefRow[] }>(`/master/shifts`),
        apiRequest<{ items: RefRow[] }>(`/master/inspection-types`),
        apiRequest<{ items: RefRow[] }>(`/master/methods`),
      ]);
      // Keep active areas for current plant + all Customer/External areas
      const relevantAreas = (aRes.items || []).filter(
        (a) =>
          a.is_active &&
          (a.area_type === 'external' ||
            a.site_plant === 'CUSTOMER' ||
            (a.site_plant || a.plant) === plant)
      );
      setAreas(relevantAreas);
      setSubparts((spRes.items || []).filter((s) => s.is_active));
      setQgates((qgRes.items || []).filter((q) => q.is_active));
      setShifts((shRes.items || []).filter((s) => s.is_active));
      setInspTypes((tRes.items || []).filter((t) => t.is_active));
      setMethods((mRes.items || []).filter((m) => m.is_active));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data master.');
    }
  }, [plant]);

  const loadParts = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({
        plant,
        page: String(partPage),
        limit: '50',
        active: 'true',
      });
      if (partSearch.trim()) params.set('search', partSearch.trim());
      if (partCheckArea) params.set('check_area', partCheckArea);
      if (partAreaFilter) params.set('working_area_id', partAreaFilter);
      const res = await apiRequest<{
        items: PartRow[];
        total: number;
        check_areas?: string[];
      }>(`/master/parts?${params.toString()}`);
      setParts(res.items || []);
      setPartTotal(res.total || 0);
      if (res.check_areas) setCheckAreas(res.check_areas);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar Part Master.');
    } finally {
      setLoading(false);
    }
  }, [plant, partPage, partSearch, partCheckArea, partAreaFilter]);

  const loadNgTypes = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({
        plant,
        page: String(ngPage),
        limit: '50',
      });
      if (ngSearch.trim()) params.set('search', ngSearch.trim());
      if (ngGroupFilter) params.set('group', ngGroupFilter);
      const res = await apiRequest<{
        items: NgTypeRow[];
        total: number;
        groups?: string[];
      }>(`/master/ng-types?${params.toString()}`);
      setNgTypes((res.items || []).filter((n) => n.is_active));
      setNgTotal(res.total || 0);
      if (res.groups) setNgGroups(res.groups);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar Jenis NG.');
    } finally {
      setLoading(false);
    }
  }, [plant, ngPage, ngSearch, ngGroupFilter]);

  useEffect(() => {
    void loadAuxMasters();
  }, [loadAuxMasters]);

  useEffect(() => {
    if (tab === 'parts') void loadParts();
  }, [tab, loadParts]);

  useEffect(() => {
    if (tab === 'ng_types') void loadNgTypes();
  }, [tab, loadNgTypes]);

  // Convert current visible tab items into unified BarcodeLabelItem[]
  const visibleItems = useMemo<BarcodeLabelItem[]>(() => {
    if (tab === 'parts') {
      return parts.map((p) => ({
        uid: `part:${p.id}`,
        category: 'part',
        categoryLabel: 'PART MASTER',
        code: p.part_number,
        title: p.material_description || p.part_number,
        subtitle: [p.check_area_code, p.model, p.customer].filter(Boolean).join(' · '),
        plant: p.plant || plant,
        badgeColor: [30, 41, 59],
      }));
    }
    if (tab === 'areas') {
      const q = areaSearch.trim().toLowerCase();
      return areas
        .filter((a) => {
          if (areaScopeFilter !== 'all' && a.area_type !== areaScopeFilter) return false;
          if (!q) return true;
          return a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q);
        })
        .map((a) => {
          const isCust = a.area_type === 'external' || a.site_plant === 'CUSTOMER';
          return {
            uid: `area:${a.id}`,
            category: 'area',
            categoryLabel: isCust ? 'AREA CUSTOMER' : 'AREA KERJA',
            code: a.code,
            title: a.name,
            subtitle: a.source_check_areas?.length
              ? `Check Area: ${a.source_check_areas.join(', ')}`
              : isCust
                ? 'Lokasi Customer / Eksternal'
                : 'Area Kerja Internal',
            plant: isCust ? 'CUSTOMER' : a.site_plant || plant,
            badgeColor: isCust ? [180, 83, 9] : [15, 118, 110],
          };
        });
    }
    if (tab === 'subparts') {
      const q = subpartSearch.trim().toLowerCase();
      return subparts
        .filter((s) => !q || s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
        .map((s) => {
          const linked = s.parts?.length ? s.parts : s.part_variants || [];
          return {
            uid: `subpart:${s.id}`,
            category: 'subpart',
            categoryLabel: 'SPESIFIK PART NG',
            code: s.code,
            title: s.name,
            subtitle: linked.length
              ? `Terkait ${linked.length} part (${linked
                  .slice(0, 2)
                  .map((pv) => pv.part_number)
                  .join(', ')})`
              : `Spesifik Part NG ${s.plant}`,
            plant: s.plant,
            badgeColor: [67, 56, 202],
          };
        });
    }
    if (tab === 'qgates') {
      const q = qgateSearch.trim().toLowerCase();
      return qgates
        .filter((g) => !q || g.code.toLowerCase().includes(q) || g.name.toLowerCase().includes(q))
        .map((g) => ({
          uid: `qgate:${g.id}`,
          category: 'qgate',
          categoryLabel: 'LOCATION',
          code: g.code,
          title: g.name,
          subtitle: g.working_area_name ? `Area: ${g.working_area_name}` : `Titik Location ${g.plant}`,
          plant: g.plant,
          badgeColor: [14, 116, 144],
        }));
    }
    if (tab === 'ng_types') {
      return ngTypes.map((n) => ({
        uid: `ng:${n.id}`,
        category: 'ng_type',
        categoryLabel: 'JENIS NG',
        code: n.code,
        title: n.name,
        subtitle: `Grup: ${n.ng_group || 'Umum'}`,
        plant: n.plant || 'ALL',
        badgeColor: [190, 18, 60],
      }));
    }
    const q = refSearch.trim().toLowerCase();
    const allRefs: BarcodeLabelItem[] = [
      ...shifts.map((s) => ({
        uid: `shift:${s.id}`,
        category: 'shift' as const,
        categoryLabel: 'SHIFT KERJA',
        code: s.code,
        title: s.name,
        subtitle: s.start_time && s.end_time ? `${s.start_time} – ${s.end_time} WIB` : 'Jadwal Shift',
        plant: 'ALL',
        badgeColor: [51, 65, 85] as [number, number, number],
      })),
      ...inspTypes.map((t) => ({
        uid: `type:${t.id}`,
        category: 'inspection_type' as const,
        categoryLabel: 'JENIS INSPEKSI',
        code: t.code,
        title: t.name,
        subtitle: t.category === 'recheck' ? 'Kategori: Re-Check' : 'Kategori: Initial Check',
        plant: 'ALL',
        badgeColor: [51, 65, 85] as [number, number, number],
      })),
      ...methods.map((m) => ({
        uid: `method:${m.id}`,
        category: 'method' as const,
        categoryLabel: 'CARA CEK',
        code: m.code,
        title: m.name,
        subtitle: 'Metode Pemeriksaan',
        plant: 'ALL',
        badgeColor: [51, 65, 85] as [number, number, number],
      })),
    ];
    return allRefs.filter(
      (r) => !q || r.code.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)
    );
  }, [
    tab,
    parts,
    areas,
    areaScopeFilter,
    areaSearch,
    subparts,
    subpartSearch,
    qgates,
    qgateSearch,
    ngTypes,
    shifts,
    inspTypes,
    methods,
    refSearch,
    plant,
  ]);

  // Queue helpers
  const toggleItem = (item: BarcodeLabelItem) => {
    setQueue((prev) => {
      const next = { ...prev };
      if (next[item.uid]) delete next[item.uid];
      else next[item.uid] = { item, copies: 1 };
      return next;
    });
  };

  const setItemCopies = (uid: string, delta: number) => {
    setQueue((prev) => {
      const entry = prev[uid];
      if (!entry) return prev;
      const nextCopies = entry.copies + delta;
      const next = { ...prev };
      if (nextCopies <= 0) delete next[uid];
      else next[uid] = { ...entry, copies: Math.min(50, nextCopies) };
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    if (!visibleItems.length) return;
    const allSelected = visibleItems.every((i) => Boolean(queue[i.uid]));
    setQueue((prev) => {
      const next = { ...prev };
      for (const item of visibleItems) {
        if (allSelected) delete next[item.uid];
        else if (!next[item.uid]) next[item.uid] = { item, copies: 1 };
      }
      return next;
    });
  };

  const queuedEntries = useMemo(() => Object.values(queue), [queue]);
  const expandedLabels = useMemo<BarcodeLabelItem[]>(() => {
    const out: BarcodeLabelItem[] = [];
    for (const entry of queuedEntries) {
      for (let i = 0; i < entry.copies; i++) out.push(entry.item);
    }
    return out;
  }, [queuedEntries]);

  const presetMeta = A4_LAYOUT_PRESETS[preset];
  const estimatedPages = expandedLabels.length
    ? Math.ceil(expandedLabels.length / presetMeta.perPage)
    : 0;

  // Render preview image for the first queued item (or first visible item as sample)
  const previewItem = expandedLabels[0] || visibleItems[0] || null;
  const [previewQr, setPreviewQr] = useState('');
  const [previewBc, setPreviewBc] = useState('');

  useEffect(() => {
    let alive = true;
    if (!previewItem) {
      setPreviewQr('');
      setPreviewBc('');
      return;
    }
    setPreviewBc(renderCode128DataUrl(previewItem.code, { modulePx: 3, barHeight: 96, padY: 10 }));
    void renderQrDataUrl(previewItem.code, 220).then((url) => {
      if (alive) setPreviewQr(url);
    });
    return () => {
      alive = false;
    };
  }, [previewItem?.code]);

  const handleDownloadPdf = async () => {
    if (!expandedLabels.length || busyMode) return;
    setBusyMode('pdf');
    setErrorMsg('');
    try {
      const { blob, filename } = await generateBarcodeSheetPdf(expandedLabels, {
        preset,
        codeMode,
        showCutGuides,
        plantLabel: plant,
      });
      await saveOrDownloadBlob(blob, filename);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file PDF barcode.');
    } finally {
      setBusyMode(null);
    }
  };

  const handleDirectPrint = async () => {
    if (!expandedLabels.length || busyMode) return;
    // On Native Android APK, direct PDF export/share is much more reliable than WebView window.print()
    if (isNativeAndroid()) {
      await handleDownloadPdf();
      return;
    }
    setBusyMode('print');
    setErrorMsg('');
    try {
      const uniqueCodes = [...new Set(expandedLabels.map((i) => i.code))];
      const nextAssets: Record<string, RenderedAsset> = {};
      await Promise.all(
        uniqueCodes.map(async (code) => {
          const qr =
            codeMode === 'both' || codeMode === 'qr' ? await renderQrDataUrl(code, 260) : '';
          const bc =
            codeMode === 'both' || codeMode === 'barcode'
              ? renderCode128DataUrl(code, { modulePx: 3, barHeight: 100, padY: 10 })
              : '';
          nextAssets[code] = { qr, bc };
        })
      );
      setRenderedMap(nextAssets);
      // Wait 2 frames so React commits images into print sheet before browser print dialog opens
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.print();
          setBusyMode(null);
        });
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyiapkan halaman cetak.');
      setBusyMode(null);
    }
  };

  // Chunk expandedLabels into pages for crisp @media print pagination
  const printPages = useMemo(() => {
    const pages: BarcodeLabelItem[][] = [];
    for (let i = 0; i < expandedLabels.length; i += presetMeta.perPage) {
      pages.push(expandedLabels.slice(i, i + presetMeta.perPage));
    }
    return pages;
  }, [expandedLabels, presetMeta.perPage]);

  const allVisibleSelected =
    visibleItems.length > 0 && visibleItems.every((i) => Boolean(queue[i.uid]));

  return (
    <>
      {/* Main Interactive Workspace (hidden during @media print) */}
      <div className="no-print px-3.5 sm:px-6 py-4 sm:py-6 max-w-7xl mx-auto space-y-5">
        {/* Clean Header */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Cetak Barcode &amp; QR Code &middot; {plant}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Generate label Barcode 1D (Code 128) &amp; QR Code 2D untuk Part, Area Kerja, Spesifik Part NG, Location, Jenis NG, dan Referensi — siap cetak A4.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!expandedLabels.length || busyMode !== null}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition disabled:opacity-50"
            >
              {busyMode === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin text-teal-500" />
              ) : (
                <Download className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              )}
              <span>Unduh PDF A4</span>
            </button>

            <button
              type="button"
              disabled={!expandedLabels.length || busyMode !== null}
              onClick={() => void handleDirectPrint()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50"
            >
              {busyMode === 'print' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              <span>
                {isNativeAndroid()
                  ? 'Simpan / Bagikan PDF'
                  : `Cetak Langsung${expandedLabels.length ? ` (${expandedLabels.length})` : ''}`}
              </span>
            </button>
          </div>
        </header>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-200"
          >
            {errorMsg}
          </div>
        )}

        {/* Main 2-Column Builder */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT: Data Master Selector (7 cols) */}
          <section className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            {/* Category Tabs */}
            <nav
              aria-label="Kategori data master untuk barcode"
              className="flex items-center gap-4 px-4 pt-3 border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar"
            >
              {(
                [
                  ['parts', 'Part Master', Package, partTotal],
                  ['areas', 'Area Kerja', MapPin, areas.length],
                  ['subparts', 'Spesifik Part NG', Layers, subparts.length],
                  ['qgates', 'Location', DoorOpen, qgates.length],
                  ['ng_types', 'Jenis NG', AlertTriangle, ngTotal],
                  [
                    'references',
                    'Referensi',
                    Sliders,
                    shifts.length + inspTypes.length + methods.length,
                  ],
                ] as const
              ).map(([key, label, Icon, count]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`inline-flex items-center gap-1.5 pb-2.5 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors shrink-0 ${
                    tab === key
                      ? 'border-teal-600 dark:border-teal-400 text-teal-700 dark:text-teal-300'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                  {count > 0 && (
                    <span className="font-mono text-[10px] opacity-75">({count})</span>
                  )}
                </button>
              ))}
            </nav>

            {/* Filter Controls */}
            <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="Cari item data master"
                    placeholder={
                      tab === 'parts'
                        ? 'Cari Part Number, material, model, customer...'
                        : 'Cari kode atau nama item...'
                    }
                    value={
                      tab === 'parts'
                        ? partSearch
                        : tab === 'areas'
                          ? areaSearch
                          : tab === 'subparts'
                            ? subpartSearch
                            : tab === 'qgates'
                              ? qgateSearch
                              : tab === 'ng_types'
                                ? ngSearch
                                : refSearch
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      if (tab === 'parts') {
                        setPartPage(1);
                        setPartSearch(v);
                      } else if (tab === 'areas') setAreaSearch(v);
                      else if (tab === 'subparts') setSubpartSearch(v);
                      else if (tab === 'qgates') setQgateSearch(v);
                      else if (tab === 'ng_types') {
                        setNgPage(1);
                        setNgSearch(v);
                      } else setRefSearch(v);
                    }}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                </div>

                {tab === 'parts' && (
                  <>
                    <select
                      aria-label="Filter Check Area"
                      value={partCheckArea}
                      onChange={(e) => {
                        setPartPage(1);
                        setPartCheckArea(e.target.value);
                      }}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200"
                    >
                      <option value="">Semua Check Area</option>
                      {checkAreas.map((ca) => (
                        <option key={ca} value={ca}>
                          {ca}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter Area Kerja"
                      value={partAreaFilter}
                      onChange={(e) => {
                        setPartPage(1);
                        setPartAreaFilter(e.target.value);
                      }}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200"
                    >
                      <option value="">Semua Area Kerja</option>
                      {areas.map((a) => (
                        <option key={a.id} value={String(a.id)}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}

                {tab === 'areas' && (
                  <select
                    aria-label="Filter Tipe Area"
                    value={areaScopeFilter}
                    onChange={(e) =>
                      setAreaScopeFilter(e.target.value as 'all' | 'internal' | 'external')
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="all">Semua Area ({plant} &amp; Customer)</option>
                    <option value="internal">Internal {plant}</option>
                    <option value="external">Customer / Eksternal</option>
                  </select>
                )}

                {tab === 'ng_types' && (
                  <select
                    aria-label="Filter Grup NG"
                    value={ngGroupFilter}
                    onChange={(e) => {
                      setNgPage(1);
                      setNgGroupFilter(e.target.value);
                    }}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="">Semua Grup NG</option>
                    {ngGroups.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={toggleSelectAllVisible}
                  disabled={!visibleItems.length}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline disabled:opacity-40"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>
                    {allVisibleSelected
                      ? `Batalkan Pilihan Halaman Ini (${visibleItems.length})`
                      : `Pilih Semua di Halaman Ini (${visibleItems.length})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void loadAuxMasters();
                    if (tab === 'parts') void loadParts();
                    if (tab === 'ng_types') void loadNgTypes();
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  title="Segarkan data"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Selectable Item List */}
            <div className="max-h-[520px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {loading && !visibleItems.length ? (
                <div role="status" aria-busy="true" className="p-3.5 space-y-2.5">
                  <span className="sr-only">Memuat data master...</span>
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div key={idx} className="flex items-center gap-3 py-1.5">
                      <Skeleton className="w-4 h-4 rounded shrink-0" />
                      <div className="flex-1 space-y-1.5">
                        <Skeleton className="h-3.5 w-36 rounded" />
                        <Skeleton className="h-2.5 w-52 max-w-full rounded" />
                      </div>
                      <Skeleton className="h-5 w-14 rounded-full shrink-0" />
                    </div>
                  ))}
                </div>
              ) : visibleItems.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada item aktif yang cocok dengan pencarian ini.
                </div>
              ) : (
                visibleItems.map((item) => {
                  const queued = queue[item.uid];
                  const selected = Boolean(queued);
                  return (
                    <div
                      key={item.uid}
                      onClick={() => toggleItem(item)}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                        selected
                          ? 'bg-teal-50/70 dark:bg-teal-500/10'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span
                          className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                            selected
                              ? 'bg-teal-600 border-teal-600 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                          }`}
                        >
                          {selected && <Check className="w-3 h-3" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                              {item.code}
                            </span>
                            {item.plant && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                {item.plant}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-200 truncate mt-0.5">
                            {item.title}
                          </p>
                          {item.subtitle && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {item.subtitle}
                            </p>
                          )}
                        </div>
                      </div>

                      {selected && (
                        <div
                          className="inline-flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => setItemCopies(item.uid, -1)}
                            aria-label="Kurangi jumlah cetak"
                            className="w-6 h-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-7 text-center font-mono text-xs font-bold text-slate-900 dark:text-white">
                            {queued.copies}
                          </span>
                          <button
                            type="button"
                            onClick={() => setItemCopies(item.uid, 1)}
                            aria-label="Tambah jumlah cetak"
                            className="w-6 h-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Pagination for Parts & NG Types */}
            {(tab === 'parts' || tab === 'ng_types') && (
              <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>
                  {tab === 'parts'
                    ? `Halaman ${partPage} · ${partTotal.toLocaleString('id-ID')} part`
                    : `Halaman ${ngPage} · ${ngTotal.toLocaleString('id-ID')} jenis NG`}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={(tab === 'parts' ? partPage : ngPage) <= 1 || loading}
                    onClick={() =>
                      tab === 'parts'
                        ? setPartPage((p) => Math.max(1, p - 1))
                        : setNgPage((p) => Math.max(1, p - 1))
                    }
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-45"
                    aria-label="Halaman sebelumnya"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={
                      loading ||
                      (tab === 'parts' ? partPage * 50 >= partTotal : ngPage * 50 >= ngTotal)
                    }
                    onClick={() =>
                      tab === 'parts' ? setPartPage((p) => p + 1) : setNgPage((p) => p + 1)
                    }
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-45"
                    aria-label="Halaman berikutnya"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* RIGHT: A4 Print Config, Live Card Preview & Queue (5 cols) */}
          <aside className="xl:col-span-5 space-y-4">
            {/* A4 Layout Preset Picker */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Tata Letak Kertas A4
                </h2>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  210 × 297 mm
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {(['standard_8', 'large_3', 'compact_18'] as const).map((id) => {
                  const p = A4_LAYOUT_PRESETS[id];
                  const active = preset === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPreset(id)}
                      className={`text-left p-3 rounded-lg border transition ${
                        active
                          ? 'border-teal-600 dark:border-teal-500 bg-teal-50/70 dark:bg-teal-500/10'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <span>{p.name}</span>
                          {id === 'standard_8' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-600 text-white font-semibold">
                              Rekomendasi
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {p.cardSizeLabel}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                        {p.recommendation}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Code Format Mode */}
              <div className="space-y-1.5 pt-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block">
                  Format Kode
                </span>
                <div className="grid grid-cols-3 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-semibold">
                  {(
                    [
                      ['both', 'QR + 1D'],
                      ['qr', 'QR Saja'],
                      ['barcode', 'Barcode 1D'],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCodeMode(m)}
                      className={`py-1.5 rounded-md transition ${
                        codeMode === m
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={showCutGuides}
                  onChange={(e) => setShowCutGuides(e.target.checked)}
                  className="rounded border-slate-400 text-teal-600 focus:ring-teal-500"
                />
                <span>Tampilkan garis potong putus-putus</span>
              </label>
            </div>

            {/* Live Printable Card Preview */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  Pratinjau Kartu Label
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {expandedLabels.length ? 'Item pertama di antrean' : 'Contoh tampilan'}
                </span>
              </div>

              {previewItem ? (
                <div
                  className={`rounded-lg bg-white text-slate-900 p-3 space-y-2.5 border ${
                    showCutGuides
                      ? 'border-dashed border-slate-400'
                      : 'border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="barcode-badge-ink text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wide"
                          style={{
                            backgroundColor: `rgb(${previewItem.badgeColor.join(',')})`,
                            color: '#ffffff',
                          }}
                        >
                          {previewItem.categoryLabel}
                        </span>
                        {previewItem.plant && (
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-300">
                            {previewItem.plant}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-bold text-slate-900 truncate mt-1">
                        {previewItem.title}
                      </p>
                      {previewItem.subtitle && (
                        <p className="text-[10px] text-slate-600 truncate">
                          {previewItem.subtitle}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-3 py-1">
                    {(codeMode === 'both' || codeMode === 'qr') && previewQr && (
                      <div className="flex flex-col items-center shrink-0">
                        <img
                          src={previewQr}
                          alt={`QR ${previewItem.code}`}
                          className="w-24 h-24 object-contain"
                        />
                        <span className="text-[9px] font-mono font-bold text-slate-700 mt-0.5">
                          {codeMode === 'qr' ? previewItem.code : 'QR 2D'}
                        </span>
                      </div>
                    )}
                    {(codeMode === 'both' || codeMode === 'barcode') && previewBc && (
                      <div className="flex-1 min-w-0 flex flex-col items-center">
                        <img
                          src={previewBc}
                          alt={`Barcode ${previewItem.code}`}
                          className="max-h-16 w-auto max-w-full object-contain"
                        />
                        <span className="text-xs font-mono font-bold text-slate-900 tracking-wider mt-1">
                          {previewItem.code}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-6 text-center text-xs text-slate-500">
                  Pilih minimal 1 item di sebelah kiri untuk melihat pratinjau.
                </div>
              )}
            </div>

            {/* Unified Print Queue */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Barcode className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    Antrean Cetak ({expandedLabels.length} label)
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {expandedLabels.length > 0
                      ? `Perkiraan ${estimatedPages} lembar A4 (${presetMeta.perPage} label/lembar)`
                      : 'Centang item dari tab mana saja (bisa campur Part, Area, Spesifik Part NG, dll.)'}
                  </p>
                </div>
                {queuedEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setQueue({})}
                    className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline shrink-0"
                  >
                    Kosongkan
                  </button>
                )}
              </div>

              {queuedEntries.length > 0 && (
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-lg">
                  {queuedEntries.map(({ item, copies }) => (
                    <div
                      key={item.uid}
                      className="px-2.5 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900 dark:text-white truncate">
                            {item.code}
                          </span>
                          <span className="text-[9px] uppercase font-semibold px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                            {item.categoryLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.title}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setItemCopies(item.uid, -1)}
                          className="w-6 h-6 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center font-mono text-xs font-bold text-slate-900 dark:text-white">
                          {copies}
                        </span>
                        <button
                          type="button"
                          onClick={() => setItemCopies(item.uid, 1)}
                          className="w-6 h-6 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleItem(item)}
                          title="Hapus dari antrean"
                          className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>

      {/* Dedicated Crisp A4 Print Sheet (ONLY visible during window.print()) */}
      <div className="barcode-print-sheet hidden print:block bg-white text-black">
        {printPages.map((pageItems, pIdx) => (
          <div
            key={pIdx}
            className="print-a4-page"
            style={{
              pageBreakAfter: pIdx < printPages.length - 1 ? 'always' : 'auto',
            }}
          >
            <div className="flex items-center justify-between border-b-2 border-teal-700 pb-1.5 mb-3">
              <span className="text-xs font-bold text-teal-800">
                SYSTEM-QGATE &middot; BARCODE &amp; QR CODE DATA MASTER ({plant})
              </span>
              <span className="text-[10px] font-mono text-slate-600">
                {presetMeta.name} &middot; Hal {pIdx + 1}/{printPages.length}
              </span>
            </div>

            <div
              className="grid gap-2.5"
              style={{
                gridTemplateColumns: `repeat(${presetMeta.cols}, minmax(0, 1fr))`,
              }}
            >
              {pageItems.map((item, idx) => {
                const asset = renderedMap[item.code];
                return (
                  <div
                    key={`${item.uid}-${idx}`}
                    className={`rounded-md bg-white p-2 flex flex-col justify-between break-inside-avoid ${
                      showCutGuides
                        ? 'border border-dashed border-slate-400'
                        : 'border border-slate-300'
                    }`}
                    style={{
                      height:
                        preset === 'large_3'
                          ? '81mm'
                          : preset === 'standard_8'
                            ? '62mm'
                            : '41mm',
                    }}
                  >
                    <div className="border-b border-slate-200 pb-1">
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="barcode-badge-ink text-[8px] font-bold px-1.5 py-0.5 rounded uppercase"
                          style={{
                            backgroundColor: `rgb(${item.badgeColor.join(',')})`,
                            color: '#ffffff',
                            WebkitPrintColorAdjust: 'exact',
                            printColorAdjust: 'exact',
                          }}
                        >
                          {item.categoryLabel}
                        </span>
                        {item.plant && (
                          <span className="text-[8px] font-mono font-bold text-slate-700">
                            {item.plant}
                          </span>
                        )}
                      </div>
                      <p
                        className={`font-bold text-slate-900 truncate mt-0.5 ${
                          preset === 'compact_18' ? 'text-[9px]' : 'text-[11px]'
                        }`}
                      >
                        {item.title}
                      </p>
                      {preset !== 'compact_18' && item.subtitle && (
                        <p className="text-[8.5px] text-slate-600 truncate">{item.subtitle}</p>
                      )}
                    </div>

                    <div
                      className={`flex-1 flex items-center justify-center pt-1 overflow-hidden ${
                        preset === 'compact_18' && codeMode === 'both'
                          ? 'flex-col gap-0.5'
                          : 'gap-2'
                      }`}
                    >
                      {(codeMode === 'both' || codeMode === 'qr') && asset?.qr && (
                        <img
                          src={asset.qr}
                          alt={item.code}
                          style={{
                            width:
                              preset === 'large_3'
                                ? '42mm'
                                : preset === 'standard_8'
                                  ? '27mm'
                                  : codeMode === 'both'
                                    ? '13.5mm'
                                    : '21mm',
                            height:
                              preset === 'large_3'
                                ? '42mm'
                                : preset === 'standard_8'
                                  ? '27mm'
                                  : codeMode === 'both'
                                    ? '13.5mm'
                                    : '21mm',
                          }}
                          className="object-contain shrink-0"
                        />
                      )}
                      {(codeMode === 'both' || codeMode === 'barcode') && asset?.bc && (
                        <div className="flex-1 min-w-0 w-full flex flex-col items-center justify-center">
                          <img
                            src={asset.bc}
                            alt={item.code}
                            style={{
                              maxHeight:
                                preset === 'large_3'
                                  ? '30mm'
                                  : preset === 'standard_8'
                                    ? '21mm'
                                    : codeMode === 'both'
                                      ? '10.5mm'
                                      : '15mm',
                            }}
                            className="w-full object-contain"
                          />
                          <span
                            className={`font-mono font-bold text-black mt-0.5 ${
                              preset === 'compact_18' ? 'text-[7.5px]' : 'text-[10px]'
                            }`}
                          >
                            {item.code}
                          </span>
                        </div>
                      )}
                      {codeMode === 'qr' && (
                        <span
                          className={`font-mono font-bold text-black ${
                            preset === 'compact_18' ? 'text-[9px]' : 'text-xs'
                          }`}
                        >
                          {item.code}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </>
  );
};
