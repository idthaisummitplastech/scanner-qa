import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Download,
  Loader2,
  Lock,
  Package,
  PackageX,
  Pencil,
  PlusCircle,
  RefreshCw,
  Save,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, downloadAuthenticatedFile } from '../utils/api';
import { hapticSuccess, hapticTap } from '../utils/haptics';
import { SearchableSelect, SearchableOption } from '../components/SearchableSelect';

interface ScrapPartOption {
  id: number;
  part_number: string;
  material_description: string;
  model: string;
  product_type: string;
  customer: string;
  manufactured_by: string;
  supplier_name?: string;
  check_area_code: string;
  unique_code?: string;
  plant: 'KIIC' | 'GIIC';
}

interface ScrapReportRecord {
  id: number;
  plant: 'KIIC' | 'GIIC' | 'CUSTOMER';
  report_date: string;
  part_variant_id: number | null;
  part_number: string;
  part_name: string;
  model: string;
  product_type: string;
  customer: string;
  manufactured_by: string;
  check_area_code: string;
  origin_area_id?: number | null;
  origin_area_name_snapshot?: string;
  qty: number;
  notes: string;
  created_by: number | null;
  created_by_name: string;
  created_at: string;
  can_edit?: boolean;
  can_delete?: boolean;
}

interface ScrapSummary {
  total_reports: number;
  total_qty: number;
  today_reports: number;
  today_qty: number;
  today_date: string;
}

function getJakartaTodayIso(): string {
  const now = new Date();
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return wib.toISOString().slice(0, 10);
}

function formatDateId(iso: string): string {
  if (!iso) return '-';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatTimeWib(iso: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    });
  } catch {
    return '';
  }
}

const PLANT_BADGE: Record<ScrapReportRecord['plant'], string> = {
  KIIC: 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30',
  GIIC: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  CUSTOMER: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
};

export const ScrapPage: React.FC = () => {
  const { user } = useAuth();

  const roleLower = (user?.role_name || '').trim().toLowerCase();
  const isSuperAdmin = roleLower === 'super admin';
  const isOperator =
    !isSuperAdmin && Boolean(user?.workstation_bound || roleLower.includes('operator'));
  const userPerms = Array.isArray(user?.permissions) ? user.permissions : [];
  const canViewAllHistory =
    !isOperator &&
    (isSuperAdmin ||
      userPerms.includes('scrap.view') ||
      userPerms.includes('scrap.edit') ||
      userPerms.includes('scrap.delete') ||
      userPerms.includes('scrap.export') ||
      userPerms.includes('scrap.manage'));
  const canAdjustDate = !isOperator;
  const canCreateFromRole =
    isSuperAdmin ||
    isOperator ||
    userPerms.includes('scrap.create') ||
    userPerms.includes('scrap.manage');
  // Operator dapat melihat riwayat milik sendiri (untuk edit dalam 24 jam)
  const canViewHistory = canViewAllHistory || (isOperator && canCreateFromRole);
  const canExportFromRole =
    !isOperator &&
    (isSuperAdmin || userPerms.includes('scrap.export') || userPerms.includes('scrap.manage'));

  // Form state
  const [partSearchQuery, setPartSearchQuery] = useState('');
  const [partOptions, setPartOptions] = useState<ScrapPartOption[]>([]);
  const [partLoading, setPartLoading] = useState(false);
  const [selectedPart, setSelectedPart] = useState<ScrapPartOption | null>(null);
  const [partNotFoundMsg, setPartNotFoundMsg] = useState('');

  const [qty, setQty] = useState('');
  const [reportDate, setReportDate] = useState(getJakartaTodayIso);
  const [plant, setPlant] = useState<'KIIC' | 'GIIC' | 'CUSTOMER'>(() => {
    const up = (user?.plant || '').toUpperCase();
    return up === 'GIIC' || up === 'CUSTOMER' ? up : 'KIIC';
  });
  const [notes, setNotes] = useState('');
  const [originAreaId, setOriginAreaId] = useState('');
  const [areaOptions, setAreaOptions] = useState<Array<{ id: number; name: string; code: string }>>([]);
  const [submitting, setSubmitting] = useState(false);
  const [lastSubmitted, setLastSubmitted] = useState<ScrapReportRecord | null>(null);

  // Feedback state
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // History & filter state (non-Operator only)
  const [items, setItems] = useState<ScrapReportRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(25);
  const [canCreate, setCanCreate] = useState(canCreateFromRole);
  const [canExport, setCanExport] = useState(canExportFromRole);
  const [summary, setSummary] = useState<ScrapSummary>({
    total_reports: 0,
    total_qty: 0,
    today_reports: 0,
    today_qty: 0,
    today_date: getJakartaTodayIso(),
  });
  const [loadingList, setLoadingList] = useState(canViewHistory);
  const [exporting, setExporting] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // Edit modal state (non-Operator with scrap.edit)
  const [editingRow, setEditingRow] = useState<ScrapReportRecord | null>(null);
  const [editSelectedPart, setEditSelectedPart] = useState<ScrapPartOption | null>(null);
  const [editQty, setEditQty] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editPlant, setEditPlant] = useState<'KIIC' | 'GIIC' | 'CUSTOMER'>('KIIC');
  const [editOriginAreaId, setEditOriginAreaId] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  const [filterSearch, setFilterSearch] = useState('');
  const [filterPlant, setFilterPlant] = useState<string>('');
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');

  const qtyInputRef = useRef<HTMLInputElement>(null);

  // Keep Operator date locked to today WIB
  useEffect(() => {
    if (!canAdjustDate) {
      setReportDate(getJakartaTodayIso());
    }
  }, [canAdjustDate]);

  // Load working areas for optional Area Asal Scrap dropdown
  useEffect(() => {
    if (!canCreate && !editingRow) return;
    let active = true;
    void apiRequest<{ items: Array<{ id: number; name: string; code: string }> }>('/scrap/areas')
      .then((res) => {
        if (active) setAreaOptions(Array.isArray(res.items) ? res.items : []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [canCreate, editingRow]);

  // Load scrap history (non-Operator only)
  const fetchHistory = useCallback(
    async (targetPage = page) => {
      if (!canViewHistory) {
        setLoadingList(false);
        return;
      }
      setLoadingList(true);
      try {
        const params = new URLSearchParams();
        params.set('page', String(targetPage));
        params.set('limit', String(limit));
        if (filterPlant) params.set('plant', filterPlant);
        if (filterFromDate) params.set('from_date', filterFromDate);
        if (filterToDate) params.set('to_date', filterToDate);
        if (filterSearch.trim()) params.set('q', filterSearch.trim());

        const res = await apiRequest<{
          items: ScrapReportRecord[];
          total: number;
          page: number;
          limit: number;
          can_create?: boolean;
          can_export?: boolean;
          can_manage: boolean;
          summary: ScrapSummary;
        }>(`/scrap?${params.toString()}`);

        setItems(Array.isArray(res.items) ? res.items : []);
        setTotal(Number(res.total || 0));
        setCanCreate(res.can_create !== undefined ? Boolean(res.can_create) : canCreateFromRole);
        setCanExport(res.can_export !== undefined ? Boolean(res.can_export) : canExportFromRole);
        if (res.summary) {
          setSummary(res.summary);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat riwayat Laporan Scrap.');
      } finally {
        setLoadingList(false);
      }
    },
    [
      canViewHistory,
      canCreateFromRole,
      canExportFromRole,
      page,
      limit,
      filterPlant,
      filterFromDate,
      filterToDate,
      filterSearch,
    ]
  );

  useEffect(() => {
    if (!canViewHistory) {
      setLoadingList(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void fetchHistory(page);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [canViewHistory, fetchHistory, page]);

  // Search parts from master for SearchableSelect & Honeywell scan
  const lookupParts = useCallback(
    async (queryText: string, autoPickExact = false) => {
      const trimmed = queryText.trim();
      setPartLoading(true);
      setPartNotFoundMsg('');
      try {
        const params = new URLSearchParams();
        if (trimmed) params.set('q', trimmed);
        params.set('limit', trimmed ? '60' : '150');

        const res = await apiRequest<{ items: ScrapPartOption[] }>(
          `/scrap/parts?${params.toString()}`
        );
        const list = Array.isArray(res.items) ? res.items : [];
        setPartOptions(list);

        if (autoPickExact && trimmed) {
          const exactMatches = list.filter(
            (p) => p.part_number.toLowerCase() === trimmed.toLowerCase()
          );
          if (exactMatches.length === 1) {
            const chosen = exactMatches[0];
            setSelectedPart(chosen);
            setPlant(chosen.plant || 'KIIC');
            window.setTimeout(() => qtyInputRef.current?.focus(), 40);
          } else if (list.length === 1) {
            const chosen = list[0];
            setSelectedPart(chosen);
            setPlant(chosen.plant || 'KIIC');
            window.setTimeout(() => qtyInputRef.current?.focus(), 40);
          } else if (list.length === 0) {
            setSelectedPart(null);
            setPartNotFoundMsg(`Part Number "${trimmed}" tidak ditemukan di Data Master.`);
          }
        }
      } catch (err) {
        setPartNotFoundMsg(err instanceof Error ? err.message : 'Gagal mencari Part Number.');
      } finally {
        setPartLoading(false);
      }
    },
    []
  );

  // Preload initial parts & debounce live search inside SearchableSelect
  useEffect(() => {
    if (!canCreate && !editingRow) return;
    const timer = window.setTimeout(() => {
      void lookupParts(partSearchQuery, false);
    }, partSearchQuery ? 200 : 0);
    return () => window.clearTimeout(timer);
  }, [partSearchQuery, canCreate, editingRow, lookupParts]);

  // Listen for Honeywell EDA52 hardware barcode scans while on Scrap page
  useEffect(() => {
    const onHardwareScan = (event: Event) => {
      const detail = (event as CustomEvent<{ barcode?: string }>).detail;
      const code = (detail?.barcode || '').trim();
      if (!code || !canCreate || editingRow) return;
      setSelectedPart(null);
      setSuccessMsg('');
      setErrorMsg('');
      void lookupParts(code, true);
    };
    window.addEventListener('qgate:hardware-scan', onHardwareScan);
    return () => window.removeEventListener('qgate:hardware-scan', onHardwareScan);
  }, [canCreate, editingRow, lookupParts]);

  const searchablePartOptions = useMemo<SearchableOption[]>(() => {
    const merged = [...partOptions];
    if (selectedPart && !merged.some((p) => p.id === selectedPart.id)) {
      merged.unshift(selectedPart);
    }
    if (editSelectedPart && !merged.some((p) => p.id === editSelectedPart.id)) {
      merged.unshift(editSelectedPart);
    }
    return merged.map((opt) => ({
      value: String(opt.id),
      label: opt.part_number,
      description: [opt.material_description, opt.model, opt.customer].filter(Boolean).join(' • ') || '-',
      badge: opt.check_area_code ? `${opt.plant} • ${opt.check_area_code}` : opt.plant,
      keywords: [
        opt.part_number,
        opt.material_description,
        opt.model,
        opt.product_type,
        opt.customer,
        opt.manufactured_by,
        opt.check_area_code,
        opt.unique_code,
        opt.plant,
      ]
        .filter(Boolean)
        .join(' '),
    }));
  }, [partOptions, selectedPart, editSelectedPart]);

  const handleSelectPartValue = (val: string) => {
    if (!val) {
      setSelectedPart(null);
      setPartNotFoundMsg('');
      return;
    }
    const found =
      partOptions.find((p) => String(p.id) === val) ||
      (selectedPart && String(selectedPart.id) === val ? selectedPart : null);
    if (!found) return;
    hapticTap();
    setSelectedPart(found);
    setPlant(found.plant || 'KIIC');
    setPartNotFoundMsg('');
    window.setTimeout(() => qtyInputRef.current?.focus(), 40);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const parsedQty = Number(qty);
    if (!selectedPart) {
      setErrorMsg('Pilih Part Number dari daftar terlebih dahulu.');
      return;
    }
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      setErrorMsg('Qty Scrap harus berupa bilangan bulat lebih dari 0.');
      return;
    }

    setSubmitting(true);
    try {
      const effectiveDate = canAdjustDate ? reportDate || getJakartaTodayIso() : getJakartaTodayIso();
      const res = await apiRequest<{ item: ScrapReportRecord }>('/scrap', {
        method: 'POST',
        body: JSON.stringify({
          part_variant_id: selectedPart.id,
          part_number: selectedPart.part_number,
          qty: parsedQty,
          report_date: effectiveDate,
          plant,
          origin_area_id: originAreaId ? Number(originAreaId) : undefined,
          notes: notes.trim(),
        }),
      });
      hapticSuccess();
      setLastSubmitted(res.item);
      setSuccessMsg(
        `Laporan Scrap ${res.item.part_number} (${res.item.qty} pcs) tanggal ${formatDateId(res.item.report_date)} berhasil disimpan atas nama ${res.item.created_by_name}.`
      );
      setSelectedPart(null);
      setPartSearchQuery('');
      setQty('');
      setOriginAreaId('');
      setNotes('');
      if (!canAdjustDate) {
        setReportDate(getJakartaTodayIso());
      }
      if (canViewHistory) {
        setPage(1);
        await fetchHistory(1);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan Laporan Scrap.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (row: ScrapReportRecord) => {
    hapticTap();
    setEditError('');
    setEditingRow(row);
    setEditQty(String(row.qty));
    setEditDate(row.report_date);
    setEditPlant(row.plant);
    setEditOriginAreaId(row.origin_area_id ? String(row.origin_area_id) : '');
    setEditNotes(row.notes || '');
    setEditSelectedPart(
      row.part_variant_id
        ? {
            id: row.part_variant_id,
            part_number: row.part_number,
            material_description: row.part_name,
            model: row.model,
            product_type: row.product_type,
            customer: row.customer,
            manufactured_by: row.manufactured_by,
            check_area_code: row.check_area_code,
            plant: row.plant === 'GIIC' ? 'GIIC' : 'KIIC',
          }
        : null
    );
  };

  const handleSelectEditPartValue = (val: string) => {
    if (!val) {
      setEditSelectedPart(null);
      return;
    }
    const found =
      partOptions.find((p) => String(p.id) === val) ||
      (editSelectedPart && String(editSelectedPart.id) === val ? editSelectedPart : null);
    if (!found) return;
    setEditSelectedPart(found);
    setEditPlant(found.plant || 'KIIC');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    setEditError('');

    const parsedQty = Number(editQty);
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      setEditError('Qty Scrap harus berupa bilangan bulat lebih dari 0.');
      return;
    }
    if (!editDate) {
      setEditError('Tanggal laporan wajib diisi.');
      return;
    }

    setEditSaving(true);
    try {
      const res = await apiRequest<{ item: ScrapReportRecord }>(`/scrap/${editingRow.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          part_variant_id: editSelectedPart?.id ?? editingRow.part_variant_id ?? undefined,
          part_number: editSelectedPart?.part_number || editingRow.part_number,
          qty: parsedQty,
          report_date: canAdjustDate ? editDate : editingRow.report_date,
          plant: editPlant,
          origin_area_id: editOriginAreaId ? Number(editOriginAreaId) : null,
          notes: editNotes.trim(),
        }),
      });
      hapticSuccess();
      setEditingRow(null);
      setSuccessMsg(
        `Laporan Scrap ${res.item.part_number} (${res.item.qty} pcs) berhasil diperbarui.`
      );
      await fetchHistory(page);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui Laporan Scrap.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async (row: ScrapReportRecord) => {
    if (
      !window.confirm(
        `Hapus Laporan Scrap ${row.part_number} (${row.qty} pcs) tanggal ${formatDateId(row.report_date)}?`
      )
    ) {
      return;
    }
    setDeletingId(row.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await apiRequest(`/scrap/${row.id}`, { method: 'DELETE' });
      setSuccessMsg(`Laporan Scrap ${row.part_number} berhasil dihapus.`);
      await fetchHistory(page);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus Laporan Scrap.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams();
      if (filterPlant) params.set('plant', filterPlant);
      if (filterFromDate) params.set('from_date', filterFromDate);
      if (filterToDate) params.set('to_date', filterToDate);
      if (filterSearch.trim()) params.set('q', filterSearch.trim());
      await downloadAuthenticatedFile(
        `/scrap/export?${params.toString()}`,
        `Laporan-Scrap-${getJakartaTodayIso()}.xlsx`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekspor Excel Laporan Scrap.');
    } finally {
      setExporting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const hasActiveFilters = Boolean(filterSearch || filterPlant || filterFromDate || filterToDate);

  return (
    <div className="space-y-5 pb-10">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25">
              <PackageX className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                Laporan Scrap
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
                Catat jumlah part scrap dari Data Master beserta tanggal dan nama pembuat laporan.
              </p>
            </div>
          </div>
        </div>

        {canViewHistory && (
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <button
                type="button"
                onClick={() => void handleExportExcel()}
                disabled={exporting || total === 0}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50 dark:text-emerald-300"
              >
                {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Export Excel
              </button>
            )}
            <button
              type="button"
              onClick={() => void fetchHistory(page)}
              disabled={loadingList}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw className={`h-4 w-4 ${loadingList ? 'animate-spin' : ''}`} />
              Muat Ulang
            </button>
          </div>
        )}
      </div>

      {/* KPI Strip (semua role non-Operator melihat total global; Operator melihat ringkasan miliknya) */}
      {canViewAllHistory && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Laporan Scrap
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {summary.total_reports.toLocaleString('id-ID')}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">transaksi</span>
            </div>
          </div>

          <div className="rounded-2xl border border-rose-200/80 bg-rose-50/40 p-4 shadow-sm dark:border-rose-500/20 dark:bg-rose-950/20">
            <div className="text-xs font-medium text-rose-700 dark:text-rose-300">
              Total Qty Scrap (Filter Aktif)
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums text-rose-700 dark:text-rose-300">
                {summary.total_qty.toLocaleString('id-ID')}
              </span>
              <span className="text-xs font-semibold text-rose-600/80 dark:text-rose-400">pcs</span>
            </div>
          </div>

          <div className="rounded-2xl border border-teal-200/80 bg-teal-50/40 p-4 shadow-sm dark:border-teal-500/20 dark:bg-teal-950/20">
            <div className="text-xs font-medium text-teal-700 dark:text-teal-300">
              Scrap Hari Ini ({formatDateId(summary.today_date)})
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-300">
                {summary.today_qty.toLocaleString('id-ID')}
              </span>
              <span className="text-xs text-teal-700/80 dark:text-teal-400">
                pcs ({summary.today_reports} laporan)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Alerts */}
      {errorMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">{errorMsg}</div>
          <button type="button" onClick={() => setErrorMsg('')} aria-label="Tutup pesan error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {successMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">{successMsg}</div>
          <button type="button" onClick={() => setSuccessMsg('')} aria-label="Tutup pesan sukses">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Form Input Laporan Scrap */}
        {canCreate && (
          <div className={canViewHistory ? 'lg:col-span-5' : 'lg:col-span-8 lg:col-start-3'}>
            <form
              onSubmit={handleSubmit}
              className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <PlusCircle className="h-4 w-4 text-rose-500" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Input Laporan Scrap
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <UserCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  {user?.name || user?.username}
                </span>
              </div>

              {/* Part Number Select with Search */}
              <div className="space-y-1.5">
                <label
                  htmlFor="scrap-part-select"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Part Number <span className="text-rose-500">*</span>
                </label>
                <SearchableSelect
                  id="scrap-part-select"
                  ariaLabel="Pilih Part Number"
                  options={searchablePartOptions}
                  value={selectedPart ? String(selectedPart.id) : ''}
                  onChange={handleSelectPartValue}
                  onSearchChange={setPartSearchQuery}
                  loading={partLoading}
                  clearable
                  placeholder="-- Pilih Part Number --"
                  searchPlaceholder="Cari Part Number, Nama Part, Model, Customer..."
                  emptyText="Part Number tidak ditemukan di Data Master."
                />

                {partNotFoundMsg && (
                  <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                    {partNotFoundMsg}
                  </p>
                )}
              </div>

              {/* Resolved Part Metadata Card */}
              {selectedPart ? (
                <div className="rounded-xl border border-teal-500/30 bg-teal-50/50 p-3.5 dark:border-teal-500/25 dark:bg-teal-950/25">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Package className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                      <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                        {selectedPart.part_number}
                      </span>
                    </div>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                        PLANT_BADGE[selectedPart.plant] || PLANT_BADGE.KIIC
                      }`}
                    >
                      {selectedPart.plant}
                    </span>
                  </div>
                  <div className="mt-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                    {selectedPart.material_description || 'Tanpa deskripsi material'}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                    <div>
                      <span className="text-slate-400 dark:text-slate-500">Model:</span>{' '}
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {selectedPart.model || '-'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 dark:text-slate-500">Customer:</span>{' '}
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {selectedPart.customer || '-'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 dark:text-slate-500">Tipe Produk:</span>{' '}
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {selectedPart.product_type || '-'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 dark:text-slate-500">Area / Mfg:</span>{' '}
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {[selectedPart.check_area_code, selectedPart.manufactured_by]
                          .filter(Boolean)
                          .join(' / ') || '-'}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3.5 py-3 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
                  Masukkan atau scan <strong>Part Number</strong> untuk menampilkan otomatis data
                  Nama Part, Model, Customer, dan Plant dari Data Master.
                </div>
              )}

              {/* Qty & Tanggal */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Qty Scrap (pcs) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    ref={qtyInputRef}
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    placeholder="Contoh: 10"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <span>
                      Tanggal Laporan <span className="text-rose-500">*</span>
                    </span>
                    {!canAdjustDate && (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        <Lock className="h-2.5 w-2.5" />
                        Otomatis Hari Ini
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    {canAdjustDate ? (
                      <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    ) : (
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    )}
                    <input
                      type="date"
                      value={canAdjustDate ? reportDate : getJakartaTodayIso()}
                      disabled={!canAdjustDate}
                      readOnly={!canAdjustDate}
                      onChange={(e) => {
                        if (canAdjustDate) setReportDate(e.target.value);
                      }}
                      className={`w-full rounded-xl border py-2.5 pl-9 pr-3 text-sm focus:outline-none ${
                        canAdjustDate
                          ? 'border-slate-300 bg-white text-slate-900 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                          : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                      }`}
                      required
                    />
                  </div>
                  {!canAdjustDate && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Tanggal otomatis mengikuti hari ini dan tidak dapat diubah oleh Operator.
                    </p>
                  )}
                </div>
              </div>

              {/* Plant & Pembuat Laporan */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Plant / Lokasi
                  </label>
                  <select
                    value={plant}
                    onChange={(e) => setPlant(e.target.value as 'KIIC' | 'GIIC' | 'CUSTOMER')}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="KIIC">KIIC</option>
                    <option value="GIIC">GIIC</option>
                    <option value="CUSTOMER">CUSTOMER</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Pembuat Laporan (Otomatis)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={`${user?.name || user?.username || '-'} (${user?.role_name || '-'})`}
                    className="w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300"
                  />
                </div>
              </div>

              {/* Area Asal Scrap (Opsional — terhubung ke Q-Gate Chain Final Scrap Rate) */}
              {areaOptions.length > 0 && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Area Asal Scrap (Opsional)
                  </label>
                  <select
                    value={originAreaId}
                    onChange={(e) => setOriginAreaId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">-- Pilih Area Asal (mis. Injection / Painting / Assy) --</option>
                    {areaOptions.map((a) => (
                      <option key={a.id} value={String(a.id)}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Notes */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Catatan / Alasan Scrap (Opsional)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Part crack parah tidak bisa repair, hasil sortiran lot..."
                  className="w-full resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !selectedPart || !qty}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <PackageX className="h-4 w-4" />
                    Simpan Laporan Scrap
                  </>
                )}
              </button>

              {!canViewHistory && lastSubmitted && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/60 p-3 text-xs text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <div className="font-semibold">Terakhir Tersimpan di Sesi Ini:</div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-mono font-bold">{lastSubmitted.part_number}</span>
                    <span>{lastSubmitted.qty.toLocaleString('id-ID')} pcs</span>
                    <span>Tanggal: {formatDateId(lastSubmitted.report_date)}</span>
                    <span>Pembuat: {lastSubmitted.created_by_name}</span>
                  </div>
                </div>
              )}
            </form>
          </div>
        )}

        {/* Riwayat Laporan Scrap (hanya untuk role selain Operator) */}
        {canViewHistory && (
        <div className={canCreate ? 'lg:col-span-7' : 'lg:col-span-12'}>
          <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
            <div className="border-b border-slate-100 p-4 dark:border-slate-800">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isOperator ? 'Riwayat Laporan Scrap Anda' : 'Riwayat Laporan Scrap'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isOperator
                      ? `Menampilkan ${items.length} dari ${total.toLocaleString('id-ID')} laporan milik Anda (dapat diedit maksimal 24 jam sejak input)`
                      : `Menampilkan ${items.length} dari ${total.toLocaleString('id-ID')} laporan`}
                  </p>
                </div>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterSearch('');
                      setFilterPlant('');
                      setFilterFromDate('');
                      setFilterToDate('');
                      setPage(1);
                    }}
                    className="inline-flex items-center gap-1 self-start rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reset Filter
                  </button>
                )}
              </div>

              {/* Filter Bar */}
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <div className="relative sm:col-span-2 xl:col-span-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={filterSearch}
                    onChange={(e) => {
                      setFilterSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Cari part / pembuat..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <select
                  value={filterPlant}
                  onChange={(e) => {
                    setFilterPlant(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter Plant"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">Semua Plant</option>
                  <option value="KIIC">KIIC</option>
                  <option value="GIIC">GIIC</option>
                  <option value="CUSTOMER">CUSTOMER</option>
                </select>

                <input
                  type="date"
                  value={filterFromDate}
                  onChange={(e) => {
                    setFilterFromDate(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Dari Tanggal"
                  title="Dari Tanggal"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-900 focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />

                <input
                  type="date"
                  value={filterToDate}
                  onChange={(e) => {
                    setFilterToDate(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Sampai Tanggal"
                  title="Sampai Tanggal"
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-900 focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            {/* History Table / Cards */}
            {loadingList ? (
              <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-teal-600" />
                Memuat riwayat scrap...
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800">
                  <PackageX className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Belum ada data Laporan Scrap
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {hasActiveFilters
                    ? 'Coba ubah atau reset filter pencarian di atas.'
                    : 'Input Part Number dan Qty di form untuk mencatat laporan scrap pertama.'}
                </p>
              </div>
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Tanggal</th>
                        <th className="px-4 py-3">Part Number &amp; Detail</th>
                        <th className="px-4 py-3 text-right">Qty Scrap</th>
                        <th className="px-4 py-3">Pembuat Laporan</th>
                        <th className="px-4 py-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {items.map((row) => (
                        <tr
                          key={row.id}
                          className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                        >
                          <td className="whitespace-nowrap px-4 py-3 align-top">
                            <div className="font-semibold tabular-nums text-slate-900 dark:text-white">
                              {formatDateId(row.report_date)}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5">
                              <span
                                className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                                  PLANT_BADGE[row.plant] || PLANT_BADGE.KIIC
                                }`}
                              >
                                {row.plant}
                              </span>
                              <span className="text-[11px] tabular-nums text-slate-400">
                                {formatTimeWib(row.created_at)} WIB
                              </span>
                            </div>
                          </td>

                          <td className="px-4 py-3 align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                                {row.part_number}
                              </span>
                              {row.origin_area_name_snapshot && (
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                  Asal: {row.origin_area_name_snapshot}
                                </span>
                              )}
                              {row.check_area_code && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  {row.check_area_code}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                              {row.part_name || '-'}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {[row.model, row.customer].filter(Boolean).join(' • ') || '-'}
                            </div>
                            {row.notes && (
                              <div className="mt-1 rounded-lg bg-slate-100/80 px-2 py-1 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {row.notes}
                              </div>
                            )}
                          </td>

                          <td className="whitespace-nowrap px-4 py-3 text-right align-top">
                            <span className="inline-flex items-baseline gap-1 rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-sm font-bold tabular-nums text-rose-700 dark:text-rose-300">
                              {row.qty.toLocaleString('id-ID')}
                              <span className="text-[10px] font-semibold">pcs</span>
                            </span>
                          </td>

                          <td className="px-4 py-3 align-top">
                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                              {row.created_by_name || '-'}
                            </div>
                          </td>

                          <td className="whitespace-nowrap px-4 py-3 text-right align-top">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {row.can_edit && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(row)}
                                  className="inline-flex items-center justify-center rounded-lg border border-teal-500/30 p-1.5 text-teal-600 transition hover:bg-teal-500/10 dark:text-teal-400"
                                  title="Edit laporan scrap"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {row.can_delete && (
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(row)}
                                  disabled={deletingId === row.id}
                                  className="inline-flex items-center justify-center rounded-lg border border-rose-500/25 p-1.5 text-rose-600 transition hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-400"
                                  title="Hapus laporan scrap"
                                >
                                  {deletingId === row.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                              {!row.can_edit && !row.can_delete && (
                                <span
                                  className="inline-flex items-center gap-1 text-[11px] text-slate-400"
                                  title={isOperator ? 'Batas waktu edit 24 jam sudah terlewati' : undefined}
                                >
                                  {isOperator ? (
                                    <>
                                      <Lock className="h-3 w-3" />
                                      &gt;24 jam
                                    </>
                                  ) : (
                                    '-'
                                  )}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
                  {items.map((row) => (
                    <div key={row.id} className="space-y-2 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                              {row.part_number}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                                PLANT_BADGE[row.plant] || PLANT_BADGE.KIIC
                              }`}
                            >
                              {row.plant}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                            {row.part_name || '-'}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-sm font-bold tabular-nums text-rose-700 dark:text-rose-300">
                          {row.qty.toLocaleString('id-ID')} pcs
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Tanggal: {formatDateId(row.report_date)}</span>
                        <span>Jam: {formatTimeWib(row.created_at)} WIB</span>
                        <span>Pembuat: {row.created_by_name || '-'}</span>
                      </div>

                      {(row.model || row.customer) && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {[row.model, row.customer, row.check_area_code].filter(Boolean).join(' • ')}
                        </div>
                      )}

                      {row.notes && (
                        <div className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {row.notes}
                        </div>
                      )}

                      {(row.can_edit || row.can_delete || isOperator) && (
                        <div className="flex justify-end gap-2 pt-1">
                          {row.can_edit ? (
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              className="inline-flex items-center gap-1 rounded-lg border border-teal-500/30 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-500/10 dark:text-teal-300"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </button>
                          ) : isOperator ? (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] text-slate-400 dark:border-slate-700">
                              <Lock className="h-3 w-3" />
                              Lewat 24 jam
                            </span>
                          ) : null}
                          {row.can_delete && (
                            <button
                              type="button"
                              onClick={() => void handleDelete(row)}
                              disabled={deletingId === row.id}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/25 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                            >
                              {deletingId === row.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                              Hapus
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">
                      Halaman {page} dari {totalPages}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Sebelumnya
                      </button>
                      <button
                        type="button"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Berikutnya
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        )}
      </div>

      {/* Modal Edit Laporan Scrap (khusus selain Operator dengan izin scrap.edit) */}
      {editingRow && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-scrap-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Pencil className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                <h2
                  id="edit-scrap-title"
                  className="text-base font-bold text-slate-900 dark:text-white"
                >
                  Edit Laporan Scrap
                </h2>
              </div>
              <button
                type="button"
                disabled={editSaving}
                onClick={() => setEditingRow(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
                aria-label="Tutup modal edit"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              {editError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Part Number <span className="text-rose-500">*</span>
                </label>
                <SearchableSelect
                  ariaLabel="Ubah Part Number"
                  options={searchablePartOptions}
                  value={editSelectedPart ? String(editSelectedPart.id) : ''}
                  onChange={handleSelectEditPartValue}
                  onSearchChange={setPartSearchQuery}
                  loading={partLoading}
                  placeholder={editingRow.part_number}
                  searchPlaceholder="Cari Part Number, Nama Part, Model..."
                  emptyText="Part Number tidak ditemukan di Data Master."
                />
                {editSelectedPart && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {editSelectedPart.material_description || '-'}
                    {editSelectedPart.model ? ` • ${editSelectedPart.model}` : ''}
                    {editSelectedPart.customer ? ` • ${editSelectedPart.customer}` : ''}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Qty Scrap (pcs) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    value={editQty}
                    onChange={(e) => setEditQty(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold tabular-nums text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <span>
                      Tanggal Laporan <span className="text-rose-500">*</span>
                    </span>
                    {!canAdjustDate && (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        <Lock className="h-2.5 w-2.5" />
                        Terkunci
                      </span>
                    )}
                  </label>
                  <input
                    type="date"
                    value={canAdjustDate ? editDate : editingRow.report_date}
                    disabled={!canAdjustDate}
                    readOnly={!canAdjustDate}
                    onChange={(e) => {
                      if (canAdjustDate) setEditDate(e.target.value);
                    }}
                    className={`w-full rounded-xl border px-3 py-2.5 text-sm focus:outline-none ${
                      canAdjustDate
                        ? 'border-slate-300 bg-white text-slate-900 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                        : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                    }`}
                    required
                  />
                  {!canAdjustDate && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Tanggal laporan tidak dapat diubah oleh Operator.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Plant / Lokasi
                  </label>
                  <select
                    value={editPlant}
                    onChange={(e) => setEditPlant(e.target.value as 'KIIC' | 'GIIC' | 'CUSTOMER')}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="KIIC">KIIC</option>
                    <option value="GIIC">GIIC</option>
                    <option value="CUSTOMER">CUSTOMER</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Pembuat Laporan Awal
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={editingRow.created_by_name || '-'}
                    className="w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300"
                  />
                </div>
              </div>

              {areaOptions.length > 0 && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Area Asal Scrap (Opsional)
                  </label>
                  <select
                    value={editOriginAreaId}
                    onChange={(e) => setEditOriginAreaId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">-- Tanpa Area Asal --</option>
                    {areaOptions.map((a) => (
                      <option key={a.id} value={String(a.id)}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Catatan / Alasan Scrap
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  disabled={editSaving}
                  onClick={() => setEditingRow(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
                >
                  {editSaving ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Menyimpan...
                    </>
                  ) : (
                    <>
                      <Save className="h-3.5 w-3.5" />
                      Simpan Perubahan
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
