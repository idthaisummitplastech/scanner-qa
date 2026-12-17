import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  ImagePlus,
  Loader2,
  QrCode,
  Search,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { apiRequest, buildClientHeaders, resolveApiUrl } from '../utils/api';
import {
  formatPhotoSizeKb,
  MAX_INSPECTION_PHOTOS_PER_LINE,
  prepareInspectionPhoto,
} from '../utils/imageUpload';
import { QrBarcodeScannerModal } from './QrBarcodeScannerModal';
import { hapticSuccess, hapticTap } from '../utils/haptics';

export interface TemporaryActionBatchContext {
  id: number;
  receipt_code: string;
  plant?: 'KIIC' | 'GIIC' | 'CUSTOMER';
  working_date: string;
  working_area_id?: number;
  working_area_name: string;
  part_summary?: string;
}

interface TempActionPhoto {
  id: number;
  photo_order: number;
  original_name: string;
  mime_type: string;
  file_size: number;
}

interface TempActionRecord {
  id: number;
  batch_id: number;
  plant: string;
  working_area_id: number | null;
  area_name: string;
  part_variant_id: number | null;
  part_number: string;
  part_name: string;
  model: string;
  total_ok: number;
  total_ng: number;
  total_repair_ok: number;
  remark: string;
  created_by: number;
  created_by_name: string;
  created_at: string;
  photos: TempActionPhoto[];
}

interface AreaOption {
  id: number;
  code: string;
  name: string;
  plant?: string;
}

interface PartOption {
  id: number;
  part_number: string;
  part_name: string;
  model: string;
  barcode?: string;
  plant?: string;
}

interface TemporaryActionModalProps {
  batch: TemporaryActionBatchContext | null;
  onClose: () => void;
  onSaved?: (batchId: number, newCount: number) => void;
}

const TempActionPhotoThumb: React.FC<{
  photoId: number;
  name: string;
  onPreview: (src: string, title: string) => void;
}> = ({ photoId, name, onPreview }) => {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let url = '';
    const load = async () => {
      try {
        const res = await fetch(resolveApiUrl(`/reoccurrence/temp-action-photos/${photoId}`), {
          headers: buildClientHeaders(),
        });
        if (!res.ok) return;
        const blob = await res.blob();
        url = URL.createObjectURL(blob);
        if (alive) setSrc(url);
      } catch {
        // ignore
      }
    };
    void load();
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [photoId]);

  if (!src) {
    return (
      <span className="w-12 h-12 rounded-lg bg-slate-200 dark:bg-slate-800 inline-flex items-center justify-center text-slate-400">
        <Camera className="w-4 h-4" />
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onPreview(src, name)}
      className="w-12 h-12 rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 hover:ring-2 hover:ring-teal-500 transition cursor-pointer shrink-0"
      title={`Perbesar ${name}`}
    >
      <img src={src} alt={name} className="w-full h-full object-cover" />
    </button>
  );
};

export const TemporaryActionModal: React.FC<TemporaryActionModalProps> = ({
  batch,
  onClose,
  onSaved,
}) => {
  const prefersReduced = useReducedMotion();

  const [records, setRecords] = useState<TempActionRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);

  const [areas, setAreas] = useState<AreaOption[]>([]);
  const [areaSearch, setAreaSearch] = useState('');
  const [workingAreaId, setWorkingAreaId] = useState<string>('');
  const [areaName, setAreaName] = useState('');

  const [partQuery, setPartQuery] = useState('');
  const [partSuggestions, setPartSuggestions] = useState<PartOption[]>([]);
  const [searchingParts, setSearchingParts] = useState(false);
  const [partVariantId, setPartVariantId] = useState<number | null>(null);
  const [partNumber, setPartNumber] = useState('');
  const [partName, setPartName] = useState('');
  const [model, setModel] = useState('');

  const [totalOk, setTotalOk] = useState<string>('0');
  const [totalNg, setTotalNg] = useState<string>('0');
  const [totalRepairOk, setTotalRepairOk] = useState<string>('0');
  const [remark, setRemark] = useState('');

  const [photos, setPhotos] = useState<Array<{ file: File; previewUrl: string }>>([]);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [scanTarget, setScanTarget] = useState<'area' | 'part' | null>(null);
  const [scanStatus, setScanStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const resetForm = useCallback(
    (b: TemporaryActionBatchContext | null) => {
      setWorkingAreaId(b?.working_area_id ? String(b.working_area_id) : '');
      setAreaName(b?.working_area_name || '');
      setAreaSearch('');
      setPartQuery('');
      setPartSuggestions([]);
      setPartVariantId(null);
      setPartNumber('');
      setPartName('');
      setModel('');
      setTotalOk('0');
      setTotalNg('0');
      setTotalRepairOk('0');
      setRemark('');
      setPhotos((prev) => {
        prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        return [];
      });
      setError('');
      setSuccessMsg('');
    },
    []
  );

  const loadRecords = useCallback(async (batchId: number) => {
    setLoadingRecords(true);
    try {
      const res = await apiRequest<{ items: TempActionRecord[] }>(
        `/reoccurrence/temporary-actions/${batchId}`
      );
      setRecords(res.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat Temporary Action.');
    } finally {
      setLoadingRecords(false);
    }
  }, []);

  // Load existing actions & working areas when modal opens
  useEffect(() => {
    if (!batch) return;
    resetForm(batch);
    void loadRecords(batch.id);

    let alive = true;
    const loadAreas = async () => {
      try {
        const plantQs = batch.plant ? `?plant=${encodeURIComponent(batch.plant)}` : '';
        const res = await apiRequest<{ working_areas?: AreaOption[] }>(
          `/irq/options${plantQs}`
        );
        if (alive && Array.isArray(res.working_areas)) {
          setAreas(res.working_areas);
        }
      } catch {
        // ignore optional area prefetch error
      }
    };
    void loadAreas();

    return () => {
      alive = false;
    };
  }, [batch, loadRecords, resetForm]);

  // Debounced Part Master search
  useEffect(() => {
    if (!batch) return;
    const q = partQuery.trim();
    if (q.length < 2) {
      setPartSuggestions([]);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(async () => {
      setSearchingParts(true);
      try {
        const qs = new URLSearchParams({ q, limit: '15' });
        if (batch.plant) qs.set('plant', batch.plant);
        const res = await apiRequest<{ items?: PartOption[] }>(
          `/irq/parts/search?${qs.toString()}`
        );
        if (alive) setPartSuggestions(res.items || []);
      } catch {
        if (alive) setPartSuggestions([]);
      } finally {
        if (alive) setSearchingParts(false);
      }
    }, 220);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [partQuery, batch]);

  // Escape key close
  useEffect(() => {
    if (!batch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightbox) setLightbox(null);
        else if (scanTarget) setScanTarget(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [batch, lightbox, scanTarget, onClose]);

  const filteredAreas = useMemo(() => {
    const q = areaSearch.trim().toLowerCase();
    if (!q) return areas;
    return areas.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.code || '').toLowerCase().includes(q)
    );
  }, [areas, areaSearch]);

  const applyScannedCode = useCallback(
    async (rawCode: string, mode: 'area' | 'part') => {
      const code = rawCode.trim();
      if (!code || !batch) return;
      const lower = code.toLowerCase();

      if (mode === 'area') {
        const matched = areas.find(
          (a) =>
            (a.code || '').trim().toLowerCase() === lower ||
            a.name.trim().toLowerCase() === lower ||
            a.name.trim().toLowerCase().includes(lower)
        );
        if (matched) {
          setWorkingAreaId(String(matched.id));
          setAreaName(matched.name);
          setScanStatus({ type: 'ok', text: `Area terpilih: ${matched.name}` });
          hapticSuccess();
          window.setTimeout(() => setScanTarget(null), 500);
        } else {
          setAreaName(code);
          setWorkingAreaId('');
          setScanStatus({ type: 'ok', text: `Kode area diisi: ${code}` });
          window.setTimeout(() => setScanTarget(null), 500);
        }
        return;
      }

      // mode === 'part'
      try {
        const qs = new URLSearchParams({ q: code, limit: '5' });
        if (batch.plant) qs.set('plant', batch.plant);
        const res = await apiRequest<{ items?: PartOption[] }>(
          `/irq/parts/search?${qs.toString()}`
        );
        const found = (res.items || []).find(
          (p) =>
            p.part_number.trim().toLowerCase() === lower ||
            (p.barcode || '').trim().toLowerCase() === lower
        ) || (res.items || [])[0];

        if (found) {
          setPartVariantId(found.id);
          setPartNumber(found.part_number);
          setPartName(found.part_name || '');
          setModel(found.model || '');
          setPartQuery('');
          setPartSuggestions([]);
          setScanStatus({
            type: 'ok',
            text: `Part ditemukan: ${found.part_number} (${found.part_name})`,
          });
          hapticSuccess();
          window.setTimeout(() => setScanTarget(null), 500);
        } else {
          setPartNumber(code);
          setPartVariantId(null);
          setScanStatus({
            type: 'err',
            text: `Part "${code}" tidak ada di master — diisikan ke Part Number.`,
          });
        }
      } catch {
        setPartNumber(code);
        setScanStatus({ type: 'ok', text: `Part Number diisi: ${code}` });
      }
    },
    [areas, batch]
  );

  // Listen to Honeywell EDA52 hardware scanner while modal is open
  useEffect(() => {
    if (!batch) return;
    const onHwScan = (ev: Event) => {
      const code = (ev as CustomEvent<{ code?: string }>).detail?.code;
      if (!code) return;
      const mode = scanTarget || 'part';
      void applyScannedCode(code, mode);
    };
    window.addEventListener('qgate:hardware-scan', onHwScan);
    return () => window.removeEventListener('qgate:hardware-scan', onHwScan);
  }, [batch, scanTarget, applyScannedCode]);

  const handlePhotoFiles = async (fileList: FileList | null) => {
    if (!fileList || !fileList.length) return;
    setError('');
    const remaining = MAX_INSPECTION_PHOTOS_PER_LINE - photos.length;
    if (remaining <= 0) {
      setError(`Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto per Temporary Action.`);
      return;
    }

    const picked = Array.from(fileList).slice(0, remaining);
    const added: Array<{ file: File; previewUrl: string }> = [];
    for (const rawFile of picked) {
      try {
        const prepared = await prepareInspectionPhoto(rawFile);
        added.push({ file: prepared, previewUrl: URL.createObjectURL(prepared) });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memproses foto.');
      }
    }
    if (added.length > 0) {
      setPhotos((prev) => [...prev, ...added]);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removePhoto = (idx: number) => {
    setPhotos((prev) => {
      const target = prev[idx];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batch || submitting) return;
    setError('');
    setSuccessMsg('');

    const finalAreaName = areaName.trim();
    const finalPartNum = partNumber.trim();
    if (!finalAreaName) {
      setError('Area wajib dipilih atau diisi.');
      return;
    }
    if (!finalPartNum) {
      setError('Part Number wajib dipilih atau di-scan.');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      if (workingAreaId) fd.append('working_area_id', workingAreaId);
      fd.append('area_name', finalAreaName);
      if (partVariantId) fd.append('part_variant_id', String(partVariantId));
      fd.append('part_number', finalPartNum);
      fd.append('part_name', partName.trim());
      fd.append('model', model.trim());
      fd.append('total_ok', String(Math.max(0, parseInt(totalOk, 10) || 0)));
      fd.append('total_ng', String(Math.max(0, parseInt(totalNg, 10) || 0)));
      fd.append('total_repair_ok', String(Math.max(0, parseInt(totalRepairOk, 10) || 0)));
      fd.append('remark', remark.trim());
      photos.forEach((p) => fd.append('photos', p.file, p.file.name));

      const res = await fetch(resolveApiUrl(`/reoccurrence/temporary-actions/${batch.id}`), {
        method: 'POST',
        headers: buildClientHeaders(),
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.message || 'Gagal menyimpan Temporary Action.');
      }

      hapticSuccess();
      setSuccessMsg('Temporary Action berhasil disimpan tanpa mengubah data asli Operator.');
      setPartQuery('');
      setPartVariantId(null);
      setPartNumber('');
      setPartName('');
      setModel('');
      setTotalOk('0');
      setTotalNg('0');
      setTotalRepairOk('0');
      setRemark('');
      setPhotos((prev) => {
        prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        return [];
      });

      const refreshed = await apiRequest<{ items: TempActionRecord[] }>(
        `/reoccurrence/temporary-actions/${batch.id}`
      );
      setRecords(refreshed.items || []);
      onSaved?.(batch.id, (refreshed.items || []).length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan Temporary Action.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRecord = async (actionId: number) => {
    if (!batch || deletingId !== null) return;
    setDeletingId(actionId);
    setError('');
    try {
      await apiRequest(`/reoccurrence/temporary-actions/${actionId}`, { method: 'DELETE' });
      const next = records.filter((r) => r.id !== actionId);
      setRecords(next);
      onSaved?.(batch.id, next.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus Temporary Action.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <AnimatePresence>
      {batch && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Temporary Action"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
          />

          <motion.aside
            initial={prefersReduced ? false : { x: '100%' }}
            animate={{ x: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { x: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            className="relative z-10 w-full max-w-2xl h-full glass-modal shadow-2xl flex flex-col"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-extrabold uppercase">
                    <ClipboardCheck className="w-3 h-3" />
                    Temporary Action
                  </span>
                  <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-300">
                    {batch.receipt_code}
                  </span>
                </div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white mt-1">
                  Tindakan Sementara &amp; Sortir (Mandiri)
                </h2>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {batch.plant || 'KIIC'} &middot; {batch.working_date} &middot; {batch.working_area_name}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup Temporary Action"
                className="p-2 rounded-xl neu-pill text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div
              className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 overscroll-contain"
              data-lenis-prevent
            >
              {/* Standalone guarantee notice */}
              <div className="rounded-xl border border-teal-500/30 bg-teal-50/80 dark:bg-teal-950/30 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-teal-900 dark:text-teal-200">
                <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                <span>
                  Input <strong>Temporary Action</strong> tersimpan terpisah dan{' '}
                  <strong>tidak akan mengubah data asli Operator</strong>. Seluruh aksi otomatis
                  tampil di Dashboard Inspeksi beserta nama PIC pengisinya.
                </span>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {successMsg && (
                <div className="rounded-xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {/* New Temporary Action Form */}
              <form
                onSubmit={handleSubmit}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/75 p-4 space-y-4"
              >
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Tambah Temporary Action Baru
                </h3>

                {/* Area (Select Search + Scan Barcode) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Area *
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setScanStatus(null);
                        setScanTarget('area');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      Scan Barcode Area
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={areaSearch}
                        onChange={(e) => setAreaSearch(e.target.value)}
                        placeholder="Filter daftar area..."
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                    <select
                      value={workingAreaId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setWorkingAreaId(val);
                        const found = areas.find((a) => String(a.id) === val);
                        if (found) setAreaName(found.name);
                      }}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      <option value="">-- Pilih Area Kerja --</option>
                      {filteredAreas.map((a) => (
                        <option key={a.id} value={String(a.id)}>
                          {a.name} {a.code ? `(${a.code})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={areaName}
                    onChange={(e) => setAreaName(e.target.value)}
                    placeholder="Nama area terpilih / ketik manual..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                    required
                  />
                </div>

                {/* Part Search + Scan Barcode */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Cari / Scan Part (Otomatis isi Part Number, Part Name &amp; Model) *
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setScanStatus(null);
                        setScanTarget('part');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      Scan Barcode Part
                    </button>
                  </div>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={partQuery}
                      onChange={(e) => setPartQuery(e.target.value)}
                      placeholder="Ketik Part Number, Part Name, atau Model untuk mencari di Master..."
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-8 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    {searchingParts && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500 absolute right-2.5 top-1/2 -translate-y-1/2" />
                    )}
                    {partSuggestions.length > 0 && (
                      <div className="absolute z-20 left-0 right-0 mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl divide-y divide-slate-100 dark:divide-slate-800">
                        {partSuggestions.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setPartVariantId(p.id);
                              setPartNumber(p.part_number);
                              setPartName(p.part_name || '');
                              setModel(p.model || '');
                              setPartQuery('');
                              setPartSuggestions([]);
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition cursor-pointer"
                          >
                            <div className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                              {p.part_number}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400">
                              {p.part_name} {p.model ? `• Model: ${p.model}` : ''}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Part Number *
                      </label>
                      <input
                        type="text"
                        value={partNumber}
                        onChange={(e) => setPartNumber(e.target.value)}
                        placeholder="Part Number"
                        required
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Part Name
                      </label>
                      <input
                        type="text"
                        value={partName}
                        onChange={(e) => setPartName(e.target.value)}
                        placeholder="Nama Part"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Model
                      </label>
                      <input
                        type="text"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        placeholder="Model kendaraan"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Numeric Totals */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-emerald-700 dark:text-emerald-400 mb-1">
                      Total OK
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={totalOk}
                      onChange={(e) => setTotalOk(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-rose-700 dark:text-rose-400 mb-1">
                      Total NG
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={totalNg}
                      onChange={(e) => setTotalNg(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-sky-700 dark:text-sky-400 mb-1">
                      Total OK Repair
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={totalRepairOk}
                      onChange={(e) => setTotalRepairOk(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>

                {/* Attachment Foto (Max 3, <= 1 MB each) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Attachment Foto ({photos.length}/{MAX_INSPECTION_PHOTOS_PER_LINE} &middot; maks 1 MB/foto)
                    </label>
                    {photos.length < MAX_INSPECTION_PHOTOS_PER_LINE && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 text-xs font-bold text-teal-700 dark:text-teal-300 border border-slate-300 dark:border-slate-700 cursor-pointer"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        Tambah / Ambil Foto
                      </button>
                    )}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => void handlePhotoFiles(e.target.files)}
                      className="hidden"
                    />
                  </div>
                  {photos.length > 0 && (
                    <div className="flex flex-wrap gap-2.5">
                      {photos.map((ph, idx) => (
                        <div
                          key={ph.previewUrl}
                          className="relative w-20 h-20 rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 group"
                        >
                          <img
                            src={ph.previewUrl}
                            alt={ph.file.name}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-0 inset-x-0 bg-black/65 text-white text-[9px] font-mono text-center py-0.5">
                            {formatPhotoSizeKb(ph.file.size)}
                          </span>
                          <button
                            type="button"
                            onClick={() => removePhoto(idx)}
                            aria-label="Hapus foto"
                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Remark */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Remark
                  </label>
                  <textarea
                    rows={2}
                    value={remark}
                    onChange={(e) => setRemark(e.target.value)}
                    placeholder="Catatan hasil sortir / tindakan sementara yang dilakukan..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="neu-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ClipboardCheck className="w-3.5 h-3.5" />
                    )}
                    <span>{submitting ? 'Menyimpan...' : 'Simpan Temporary Action'}</span>
                  </button>
                </div>
              </form>

              {/* Existing Temporary Actions on this Batch */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  Riwayat Temporary Action pada Batch Ini ({records.length})
                </h3>
                {loadingRecords ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Memuat data...
                  </div>
                ) : records.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    Belum ada Temporary Action yang dicatat untuk batch ini.
                  </p>
                ) : (
                  records.map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-extrabold text-slate-900 dark:text-white">
                              {rec.part_number}
                            </span>
                            <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                              {rec.part_name} {rec.model ? `(${rec.model})` : ''}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 mt-0.5">
                            <span>Area: {rec.area_name}</span>
                            <span>&middot;</span>
                            <span className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300 font-semibold">
                              <UserIcon className="w-3 h-3" />
                              {rec.created_by_name}
                            </span>
                            <span>&middot;</span>
                            <span>{new Date(rec.created_at).toLocaleString('id-ID')}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={deletingId === rec.id}
                          onClick={() => void handleDeleteRecord(rec.id)}
                          title="Hapus Temporary Action ini"
                          className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer shrink-0"
                        >
                          {deletingId === rec.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center text-xs">
                        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 py-1">
                          <span className="text-[10px] text-slate-500 block">OK</span>
                          <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                            {rec.total_ok}
                          </strong>
                        </div>
                        <div className="rounded-lg bg-rose-50 dark:bg-rose-950/30 py-1">
                          <span className="text-[10px] text-slate-500 block">NG</span>
                          <strong className="font-mono text-rose-700 dark:text-rose-400">
                            {rec.total_ng}
                          </strong>
                        </div>
                        <div className="rounded-lg bg-sky-50 dark:bg-sky-950/30 py-1">
                          <span className="text-[10px] text-slate-500 block">Repair OK</span>
                          <strong className="font-mono text-sky-700 dark:text-sky-400">
                            {rec.total_repair_ok}
                          </strong>
                        </div>
                      </div>

                      {rec.remark && (
                        <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/60 rounded-lg px-2.5 py-1.5">
                          <strong>Remark:</strong> {rec.remark}
                        </p>
                      )}

                      {rec.photos && rec.photos.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {rec.photos.map((ph) => (
                            <TempActionPhotoThumb
                              key={ph.id}
                              photoId={ph.id}
                              name={ph.original_name}
                              onPreview={(src, title) => setLightbox({ src, title })}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </motion.aside>

          {/* Barcode Scanner Modal for Area / Part */}
          <QrBarcodeScannerModal
            isOpen={scanTarget !== null}
            title={scanTarget === 'area' ? 'Scan Barcode Area Kerja' : 'Scan Barcode Part'}
            subtitle={
              scanTarget === 'area'
                ? 'Arahkan kamera atau laser Honeywell ke barcode Area Kerja.'
                : 'Arahkan kamera atau laser Honeywell ke barcode Part Number.'
            }
            continuous={false}
            statusMessage={scanStatus}
            onScan={(code) => {
              if (scanTarget) void applyScannedCode(code, scanTarget);
            }}
            onClose={() => setScanTarget(null)}
          />

          {/* Photo Lightbox */}
          {lightbox && (
            <div
              className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80"
              onClick={() => setLightbox(null)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="max-w-2xl w-full rounded-2xl overflow-hidden bg-slate-950 border border-slate-700"
              >
                <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
                  <span className="text-xs font-bold text-white truncate">{lightbox.title}</span>
                  <button
                    type="button"
                    onClick={() => setLightbox(null)}
                    className="p-1 text-slate-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-3 bg-black flex justify-center">
                  <img
                    src={lightbox.src}
                    alt={lightbox.title}
                    className="max-h-[75vh] object-contain rounded"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </AnimatePresence>
  );
};
