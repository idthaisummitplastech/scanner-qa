import React, { useCallback, useEffect, useState } from 'react';
import {
    AlertCircle,
    AlertTriangle,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    FileSpreadsheet,
    History,
    Link2,
    Loader2,
    Search,
    Upload,
    UserCheck,
    X,
} from 'lucide-react';
import { apiRequest, getToken, resolveApiUrl } from '../utils/api';
import { generateUuid } from '../utils/browser';

interface ReconciliationTotals {
    source: {
        rows_read: number;
        part_lines: number;
        total_ok: number;
        total_ng: number;
        total_instant_repair: number;
    };
    ready_clean: {
        batches: number;
        total_ok: number;
        total_ng: number;
        total_instant_repair: number;
    };
    ready_with_anomalies: {
        batches: number;
        total_ok: number;
        total_ng: number;
        total_instant_repair: number;
    };
    reconciliation_with_anomalies: {
        total_ok: number;
        total_ng: number;
        total_instant_repair: number;
        ok_diff_vs_source: number;
        ng_diff_vs_source: number;
    };
    anomaly_breakdown: Record<string, number>;
    unmapped_inspectors: { name: string; count: number }[];
}

interface PreviewSample {
    row: number;
    status: 'ready' | 'anomaly' | 'duplicate' | 'invalid';
    working_date: string;
    working_area: string;
    inspector_name: string;
    part_numbers: string;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    reasons: string[];
}

interface ImportJob {
    id: number;
    plant?: 'KIIC' | 'GIIC';
    operation_id?: string;
    status: 'preview' | 'committed' | 'discarded';
    file_name: string;
    source_format: 'record_irq' | 'responses_wide';
    source_sheet: string;
    total_rows: number;
    valid_rows: number;
    anomaly_rows: number;
    skipped_rows: number;
    invalid_rows: number;
    duplicate_rows: number;
    imported_batches?: number;
    imported_lines?: number;
    include_anomalies?: boolean;
    summary_totals: ReconciliationTotals;
    anomaly_preview?: PreviewSample[];
    actor_name?: string;
    committed_at?: string;
    created_at?: string;
}

interface InspectorAliasRow {
    id: number;
    historical_name: string;
    mapped_user_id: number | null;
    merged_into_label: string | null;
    sample_count: number;
    active_batch_count: number;
    notes: string;
    mapped_user_name: string | null;
    mapped_user_username: string | null;
}

interface UserOption {
    id: number;
    username: string;
    name: string;
    employee_id: string | null;
    role_name: string | null;
}

const ANOMALY_LABELS: Record<string, string> = {
    REPAIR_GT_NG: 'Instant Repair > Total NG',
    DATE_OUT_OF_RANGE: 'Tanggal di luar rentang (mis. <2020 / masa depan)',
    UNKNOWN_PART: 'Part belum ada di Master',
    MISSING_METHOD: 'Metode cek kosong / tidak cocok master',
    NG_DEFECT_MISMATCH: 'Rincian defect tidak cocok dgn Total NG',
    UNKNOWN_NG_TYPE: 'Jenis NG belum ada di Master',
};

export const ExcelImportPage: React.FC<{ forcedPlant?: 'KIIC' | 'GIIC' }> = ({ forcedPlant }) => {
    const [plant, setPlant] = useState<'KIIC' | 'GIIC'>(forcedPlant || 'KIIC');
    const [tab, setTab] = useState<'import' | 'jobs' | 'inspectors'>('import');
    const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    useEffect(() => {
        if (forcedPlant) {
            setPlant(forcedPlant);
            setPreviewJob(null);
            setCommittedJob(null);
        }
    }, [forcedPlant]);

    // Import tab state
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [sourceFormat, setSourceFormat] = useState<string>('');
    const [sheetName, setSheetName] = useState<string>('');
    const [previewing, setPreviewing] = useState(false);
    const [committing, setCommitting] = useState(false);
    const [previewJob, setPreviewJob] = useState<ImportJob | null>(null);
    const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
    const [availableSheets, setAvailableSheets] = useState<string[]>([]);
    const [includeAnomalies, setIncludeAnomalies] = useState(true);
    const [commitOpId, setCommitOpId] = useState<string>(() => generateUuid());
    const [committedJob, setCommittedJob] = useState<ImportJob | null>(null);

    // Jobs tab
    const [jobs, setJobs] = useState<ImportJob[]>([]);
    const [loadingJobs, setLoadingJobs] = useState(false);

    // Inspectors tab
    const [aliases, setAliases] = useState<InspectorAliasRow[]>([]);
    const [usersList, setUsersList] = useState<UserOption[]>([]);
    const [aliasDrafts, setAliasDrafts] = useState<
        Record<number, { mapped_user_id: string; merged_into_label: string; notes: string }>
    >({});
    const [aliasFilter, setAliasFilter] = useState<'all' | 'unmapped' | 'mapped'>('all');
    const [aliasSearch, setAliasSearch] = useState('');
    const [aliasPage, setAliasPage] = useState(1);
    const [aliasTotalPages, setAliasTotalPages] = useState(1);
    const [loadingAliases, setLoadingAliases] = useState(false);
    const [savingAliasId, setSavingAliasId] = useState<number | null>(null);

    const fetchJobs = useCallback(async () => {
        setLoadingJobs(true);
        try {
            const res = await apiRequest<{ items: ImportJob[] }>(`/imports/jobs?limit=25&plant=${plant}`);
            setJobs(res.items || []);
        } catch (err) {
            setBanner({
                type: 'error',
                text: err instanceof Error ? err.message : 'Gagal memuat riwayat job import.',
            });
        } finally {
            setLoadingJobs(false);
        }
    }, [plant]);

    const fetchAliases = useCallback(async () => {
        setLoadingAliases(true);
        try {
            const params = new URLSearchParams({
                page: String(aliasPage),
                limit: '20',
                filter: aliasFilter,
            });
            if (aliasSearch.trim()) params.set('q', aliasSearch.trim());
            const res = await apiRequest<{
                items: InspectorAliasRow[];
                users: UserOption[];
                pagination: { total_pages: number };
            }>(`/imports/inspectors?${params.toString()}`);

            setAliases(res.items || []);
            setUsersList(res.users || []);
            setAliasTotalPages(res.pagination?.total_pages || 1);

            const initial: Record<number, { mapped_user_id: string; merged_into_label: string; notes: string }> = {};
            for (const row of res.items || []) {
                initial[row.id] = {
                    mapped_user_id: row.mapped_user_id ? String(row.mapped_user_id) : '',
                    merged_into_label: row.merged_into_label || '',
                    notes: row.notes || '',
                };
            }
            setAliasDrafts(initial);
        } catch (err) {
            setBanner({
                type: 'error',
                text: err instanceof Error ? err.message : 'Gagal memuat daftar inspector.',
            });
        } finally {
            setLoadingAliases(false);
        }
    }, [aliasPage, aliasFilter, aliasSearch]);

    useEffect(() => {
        if (tab === 'jobs') void fetchJobs();
        if (tab === 'inspectors') void fetchAliases();
    }, [tab, fetchJobs, fetchAliases]);

    const handlePreviewUpload = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedFile || previewing) return;
        setBanner(null);
        setCommittedJob(null);
        setPreviewing(true);
        try {
            const fd = new FormData();
            fd.append('file', selectedFile);
            fd.append('plant', plant);
            if (sourceFormat) fd.append('source_format', sourceFormat);
            if (sheetName.trim()) fd.append('sheet_name', sheetName.trim());
            fd.append('operation_id', generateUuid());

            const token = getToken();
            const res = await fetch(resolveApiUrl('/imports/preview'), {
                method: 'POST',
                headers: token ? { Authorization: `Bearer ${token}` } : {},
                body: fd,
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.message || 'Gagal membaca preview file Excel.');
            }
            setPreviewJob(data.job);
            setPreviewWarnings(data.warnings || []);
            setAvailableSheets(data.available_sheets || []);
            setCommitOpId(generateUuid());
        } catch (err) {
            setBanner({
                type: 'error',
                text: err instanceof Error ? err.message : 'Gagal menganalisis file Excel.',
            });
        } finally {
            setPreviewing(false);
        }
    };

    const handleCommit = async () => {
        if (!previewJob || committing) return;
        setCommitting(true);
        setBanner(null);
        try {
            const res = await apiRequest<{
                success: boolean;
                job: ImportJob;
                idempotent_replay?: boolean;
            }>('/imports/commit', {
                method: 'POST',
                body: JSON.stringify({
                    job_id: previewJob.id,
                    operation_id: commitOpId,
                    include_anomalies: includeAnomalies,
                }),
            });
            setCommittedJob(res.job);
            setPreviewJob(null);
            setBanner({
                type: 'success',
                text: `Impor selesai: ${res.job.imported_batches} batch (${res.job.imported_lines} baris part) berhasil disimpan, ${res.job.skipped_rows} baris dilewati.`,
            });
        } catch (err) {
            setBanner({
                type: 'error',
                text: err instanceof Error ? err.message : 'Gagal menyimpan hasil import.',
            });
        } finally {
            setCommitting(false);
        }
    };

    const handleSaveAlias = async (id: number) => {
        const draft = aliasDrafts[id];
        if (!draft || savingAliasId !== null) return;
        setSavingAliasId(id);
        try {
            await apiRequest(`/imports/inspectors/${id}`, {
                method: 'PUT',
                body: JSON.stringify({
                    mapped_user_id: draft.mapped_user_id ? Number(draft.mapped_user_id) : null,
                    merged_into_label: draft.merged_into_label.trim() || null,
                    notes: draft.notes.trim(),
                }),
            });
            setBanner({ type: 'success', text: 'Pemetaan nama inspector tersimpan.' });
            await fetchAliases();
        } catch (err) {
            setBanner({
                type: 'error',
                text: err instanceof Error ? err.message : 'Gagal menyimpan pemetaan inspector.',
            });
        } finally {
            setSavingAliasId(null);
        }
    };

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                        <FileSpreadsheet className="w-4 h-4" />
                        Migrasi & Rekonsiliasi Data Lama &middot; Plant {plant}
                    </div>
                    <h1 className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                        Import Excel {forcedPlant ? forcedPlant : `(${plant})`} & Pemetaan Inspector
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                        Impor data historis Record IRQ (01. Internal and Supplier) maupun Form Responses (Form Responses 1..4) untuk Plant {plant} dengan laporan rekonsiliasi angka sumber vs sistem.
                    </p>
                </div>
                {!forcedPlant && (
                    <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 overflow-hidden text-xs font-semibold shrink-0">
                        {(['KIIC', 'GIIC'] as const).map((p) => (
                            <button
                                key={p}
                                type="button"
                                onClick={() => {
                                    setPlant(p);
                                    setPreviewJob(null);
                                }}
                                className={`px-4 py-2 transition ${
                                    plant === p
                                        ? 'bg-teal-600 text-white'
                                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                            >
                                Plant {p}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {banner && (
                <div
                    role="status"
                    className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-sm ${
                        banner.type === 'success'
                            ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                            : 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
                    }`}
                >
                    <div className="flex items-center gap-2">
                        {banner.type === 'success' ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                            <AlertCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{banner.text}</span>
                    </div>
                    <button type="button" onClick={() => setBanner(null)}>
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}

            {/* Tabs */}
            <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                <button
                    type="button"
                    onClick={() => setTab('import')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                        tab === 'import'
                            ? 'bg-teal-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                >
                    <Upload className="w-4 h-4" /> Import Excel & Rekonsiliasi
                </button>
                <button
                    type="button"
                    onClick={() => setTab('jobs')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                        tab === 'jobs'
                            ? 'bg-teal-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                >
                    <History className="w-4 h-4" /> Riwayat Import
                </button>
                <button
                    type="button"
                    onClick={() => setTab('inspectors')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                        tab === 'inspectors'
                            ? 'bg-teal-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                >
                    <UserCheck className="w-4 h-4" /> Rekonsiliasi Nama Inspector
                </button>
            </div>

            {tab === 'import' && (
                <div className="space-y-6">
                    {/* Upload Form */}
                    <form
                        onSubmit={(e) => void handlePreviewUpload(e)}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 space-y-4 shadow-sm"
                    >
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="space-y-1.5">
                                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                    File Excel Historis (.xlsx, maks 25 MB)
                                </label>
                                <input
                                    type="file"
                                    accept=".xlsx"
                                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                                    className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-teal-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-teal-500"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                    Format Sumber
                                </label>
                                <select
                                    value={sourceFormat}
                                    onChange={(e) => setSourceFormat(e.target.value)}
                                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                                >
                                    <option value="">Auto-deteksi Otomatis</option>
                                    <option value="record_irq">Record IRQ (01. Internal and Supplier)</option>
                                    <option value="responses_wide">Form Responses (Multi-Part Wide)</option>
                                </select>
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                    Nama Sheet (Opsional)
                                </label>
                                {availableSheets.length > 0 ? (
                                    <select
                                        value={sheetName}
                                        onChange={(e) => setSheetName(e.target.value)}
                                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                                    >
                                        <option value="">-- Otomatis Prioritas --</option>
                                        {availableSheets.map((s) => (
                                            <option key={s} value={s}>
                                                {s}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        value={sheetName}
                                        onChange={(e) => setSheetName(e.target.value)}
                                        placeholder="Misal: 01. Internal and Supplier"
                                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                                    />
                                )}
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Tahap ini hanya menjalankan <strong>Dry-Run Preview</strong>; belum ada data yang disimpan ke database sebelum Anda konfirmasi.
                            </p>
                            <button
                                type="submit"
                                disabled={!selectedFile || previewing}
                                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white"
                            >
                                {previewing ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" /> Menganalisis...
                                    </>
                                ) : (
                                    <>
                                        <Search className="w-4 h-4" /> Jalankan Dry-Run Preview
                                    </>
                                )}
                            </button>
                        </div>
                    </form>

                    {/* Preview Report */}
                    {previewJob && (
                        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 space-y-5 shadow-sm">
                            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                                <div>
                                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                        Laporan Rekonsiliasi · {previewJob.file_name}
                                    </h2>
                                    <p className="text-xs text-slate-500">
                                        Sheet: <strong>{previewJob.source_sheet}</strong> · Format:{' '}
                                        <span className="font-mono">{previewJob.source_format}</span>
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-3">
                                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={includeAnomalies}
                                            onChange={(e) => setIncludeAnomalies(e.target.checked)}
                                            className="rounded border-slate-400 text-teal-600"
                                        />
                                        Impor baris anomali historis dengan penanda anomali
                                    </label>
                                    <button
                                        type="button"
                                        disabled={
                                            committing ||
                                            (includeAnomalies
                                                ? previewJob.valid_rows === 0
                                                : previewJob.summary_totals.ready_clean.batches === 0)
                                        }
                                        onClick={() => void handleCommit()}
                                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
                                    >
                                        {committing ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                            <CheckCircle2 className="w-4 h-4" />
                                        )}
                                        Konfirmasi & Simpan Import
                                    </button>
                                </div>
                            </div>

                            {previewWarnings.map((w, i) => (
                                <div
                                    key={i}
                                    className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2"
                                >
                                    <AlertTriangle className="w-4 h-4 shrink-0" />
                                    <span>{w}</span>
                                </div>
                            ))}

                            {/* Row counts */}
                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                                <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                                    <span className="text-slate-500">Baris Dibaca</span>
                                    <p className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                                        {previewJob.total_rows}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 p-3">
                                    <span className="text-emerald-700 dark:text-emerald-300">Siap Bersih</span>
                                    <p className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-300 mt-1">
                                        {previewJob.summary_totals.ready_clean.batches}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 p-3">
                                    <span className="text-amber-700 dark:text-amber-300">Anomali Historis</span>
                                    <p className="text-xl font-bold font-mono text-amber-700 dark:text-amber-300 mt-1">
                                        {previewJob.anomaly_rows}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-indigo-50 dark:bg-indigo-950/30 p-3">
                                    <span className="text-indigo-700 dark:text-indigo-300">Duplikat Dilewati</span>
                                    <p className="text-xl font-bold font-mono text-indigo-700 dark:text-indigo-300 mt-1">
                                        {previewJob.duplicate_rows}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 p-3">
                                    <span className="text-rose-700 dark:text-rose-300">Tidak Valid</span>
                                    <p className="text-xl font-bold font-mono text-rose-700 dark:text-rose-300 mt-1">
                                        {previewJob.invalid_rows}
                                    </p>
                                </div>
                            </div>

                            {/* Reconciliation Totals Table */}
                            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                                            <th className="px-4 py-2.5">Kategori Rekonsiliasi</th>
                                            <th className="px-4 py-2.5 text-right">Total OK</th>
                                            <th className="px-4 py-2.5 text-right">Total NG</th>
                                            <th className="px-4 py-2.5 text-right">OK Setelah Repair</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                                        <tr>
                                            <td className="px-4 py-2 font-sans font-semibold">Total di File Sumber Excel</td>
                                            <td className="px-4 py-2 text-right">
                                                {previewJob.summary_totals.source.total_ok.toLocaleString('id-ID')}
                                            </td>
                                            <td className="px-4 py-2 text-right">
                                                {previewJob.summary_totals.source.total_ng.toLocaleString('id-ID')}
                                            </td>
                                            <td className="px-4 py-2 text-right">
                                                {previewJob.summary_totals.source.total_instant_repair.toLocaleString('id-ID')}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td className="px-4 py-2 font-sans">
                                                Siap Disimpan ({includeAnomalies ? 'Bersih + Anomali' : 'Bersih Saja'})
                                            </td>
                                            <td className="px-4 py-2 text-right text-emerald-600 dark:text-emerald-400">
                                                {(includeAnomalies
                                                    ? previewJob.summary_totals.reconciliation_with_anomalies.total_ok
                                                    : previewJob.summary_totals.ready_clean.total_ok
                                                ).toLocaleString('id-ID')}
                                            </td>
                                            <td className="px-4 py-2 text-right text-rose-600 dark:text-rose-400">
                                                {(includeAnomalies
                                                    ? previewJob.summary_totals.reconciliation_with_anomalies.total_ng
                                                    : previewJob.summary_totals.ready_clean.total_ng
                                                ).toLocaleString('id-ID')}
                                            </td>
                                            <td className="px-4 py-2 text-right text-teal-600 dark:text-teal-400">
                                                {(includeAnomalies
                                                    ? previewJob.summary_totals.reconciliation_with_anomalies
                                                          .total_instant_repair
                                                    : previewJob.summary_totals.ready_clean.total_instant_repair
                                                ).toLocaleString('id-ID')}
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>

                            {/* Anomaly Breakdown */}
                            <div className="flex flex-wrap gap-2">
                                {Object.entries(previewJob.summary_totals.anomaly_breakdown || {})
                                    .filter(([, count]) => count > 0)
                                    .map(([code, count]) => (
                                        <span
                                            key={code}
                                            className="rounded-lg bg-amber-100 dark:bg-amber-950/60 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-200"
                                        >
                                            {ANOMALY_LABELS[code] || code}: <strong>{count}</strong>
                                        </span>
                                    ))}
                            </div>

                            {previewJob.summary_totals.unmapped_inspectors?.length > 0 && (
                                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 text-xs space-y-1.5">
                                    <div className="font-semibold text-slate-700 dark:text-slate-200">
                                        Nama Inspector Historis Baru / Belum Dipetakan ({previewJob.summary_totals.unmapped_inspectors.length}):
                                    </div>
                                    <p className="text-slate-500">
                                        {previewJob.summary_totals.unmapped_inspectors
                                            .slice(0, 15)
                                            .map((x) => `${x.name} (${x.count})`)
                                            .join(', ')}
                                        {previewJob.summary_totals.unmapped_inspectors.length > 15 ? ', ...' : ''}
                                    </p>
                                </div>
                            )}

                            {/* Sample Preview Table */}
                            {previewJob.anomaly_preview && previewJob.anomaly_preview.length > 0 && (
                                <div className="space-y-2">
                                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                        Cuplikan Baris ({previewJob.anomaly_preview.length} pertama)
                                    </h3>
                                    <div className="max-h-72 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                                        <table className="w-full text-left text-xs border-collapse">
                                            <thead className="bg-slate-50 dark:bg-slate-900 sticky top-0">
                                                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                                                    <th className="px-3 py-2">Baris</th>
                                                    <th className="px-3 py-2">Status</th>
                                                    <th className="px-3 py-2">Tanggal & Area</th>
                                                    <th className="px-3 py-2">Inspector & Part</th>
                                                    <th className="px-3 py-2 text-right">OK / NG / Rep</th>
                                                    <th className="px-3 py-2">Keterangan / Anomali</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                {previewJob.anomaly_preview.map((r, idx) => (
                                                    <tr key={`${r.row}-${idx}`}>
                                                        <td className="px-3 py-2 font-mono">{r.row}</td>
                                                        <td className="px-3 py-2">
                                                            <span
                                                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                                                    r.status === 'ready'
                                                                        ? 'bg-emerald-100 text-emerald-700'
                                                                        : r.status === 'anomaly'
                                                                          ? 'bg-amber-100 text-amber-800'
                                                                          : r.status === 'duplicate'
                                                                            ? 'bg-indigo-100 text-indigo-700'
                                                                            : 'bg-rose-100 text-rose-700'
                                                                }`}
                                                            >
                                                                {r.status}
                                                            </span>
                                                        </td>
                                                        <td className="px-3 py-2">
                                                            {r.working_date} · {r.working_area}
                                                        </td>
                                                        <td className="px-3 py-2">
                                                            <div>{r.inspector_name}</div>
                                                            <div className="font-mono text-[11px] text-slate-500">
                                                                {r.part_numbers}
                                                            </div>
                                                        </td>
                                                        <td className="px-3 py-2 text-right font-mono">
                                                            {r.total_ok} / {r.total_ng} / {r.total_instant_repair}
                                                        </td>
                                                        <td className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                                                            {r.reasons.map((c) => ANOMALY_LABELS[c] || c).join('; ') || '-'}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {committedJob && (
                        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/20 p-5 text-xs space-y-2">
                            <h3 className="text-sm font-bold text-emerald-800 dark:text-emerald-200">
                                Ringkasan Import Tersimpan (Job #{committedJob.id})
                            </h3>
                            <p className="text-emerald-700 dark:text-emerald-300">
                                Batch tersimpan: <strong>{committedJob.imported_batches}</strong> · Baris part:{' '}
                                <strong>{committedJob.imported_lines}</strong> · Dilewati (duplikat/invalid):{' '}
                                <strong>{committedJob.skipped_rows}</strong>.
                            </p>
                        </div>
                    )}
                </div>
            )}

            {tab === 'jobs' && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] overflow-hidden shadow-sm">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                                    <th className="px-4 py-3">File & Sheet</th>
                                    <th className="px-4 py-3">Format</th>
                                    <th className="px-4 py-3">Status</th>
                                    <th className="px-4 py-3 text-right">Tersimpan (Batch / Part)</th>
                                    <th className="px-4 py-3 text-right">Anomali / Dilewati</th>
                                    <th className="px-4 py-3">Eksekutor</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {loadingJobs ? (
                                    <tr>
                                        <td colSpan={6} className="px-4 py-8 text-center">
                                            <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-teal-500" />
                                            Memuat riwayat import...
                                        </td>
                                    </tr>
                                ) : jobs.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                                            Belum ada riwayat job import Excel.
                                        </td>
                                    </tr>
                                ) : (
                                    jobs.map((j) => (
                                        <tr key={j.id}>
                                            <td className="px-4 py-3">
                                                <div className="font-semibold text-slate-900 dark:text-white">
                                                    {j.file_name}
                                                </div>
                                                <div className="text-[11px] text-slate-500">{j.source_sheet}</div>
                                            </td>
                                            <td className="px-4 py-3 font-mono">{j.source_format}</td>
                                            <td className="px-4 py-3">
                                                <span
                                                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                                        j.status === 'committed'
                                                            ? 'bg-emerald-100 text-emerald-700'
                                                            : 'bg-slate-200 text-slate-700'
                                                    }`}
                                                >
                                                    {j.status}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right font-mono">
                                                {j.imported_batches ?? 0} / {j.imported_lines ?? 0}
                                            </td>
                                            <td className="px-4 py-3 text-right font-mono">
                                                {j.anomaly_rows} / {j.skipped_rows}
                                            </td>
                                            <td className="px-4 py-3">{j.actor_name || '-'}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {tab === 'inspectors' && (
                <div className="space-y-4">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            {(['all', 'unmapped', 'mapped'] as const).map((f) => (
                                <button
                                    key={f}
                                    type="button"
                                    onClick={() => {
                                        setAliasFilter(f);
                                        setAliasPage(1);
                                    }}
                                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold border ${
                                        aliasFilter === f
                                            ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                                            : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                    }`}
                                >
                                    {f === 'all'
                                        ? 'Semua Nama'
                                        : f === 'unmapped'
                                          ? 'Belum Dipetakan'
                                          : 'Sudah Dipetakan'}
                                </button>
                            ))}
                        </div>
                        <input
                            type="text"
                            value={aliasSearch}
                            onChange={(e) => {
                                setAliasSearch(e.target.value);
                                setAliasPage(1);
                            }}
                            placeholder="Cari nama inspector historis..."
                            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 w-64"
                        />
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] overflow-hidden shadow-sm">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                                        <th className="px-4 py-3">Nama Teks Historis</th>
                                        <th className="px-4 py-3 text-right">Batch</th>
                                        <th className="px-4 py-3">Tautkan ke Akun QGate (`users`)</th>
                                        <th className="px-4 py-3">Gabungkan ke Label Standar</th>
                                        <th className="px-4 py-3 text-right">Aksi</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {loadingAliases ? (
                                        <tr>
                                            <td colSpan={5} className="px-4 py-8 text-center">
                                                <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-teal-500" />
                                                Memuat daftar inspector...
                                            </td>
                                        </tr>
                                    ) : aliases.length === 0 ? (
                                        <tr>
                                            <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                                                Belum ada nama inspector historis tercatat.
                                            </td>
                                        </tr>
                                    ) : (
                                        aliases.map((row) => {
                                            const draft = aliasDrafts[row.id] || {
                                                mapped_user_id: '',
                                                merged_into_label: '',
                                                notes: '',
                                            };
                                            return (
                                                <tr key={row.id}>
                                                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                                                        {row.historical_name}
                                                    </td>
                                                    <td className="px-4 py-3 text-right font-mono">
                                                        {row.active_batch_count}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <select
                                                            value={draft.mapped_user_id}
                                                            onChange={(e) =>
                                                                setAliasDrafts((prev) => ({
                                                                    ...prev,
                                                                    [row.id]: {
                                                                        ...draft,
                                                                        mapped_user_id: e.target.value,
                                                                    },
                                                                }))
                                                            }
                                                            className="w-full max-w-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                                                        >
                                                            <option value="">-- Tidak Ditautkan ke Akun --</option>
                                                            {usersList.map((u) => (
                                                                <option key={u.id} value={u.id}>
                                                                    {u.name} (@{u.username}
                                                                    {u.employee_id ? ` · ${u.employee_id}` : ''})
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <input
                                                            type="text"
                                                            value={draft.merged_into_label}
                                                            onChange={(e) =>
                                                                setAliasDrafts((prev) => ({
                                                                    ...prev,
                                                                    [row.id]: {
                                                                        ...draft,
                                                                        merged_into_label: e.target.value,
                                                                    },
                                                                }))
                                                            }
                                                            placeholder="Misal: Galih Dhea"
                                                            className="w-full max-w-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                                                        />
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        <button
                                                            type="button"
                                                            disabled={savingAliasId === row.id}
                                                            onClick={() => void handleSaveAlias(row.id)}
                                                            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white"
                                                        >
                                                            {savingAliasId === row.id ? (
                                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                            ) : (
                                                                <Link2 className="w-3.5 h-3.5" />
                                                            )}
                                                            Simpan
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                        {aliasTotalPages > 1 && (
                            <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-500">
                                <span>
                                    Halaman {aliasPage} dari {aliasTotalPages}
                                </span>
                                <div className="flex gap-1.5">
                                    <button
                                        type="button"
                                        disabled={aliasPage <= 1}
                                        onClick={() => setAliasPage((p) => Math.max(1, p - 1))}
                                        className="rounded-lg border border-slate-300 dark:border-slate-700 p-1.5 disabled:opacity-40"
                                    >
                                        <ChevronLeft className="w-4 h-4" />
                                    </button>
                                    <button
                                        type="button"
                                        disabled={aliasPage >= aliasTotalPages}
                                        onClick={() => setAliasPage((p) => Math.min(aliasTotalPages, p + 1))}
                                        className="rounded-lg border border-slate-300 dark:border-slate-700 p-1.5 disabled:opacity-40"
                                    >
                                        <ChevronRight className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
