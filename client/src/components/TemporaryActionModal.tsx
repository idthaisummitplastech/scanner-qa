import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  ImagePlus,
  Loader2,
  Plus,
  QrCode,
  Search,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { apiRequest, buildClientHeaders, resolveApiUrl } from '../utils/api';
import { generateUuid } from '../utils/browser';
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
  part_name?: string;
  material_description?: string;
  model?: string;
  barcode?: string;
  plant?: string;
}

interface TempActionPartDraft {
  localKey: string;
  partQuery: string;
  partSuggestions: PartOption[];
  searchingParts: boolean;
  partVariantId: number | null;
  partNumber: string;
  partName: string;
  model: string;
  totalOk: string;
  totalNg: string;
  totalRepairOk: string;
  remark: string;
  photos: Array<{ file: File; previewUrl: string }>;
}

const MAX_TEMP_ACTION_PARTS = 30;

function createBlankTempPart(): TempActionPartDraft {
  return {
    localKey: generateUuid(),
    partQuery: '',
    partSuggestions: [],
    searchingParts: false,
    partVariantId: null,
    partNumber: '',
    partName: '',
    model: '',
    totalOk: '0',
    totalNg: '0',
    totalRepairOk: '0',
    remark: '',
    photos: [],
  };
}

function resolvePartDisplayName(p: PartOption): string {
  return (p.part_name || p.material_description || '').trim();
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

  const [parts, setParts] = useState<TempActionPartDraft[]>([createBlankTempPart()]);
  const [activePartIndex, setActivePartIndex] = useState<number>(0);

  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [scanTarget, setScanTarget] = useState<{ mode: 'area' } | { mode: 'part'; index: number } | null>(null);
  const [scanStatus, setScanStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);

  const searchTimersRef = useRef<Record<string, number>>({});
  const partsRef = useRef<TempActionPartDraft[]>(parts);
  partsRef.current = parts;

  const revokeAllDraftPhotos = useCallback((list: TempActionPartDraft[]) => {
    for (const p of list) {
      for (const ph of p.photos) {
        URL.revokeObjectURL(ph.previewUrl);
      }
    }
  }, []);

  const resetForm = useCallback(
    (b: TemporaryActionBatchContext | null) => {
      setWorkingAreaId(b?.working_area_id ? String(b.working_area_id) : '');
      setAreaName(b?.working_area_name || '');
      setAreaSearch('');
      setParts((prev) => {
        revokeAllDraftPhotos(prev);
        return [createBlankTempPart()];
      });
      setActivePartIndex(0);
      setError('');
      setSuccessMsg('');
    },
    [revokeAllDraftPhotos]
  );

  const updatePart = useCallback(
    (index: number, updater: (prev: TempActionPartDraft) => TempActionPartDraft) => {
      setParts((prev) => prev.map((item, idx) => (idx === index ? updater(item) : item)));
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
      Object.values(searchTimersRef.current).forEach((id) => window.clearTimeout(id));
      searchTimersRef.current = {};
    };
  }, [batch, loadRecords, resetForm]);

  const handlePartQueryChange = useCallback(
    (index: number, localKey: string, nextQuery: string) => {
      updatePart(index, (prev) => ({
        ...prev,
        partQuery: nextQuery,
        ...(nextQuery.trim().length < 2 ? { partSuggestions: [], searchingParts: false } : {}),
      }));

      if (searchTimersRef.current[localKey]) {
        window.clearTimeout(searchTimersRef.current[localKey]);
        delete searchTimersRef.current[localKey];
      }

      const q = nextQuery.trim();
      if (!batch || q.length < 2) return;

      searchTimersRef.current[localKey] = window.setTimeout(async () => {
        setParts((prev) =>
          prev.map((item) =>
            item.localKey === localKey ? { ...item, searchingParts: true } : item
          )
        );
        try {
          const qs = new URLSearchParams({ q, limit: '15' });
          if (batch.plant) qs.set('plant', batch.plant);
          const res = await apiRequest<{ items?: PartOption[] }>(
            `/irq/parts/search?${qs.toString()}`
          );
          setParts((prev) =>
            prev.map((item) =>
              item.localKey === localKey
                ? { ...item, partSuggestions: res.items || [], searchingParts: false }
                : item
            )
          );
        } catch {
          setParts((prev) =>
            prev.map((item) =>
              item.localKey === localKey
                ? { ...item, partSuggestions: [], searchingParts: false }
                : item
            )
          );
        }
      }, 220);
    },
    [batch, updatePart]
  );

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
    async (rawCode: string, target: { mode: 'area' } | { mode: 'part'; index: number }) => {
      const code = rawCode.trim();
      if (!code || !batch) return;
      const lower = code.toLowerCase();

      if (target.mode === 'area') {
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

      const targetIndex = Math.min(Math.max(0, target.index), Math.max(0, partsRef.current.length - 1));
      try {
        const qs = new URLSearchParams({ q: code, limit: '5' });
        if (batch.plant) qs.set('plant', batch.plant);
        const res = await apiRequest<{ items?: PartOption[] }>(
          `/irq/parts/search?${qs.toString()}`
        );
        const found =
          (res.items || []).find(
            (p) =>
              p.part_number.trim().toLowerCase() === lower ||
              (p.barcode || '').trim().toLowerCase() === lower
          ) || (res.items || [])[0];

        if (found) {
          const displayName = resolvePartDisplayName(found);
          updatePart(targetIndex, (prev) => ({
            ...prev,
            partVariantId: found.id,
            partNumber: found.part_number,
            partName: displayName,
            model: found.model || '',
            partQuery: '',
            partSuggestions: [],
          }));
          setScanStatus({
            type: 'ok',
            text: `Part #${targetIndex + 1} ditemukan: ${found.part_number}${displayName ? ` (${displayName})` : ''}`,
          });
          hapticSuccess();
          window.setTimeout(() => setScanTarget(null), 500);
        } else {
          updatePart(targetIndex, (prev) => ({
            ...prev,
            partNumber: code,
            partVariantId: null,
          }));
          setScanStatus({
            type: 'err',
            text: `Part "${code}" tidak ada di master, diisikan ke Part #${targetIndex + 1}.`,
          });
        }
      } catch {
        updatePart(targetIndex, (prev) => ({
          ...prev,
          partNumber: code,
          partVariantId: null,
        }));
        setScanStatus({ type: 'ok', text: `Part #${targetIndex + 1} diisi: ${code}` });
      }
    },
    [areas, batch, updatePart]
  );

  // Listen to Honeywell EDA52 hardware scanner while modal is open
  useEffect(() => {
    if (!batch) return;
    const onHwScan = (ev: Event) => {
      const code = (ev as CustomEvent<{ code?: string }>).detail?.code;
      if (!code) return;
      if (scanTarget) {
        void applyScannedCode(code, scanTarget);
        return;
      }
      const emptyIdx = partsRef.current.findIndex((p) => !p.partNumber.trim());
      const idx = emptyIdx >= 0 ? emptyIdx : activePartIndex;
      void applyScannedCode(code, { mode: 'part', index: idx });
    };
    window.addEventListener('qgate:hardware-scan', onHwScan);
    return () => window.removeEventListener('qgate:hardware-scan', onHwScan);
  }, [batch, scanTarget, activePartIndex, applyScannedCode]);

  const handlePhotoFiles = async (partIndex: number, fileList: FileList | null) => {
    if (!fileList || !fileList.length) return;
    setError('');
    const current = partsRef.current[partIndex];
    if (!current) return;
    const remaining = MAX_INSPECTION_PHOTOS_PER_LINE - current.photos.length;
    if (remaining <= 0) {
      setError(`Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto untuk Part #${partIndex + 1}.`);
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
      updatePart(partIndex, (prev) => ({
        ...prev,
        photos: [...prev.photos, ...added],
      }));
    }
  };

  const removePhoto = (partIndex: number, photoIdx: number) => {
    updatePart(partIndex, (prev) => {
      const target = prev.photos[photoIdx];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return {
        ...prev,
        photos: prev.photos.filter((_, i) => i !== photoIdx),
      };
    });
  };

  const addPartCard = () => {
    if (parts.length >= MAX_TEMP_ACTION_PARTS) {
      setError(`Maksimal ${MAX_TEMP_ACTION_PARTS} part dalam satu kali simpan.`);
      return;
    }
    hapticTap();
    setParts((prev) => [...prev, createBlankTempPart()]);
    setActivePartIndex(parts.length);
  };

  const removePartCard = (index: number) => {
    if (parts.length <= 1) return;
    hapticTap();
    setParts((prev) => {
      const target = prev[index];
      if (target) {
        for (const ph of target.photos) URL.revokeObjectURL(ph.previewUrl);
      }
      return prev.filter((_, idx) => idx !== index);
    });
    setActivePartIndex((prev) => Math.max(0, Math.min(prev, parts.length - 2)));
  };

  const totalsSummary = useMemo(
    () =>
      parts.reduce(
        (acc, p) => ({
          ok: acc.ok + Math.max(0, parseInt(p.totalOk, 10) || 0),
          ng: acc.ng + Math.max(0, parseInt(p.totalNg, 10) || 0),
          repair: acc.repair + Math.max(0, parseInt(p.totalRepairOk, 10) || 0),
        }),
        { ok: 0, ng: 0, repair: 0 }
      ),
    [parts]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batch || submitting) return;
    setError('');
    setSuccessMsg('');

    const finalAreaName = areaName.trim();
    if (!finalAreaName) {
      setError('Area wajib dipilih atau diisi.');
      return;
    }

    for (let i = 0; i < parts.length; i++) {
      if (!parts[i].partNumber.trim()) {
        setError(`Part #${i + 1}: Part Number wajib dipilih atau di-scan.`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const payloadObj = {
        working_area_id: workingAreaId ? Number(workingAreaId) : null,
        area_name: finalAreaName,
        items: parts.map((p) => ({
          part_variant_id: p.partVariantId,
          part_number: p.partNumber.trim(),
          part_name: p.partName.trim(),
          model: p.model.trim(),
          total_ok: Math.max(0, parseInt(p.totalOk, 10) || 0),
          total_ng: Math.max(0, parseInt(p.totalNg, 10) || 0),
          total_repair_ok: Math.max(0, parseInt(p.totalRepairOk, 10) || 0),
          remark: p.remark.trim(),
        })),
      };

      const fd = new FormData();
      fd.append('payload', JSON.stringify(payloadObj));
      parts.forEach((p, idx) => {
        p.photos.forEach((ph) => {
          fd.append(`part_photos_${idx}`, ph.file, ph.file.name);
        });
      });

      const res = await fetch(resolveApiUrl(`/reoccurrence/temporary-actions/${batch.id}`), {
        method: 'POST',
        headers: buildClientHeaders(),
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.message || 'Gagal menyimpan Temporary Action.');
      }

      const savedCount = Number(json?.count || parts.length);
      hapticSuccess();
      setSuccessMsg(
        `${savedCount} part Temporary Action tersimpan. Area tetap dipilih agar Anda bisa langsung menambah part lain.`
      );
      setParts((prev) => {
        revokeAllDraftPhotos(prev);
        return [createBlankTempPart()];
      });
      setActivePartIndex(0);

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
                  <strong>tidak akan mengubah data asli Operator</strong>. Anda bisa memasukkan{' '}
                  <strong>banyak part sekaligus</strong> pada Area yang sama.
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

              {/* New Temporary Action Multi-Part Form */}
              <form
                onSubmit={handleSubmit}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-slate-900/75 p-4 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Tambah Temporary Action ({parts.length} Part)
                  </h3>
                  <button
                    type="button"
                    onClick={addPartCard}
                    disabled={parts.length >= MAX_TEMP_ACTION_PARTS}
                    className="inline-flex items-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 px-3 py-1.5 text-xs font-bold text-white transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Part
                  </button>
                </div>

                {/* Shared Area (Select Search + Scan Barcode) */}
                <div className="space-y-1.5 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Area Kerja (berlaku untuk semua part di bawah) *
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setScanStatus(null);
                        setScanTarget({ mode: 'area' });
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
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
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

                {/* Multi-Part Cards */}
                <div className="space-y-4">
                  {parts.map((part, idx) => (
                    <div
                      key={part.localKey}
                      onFocus={() => setActivePartIndex(idx)}
                      className={`rounded-2xl border p-3.5 space-y-3 transition ${
                        activePartIndex === idx
                          ? 'border-teal-500/60 bg-slate-50/80 dark:bg-slate-950/60'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-slate-800">
                        <span className="text-xs font-extrabold text-teal-700 dark:text-teal-300">
                          Part #{idx + 1}
                          {part.partNumber ? ` · ${part.partNumber}` : ''}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              hapticTap();
                              setActivePartIndex(idx);
                              setScanStatus(null);
                              setScanTarget({ mode: 'part', index: idx });
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            Scan Part
                          </button>
                          {parts.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removePartCard(idx)}
                              aria-label={`Hapus Part #${idx + 1}`}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Hapus
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Part Search */}
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={part.partQuery}
                          onChange={(e) => handlePartQueryChange(idx, part.localKey, e.target.value)}
                          placeholder="Cari Part Number, Part Name, atau Model di Master..."
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-8 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                        {part.searchingParts && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500 absolute right-2.5 top-1/2 -translate-y-1/2" />
                        )}
                        {part.partSuggestions.length > 0 && (
                          <div className="absolute z-20 left-0 right-0 mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl divide-y divide-slate-100 dark:divide-slate-800">
                            {part.partSuggestions.map((p) => {
                              const displayName = resolvePartDisplayName(p);
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() =>
                                    updatePart(idx, (prev) => ({
                                      ...prev,
                                      partVariantId: p.id,
                                      partNumber: p.part_number,
                                      partName: displayName,
                                      model: p.model || '',
                                      partQuery: '',
                                      partSuggestions: [],
                                    }))
                                  }
                                  className="w-full text-left px-3 py-2 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition cursor-pointer"
                                >
                                  <div className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                                    {p.part_number}
                                  </div>
                                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                                    {displayName} {p.model ? `• Model: ${p.model}` : ''}
                                  </div>
                                </button>
                              );
                            })}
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
                            value={part.partNumber}
                            onChange={(e) =>
                              updatePart(idx, (prev) => ({
                                ...prev,
                                partNumber: e.target.value,
                                partVariantId: null,
                              }))
                            }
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
                            value={part.partName}
                            onChange={(e) =>
                              updatePart(idx, (prev) => ({ ...prev, partName: e.target.value }))
                            }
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
                            value={part.model}
                            onChange={(e) =>
                              updatePart(idx, (prev) => ({ ...prev, model: e.target.value }))
                            }
                            placeholder="Model kendaraan"
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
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
                            value={part.totalOk}
                            onChange={(e) =>
                              updatePart(idx, (prev) => ({ ...prev, totalOk: e.target.value }))
                            }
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
                            value={part.totalNg}
                            onChange={(e) =>
                              updatePart(idx, (prev) => ({ ...prev, totalNg: e.target.value }))
                            }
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
                            value={part.totalRepairOk}
                            onChange={(e) =>
                              updatePart(idx, (prev) => ({ ...prev, totalRepairOk: e.target.value }))
                            }
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                          />
                        </div>
                      </div>

                      {/* Per-part Attachment Foto */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            Foto Part #{idx + 1} ({part.photos.length}/{MAX_INSPECTION_PHOTOS_PER_LINE} &middot; maks 1 MB/foto)
                          </span>
                          {part.photos.length < MAX_INSPECTION_PHOTOS_PER_LINE && (
                            <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 text-[11px] font-bold text-teal-700 dark:text-teal-300 border border-slate-300 dark:border-slate-700 cursor-pointer">
                              <ImagePlus className="w-3.5 h-3.5" />
                              <span>Tambah Foto</span>
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={(e) => {
                                  void handlePhotoFiles(idx, e.target.files);
                                  e.target.value = '';
                                }}
                                className="sr-only"
                              />
                            </label>
                          )}
                        </div>
                        {part.photos.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {part.photos.map((ph, pIdx) => (
                              <div
                                key={ph.previewUrl}
                                className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700"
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
                                  onClick={() => removePhoto(idx, pIdx)}
                                  aria-label="Hapus foto"
                                  className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer"
                                >
                                  <X className="w-2.5 h-2.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Remark */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                          Remark Part #{idx + 1}
                        </label>
                        <textarea
                          rows={2}
                          value={part.remark}
                          onChange={(e) =>
                            updatePart(idx, (prev) => ({ ...prev, remark: e.target.value }))
                          }
                          placeholder="Catatan hasil sortir / tindakan sementara untuk part ini..."
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Add another part button */}
                <button
                  type="button"
                  onClick={addPartCard}
                  disabled={parts.length >= MAX_TEMP_ACTION_PARTS}
                  className="w-full py-2.5 rounded-xl border border-dashed border-teal-500/60 bg-teal-50/50 dark:bg-teal-950/20 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-xs font-bold text-teal-700 dark:text-teal-300 inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Part Lain di Area Ini ({parts.length}/{MAX_TEMP_ACTION_PARTS})
                </button>

                {/* Form Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                    <strong>{parts.length}</strong> part · OK{' '}
                    <strong className="text-emerald-600 dark:text-emerald-400">{totalsSummary.ok}</strong> · NG{' '}
                    <strong className="text-rose-600 dark:text-rose-400">{totalsSummary.ng}</strong> · Rep{' '}
                    <strong className="text-sky-600 dark:text-sky-400">{totalsSummary.repair}</strong>
                  </div>
                  <div className="flex items-center gap-2">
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
                      <span>
                        {submitting
                          ? 'Menyimpan...'
                          : parts.length > 1
                            ? `Simpan ${parts.length} Part Temporary Action`
                            : 'Simpan Temporary Action'}
                      </span>
                    </button>
                  </div>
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
            title={
              scanTarget?.mode === 'area'
                ? 'Scan Barcode Area Kerja'
                : `Scan Barcode Part #${(scanTarget?.mode === 'part' ? scanTarget.index : 0) + 1}`
            }
            subtitle={
              scanTarget?.mode === 'area'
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
