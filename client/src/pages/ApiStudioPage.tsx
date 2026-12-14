import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertCircle,
    Check,
    CheckCircle2,
    Code2,
    Copy,
    Database,
    KeyRound,
    Loader2,
    Play,
    Plus,
    Power,
    RefreshCw,
    Save,
    ScrollText,
    ShieldCheck,
    Terminal,
    Trash2,
    X,
} from 'lucide-react';
import { apiRequest, getServerOrigin } from '../utils/api';
import { toFriendlyErrorMessage } from '../utils/friendlyError';
import { useDialogFocus } from '../hooks/useDialogFocus';

interface SchemaTable {
    table: string;
    label: string;
    columns: string[];
}

interface StudioEndpoint {
    id: number;
    slug: string;
    name: string;
    description: string;
    category: string;
    sql_query: string;
    default_params: Record<string, string>;
    max_rows: number;
    is_active: boolean;
    detected_params: string[];
    updated_at: string;
    created_by_name?: string | null;
    updated_by_name?: string | null;
}

interface StudioApiKey {
    id: number;
    name: string;
    key_prefix: string;
    description: string;
    allowed_endpoints: string[];
    is_active: boolean;
    expires_at: string | null;
    last_used_at: string | null;
    request_count: number;
    created_at: string;
    created_by_name?: string | null;
}

interface StudioLogRow {
    id: number;
    endpoint_slug: string;
    status_code: number;
    row_count: number;
    duration_ms: number;
    ip_address: string;
    created_at: string;
    api_key_name: string | null;
    key_prefix: string | null;
}

interface PreviewResult {
    columns: string[];
    rows: Record<string, unknown>[];
    row_count: number;
    duration_ms: number;
    detected_params: string[];
}

const DEFAULT_NEW_SQL = `SELECT
  to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
  b.plant,
  l.part_number,
  SUM(l.total_ok)::int AS total_ok,
  SUM(l.total_ng)::int AS total_ng,
  ROUND((SUM(l.total_ng)::numeric / NULLIF(SUM(l.total_ok + l.total_ng), 0)) * 100, 2) AS ng_rate_pct
FROM inspection_batches b
JOIN inspection_lines l ON l.batch_id = b.id
WHERE b.status = 'active'
  AND ({{plant}} = '' OR upper(b.plant) = upper({{plant}}))
GROUP BY 1, 2, 3
ORDER BY working_date DESC, total_ng DESC`;

export const ApiStudioPage: React.FC = () => {
    const [activeTab, setActiveTab] = useState<'endpoints' | 'keys' | 'logs'>('endpoints');
    const [tables, setTables] = useState<SchemaTable[]>([]);
    const [endpoints, setEndpoints] = useState<StudioEndpoint[]>([]);
    const [keys, setKeys] = useState<StudioApiKey[]>([]);
    const [logs, setLogs] = useState<StudioLogRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    // Endpoint Editor State
    const [editingId, setEditingId] = useState<number | null>(null);
    const [slug, setSlug] = useState('');
    const [name, setName] = useState('');
    const [category, setCategory] = useState('quality');
    const [description, setDescription] = useState('');
    const [sqlQuery, setSqlQuery] = useState(DEFAULT_NEW_SQL);
    const [maxRows, setMaxRows] = useState(500);
    const [isActive, setIsActive] = useState(true);
    const [testParams, setTestParams] = useState<Record<string, string>>({});
    const [previewing, setPreviewing] = useState(false);
    const [previewResult, setPreviewResult] = useState<PreviewResult | null>(null);
    const [savingEndpoint, setSavingEndpoint] = useState(false);
    const [copiedCode, setCopiedCode] = useState<string | null>(null);

    // New API Key Modal
    const [keyModalOpen, setKeyModalOpen] = useState(false);
    const [keyName, setKeyName] = useState('');
    const [keyDesc, setKeyDesc] = useState('');
    const [keyExpiresDays, setKeyExpiresDays] = useState(0);
    const [keyAllowedSlugs, setKeyAllowedSlugs] = useState<string[]>([]);
    const [creatingKey, setCreatingKey] = useState(false);
    const [createdRawKey, setCreatedRawKey] = useState<{ name: string; raw_key: string } | null>(null);

    const keyModalRef = useRef<HTMLDivElement>(null);
    useDialogFocus(keyModalRef, () => setKeyModalOpen(false), creatingKey, keyModalOpen);

    const apiOrigin = useMemo(() => {
        const origin = getServerOrigin();
        if (origin) return origin.replace(/\/$/, '');
        if (typeof window !== 'undefined') return window.location.origin;
        return 'http://192.168.2.10:3011';
    }, []);

    const detectedParams = useMemo(() => {
        const set = new Set<string>();
        const re = /\{\{([a-zA-Z_][a-zA-Z0-9_]{0,39})\}\}/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(sqlQuery)) !== null) {
            set.add(m[1]);
        }
        return Array.from(set);
    }, [sqlQuery]);

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [schemaRes, epRes, keysRes, logsRes] = await Promise.all([
                apiRequest<{ tables: SchemaTable[] }>('/studio/schema'),
                apiRequest<{ items: StudioEndpoint[] }>('/studio/endpoints'),
                apiRequest<{ items: StudioApiKey[] }>('/studio/keys'),
                apiRequest<{ items: StudioLogRow[] }>('/studio/logs'),
            ]);
            setTables(schemaRes.tables || []);
            const epList = epRes.items || [];
            setEndpoints(epList);
            setKeys(keysRes.items || []);
            setLogs(logsRes.items || []);
            if (epList.length > 0 && editingId === null && !slug) {
                const first = epList[0];
                setEditingId(first.id);
                setSlug(first.slug);
                setName(first.name);
                setCategory(first.category || 'quality');
                setDescription(first.description || '');
                setSqlQuery(first.sql_query || '');
                setMaxRows(first.max_rows || 500);
                setIsActive(first.is_active);
                setTestParams(first.default_params || {});
            }
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal memuat data API Studio.'),
            });
        } finally {
            setLoading(false);
        }
    }, [editingId, slug]);

    useEffect(() => {
        void loadAll();
    }, [loadAll]);

    const selectEndpoint = (ep: StudioEndpoint) => {
        setEditingId(ep.id);
        setSlug(ep.slug);
        setName(ep.name);
        setCategory(ep.category || 'quality');
        setDescription(ep.description || '');
        setSqlQuery(ep.sql_query || '');
        setMaxRows(ep.max_rows || 500);
        setIsActive(ep.is_active);
        setTestParams(ep.default_params || {});
        setPreviewResult(null);
        setBanner(null);
    };

    const startNewEndpoint = () => {
        setEditingId(null);
        setSlug('');
        setName('');
        setCategory('quality');
        setDescription('');
        setSqlQuery(DEFAULT_NEW_SQL);
        setMaxRows(500);
        setIsActive(true);
        setTestParams({ plant: '' });
        setPreviewResult(null);
        setBanner(null);
    };

    const runPreview = async () => {
        if (previewing) return;
        setPreviewing(true);
        setBanner(null);
        try {
            const res = await apiRequest<PreviewResult & { success: boolean }>('/studio/endpoints/preview', {
                method: 'POST',
                body: JSON.stringify({
                    sql_query: sqlQuery,
                    params: testParams,
                    max_rows: 50,
                }),
            });
            setPreviewResult({
                columns: res.columns || [],
                rows: res.rows || [],
                row_count: res.row_count || 0,
                duration_ms: res.duration_ms || 0,
                detected_params: res.detected_params || [],
            });
        } catch (err) {
            setPreviewResult(null);
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Query gagal dijalankan. Periksa sintaks SELECT Anda.'),
            });
        } finally {
            setPreviewing(false);
        }
    };

    const saveEndpoint = async (e: React.FormEvent) => {
        e.preventDefault();
        if (savingEndpoint) return;
        setSavingEndpoint(true);
        setBanner(null);
        try {
            const payload = {
                slug: slug.trim().toLowerCase(),
                name: name.trim(),
                category: category.trim() || 'quality',
                description: description.trim(),
                sql_query: sqlQuery,
                default_params: testParams,
                max_rows: Number(maxRows) || 500,
                is_active: isActive,
            };
            const res = await apiRequest<{ item: StudioEndpoint; message?: string }>(
                editingId ? `/studio/endpoints/${editingId}` : '/studio/endpoints',
                {
                    method: editingId ? 'PUT' : 'POST',
                    body: JSON.stringify(payload),
                }
            );
            setBanner({
                type: 'success',
                text: res.message || `Endpoint /api/external/v1/${payload.slug} berhasil disimpan.`,
            });
            if (res.item) setEditingId(res.item.id);
            await loadAll();
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal menyimpan API endpoint.'),
            });
        } finally {
            setSavingEndpoint(false);
        }
    };

    const deleteEndpoint = async (ep: StudioEndpoint) => {
        if (!window.confirm(`Hapus permanen API endpoint "${ep.name}" (/api/external/v1/${ep.slug})?`)) return;
        try {
            const res = await apiRequest<{ message?: string }>(`/studio/endpoints/${ep.id}`, {
                method: 'DELETE',
            });
            setBanner({ type: 'success', text: res.message || 'Endpoint berhasil dihapus.' });
            if (editingId === ep.id) startNewEndpoint();
            await loadAll();
        } catch (err) {
            setBanner({ type: 'error', text: toFriendlyErrorMessage(err, 'Gagal menghapus endpoint.') });
        }
    };

    const handleCreateKey = async (e: React.FormEvent) => {
        e.preventDefault();
        if (creatingKey) return;
        setCreatingKey(true);
        setBanner(null);
        try {
            const res = await apiRequest<{ raw_api_key: string; item: StudioApiKey; message?: string }>(
                '/studio/keys',
                {
                    method: 'POST',
                    body: JSON.stringify({
                        name: keyName.trim(),
                        description: keyDesc.trim(),
                        allowed_endpoints: keyAllowedSlugs,
                        expires_days: keyExpiresDays,
                    }),
                }
            );
            setCreatedRawKey({ name: res.item.name, raw_key: res.raw_api_key });
            setKeyModalOpen(false);
            setKeyName('');
            setKeyDesc('');
            setKeyAllowedSlugs([]);
            setKeyExpiresDays(0);
            await loadAll();
        } catch (err) {
            setBanner({ type: 'error', text: toFriendlyErrorMessage(err, 'Gagal membuat API Key.') });
        } finally {
            setCreatingKey(false);
        }
    };

    const toggleKey = async (k: StudioApiKey) => {
        try {
            const res = await apiRequest<{ message?: string }>(`/studio/keys/${k.id}/toggle`, {
                method: 'PATCH',
            });
            setBanner({ type: 'success', text: res.message || 'Status API Key diperbarui.' });
            await loadAll();
        } catch (err) {
            setBanner({ type: 'error', text: toFriendlyErrorMessage(err, 'Gagal mengubah status API Key.') });
        }
    };

    const deleteKey = async (k: StudioApiKey) => {
        if (!window.confirm(`Cabut & hapus permanen API Key "${k.name}"? Sistem eksternal yang memakainya akan langsung kehilangan akses.`)) return;
        try {
            const res = await apiRequest<{ message?: string }>(`/studio/keys/${k.id}`, {
                method: 'DELETE',
            });
            setBanner({ type: 'success', text: res.message || 'API Key dihapus.' });
            await loadAll();
        } catch (err) {
            setBanner({ type: 'error', text: toFriendlyErrorMessage(err, 'Gagal menghapus API Key.') });
        }
    };

    const copyText = (id: string, text: string) => {
        void navigator.clipboard?.writeText(text);
        setCopiedCode(id);
        window.setTimeout(() => setCopiedCode((prev) => (prev === id ? null : prev)), 2000);
    };

    const sampleQueryStr = useMemo(() => {
        const sp = new URLSearchParams();
        for (const p of detectedParams) {
            if (testParams[p]) sp.set(p, testParams[p]);
        }
        const qs = sp.toString();
        return qs ? `?${qs}` : '';
    }, [detectedParams, testParams]);

    const fullEndpointUrl = `${apiOrigin}/api/external/v1/${slug || 'nama-endpoint'}${sampleQueryStr}`;
    const curlExample = `curl -H "x-api-key: <API_KEY_ANDA>" "${fullEndpointUrl}"`;
    const psExample = `Invoke-RestMethod -Uri "${fullEndpointUrl}" -Headers @{ "x-api-key" = "<API_KEY_ANDA>" }`;

    return (
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 space-y-5">
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                        <Code2 className="w-6 h-6 text-teal-600 dark:text-teal-400 shrink-0" />
                        <span>API Studio · Integrasi IT Eksternal</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                        Buat dan uji endpoint JSON baca-saja (Read-Only SQL) untuk kebutuhan tim IT eksternal, ERP, Power BI, atau dashboard manajemen — dilindungi API Key &amp; rate limit.
                    </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => void loadAll()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-teal-500' : ''}`} />
                        Segarkan
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setActiveTab('keys');
                            setKeyModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 px-3.5 py-2 text-xs font-semibold text-white"
                    >
                        <KeyRound className="w-3.5 h-3.5" /> Buat API Key Baru
                    </button>
                </div>
            </header>

            {banner && (
                <div
                    role="status"
                    className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm ${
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
                    <button type="button" onClick={() => setBanner(null)} className="p-1 opacity-75 hover:opacity-100">
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}

            {/* One-Time API Key Reveal Card */}
            {createdRawKey && (
                <div className="rounded-2xl border-2 border-amber-500 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                            <h2 className="text-sm font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4" /> API Key Baru Dibuat: {createdRawKey.name}
                            </h2>
                            <p className="text-xs text-amber-800 dark:text-amber-300">
                                Salin dan simpan API Key berikut sekarang. Demi keamanan, kunci lengkap tidak dapat ditampilkan ulang setelah kotak ini ditutup.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setCreatedRawKey(null)}
                            className="p-1 text-amber-700 dark:text-amber-300"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <code className="flex-1 rounded-lg bg-white dark:bg-slate-950 border border-amber-300 dark:border-amber-700 px-3 py-2 font-mono text-xs text-slate-900 dark:text-amber-200 break-all">
                            {createdRawKey.raw_key}
                        </code>
                        <button
                            type="button"
                            onClick={() => copyText('raw-key', createdRawKey.raw_key)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white"
                        >
                            {copiedCode === 'raw-key' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedCode === 'raw-key' ? 'Tersalin!' : 'Salin API Key'}
                        </button>
                    </div>
                </div>
            )}

            {/* Tabs */}
            <div className="flex items-center gap-5 border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar">
                {(
                    [
                        ['endpoints', `Endpoint & Query Builder (${endpoints.length})`, Database],
                        ['keys', `API Keys (${keys.length})`, KeyRound],
                        ['logs', `Log Akses (${logs.length})`, ScrollText],
                    ] as const
                ).map(([tabKey, label, Icon]) => (
                    <button
                        key={tabKey}
                        type="button"
                        onClick={() => setActiveTab(tabKey)}
                        className={`pb-2.5 inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition ${
                            activeTab === tabKey
                                ? 'border-teal-600 dark:border-teal-400 text-teal-700 dark:text-teal-300'
                                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                    >
                        <Icon className="w-4 h-4" />
                        <span>{label}</span>
                    </button>
                ))}
            </div>

            {/* TAB 1: Endpoint & SQL Query Builder */}
            {activeTab === 'endpoints' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Left: Saved Endpoints + Schema Explorer */}
                    <div className="lg:col-span-4 space-y-4">
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
                            <div className="flex items-center justify-between">
                                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                    Daftar Endpoint API
                                </h2>
                                <button
                                    type="button"
                                    onClick={startNewEndpoint}
                                    className="inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 px-2.5 py-1 text-[11px] font-semibold text-white"
                                >
                                    <Plus className="w-3 h-3" /> Baru
                                </button>
                            </div>
                            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                                {endpoints.map((ep) => (
                                    <div
                                        key={ep.id}
                                        className={`rounded-lg border p-2.5 transition cursor-pointer ${
                                            editingId === ep.id
                                                ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/30'
                                                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                                        }`}
                                        onClick={() => selectEndpoint(ep)}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                {ep.name}
                                            </span>
                                            <span
                                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                                                    ep.is_active
                                                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                                                }`}
                                            >
                                                {ep.is_active ? 'Aktif' : 'Nonaktif'}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 mt-1">
                                            <code className="text-[11px] font-mono text-teal-700 dark:text-teal-300 truncate">
                                                /v1/{ep.slug}
                                            </code>
                                            <button
                                                type="button"
                                                onClick={(ev) => {
                                                    ev.stopPropagation();
                                                    void deleteEndpoint(ep);
                                                }}
                                                title="Hapus endpoint"
                                                className="p-1 text-slate-400 hover:text-rose-500"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Schema Explorer */}
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-2.5">
                            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                                <Database className="w-3.5 h-3.5 text-teal-500" /> Referensi Tabel Database
                            </h2>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Klik nama tabel/kolom untuk menyisipkannya ke editor SQL. Hanya query <code className="font-mono">SELECT</code> / <code className="font-mono">WITH</code> yang diizinkan.
                            </p>
                            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                                {tables.map((t) => (
                                    <div
                                        key={t.table}
                                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-2.5 space-y-1.5"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => setSqlQuery((prev) => `${prev} ${t.table}`)}
                                            className="w-full flex items-center justify-between text-left"
                                        >
                                            <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-300">
                                                {t.table}
                                            </span>
                                            <span className="text-[10px] text-slate-500">{t.label}</span>
                                        </button>
                                        <div className="flex flex-wrap gap-1">
                                            {t.columns.map((col) => (
                                                <button
                                                    key={col}
                                                    type="button"
                                                    onClick={() => setSqlQuery((prev) => `${prev} ${col}`)}
                                                    className="rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-teal-500 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:text-slate-200"
                                                >
                                                    {col}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Right: Editor + Live Test + Integration Docs */}
                    <div className="lg:col-span-8 space-y-4">
                        <form
                            onSubmit={(e) => void saveEndpoint(e)}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4 text-xs"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                                    {editingId ? `Edit Endpoint: /api/external/v1/${slug}` : 'Buat API Endpoint Baru'}
                                </h2>
                                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={isActive}
                                        onChange={(e) => setIsActive(e.target.checked)}
                                        className="rounded border-slate-400 text-teal-600"
                                    />
                                    Endpoint Aktif
                                </label>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <label className="space-y-1">
                                    <span className="font-semibold text-slate-700 dark:text-slate-300">Slug URL *</span>
                                    <input
                                        type="text"
                                        required
                                        placeholder="ng-rate-harian"
                                        value={slug}
                                        onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-white"
                                    />
                                </label>
                                <label className="space-y-1">
                                    <span className="font-semibold text-slate-700 dark:text-slate-300">Nama API *</span>
                                    <input
                                        type="text"
                                        required
                                        placeholder="NG Rate Harian per Plant"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                    />
                                </label>
                                <label className="space-y-1">
                                    <span className="font-semibold text-slate-700 dark:text-slate-300">Batas Baris (Max)</span>
                                    <input
                                        type="number"
                                        min={1}
                                        max={5000}
                                        value={maxRows}
                                        onChange={(e) => setMaxRows(Number(e.target.value) || 500)}
                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-white"
                                    />
                                </label>
                            </div>

                            <label className="block space-y-1">
                                <span className="font-semibold text-slate-700 dark:text-slate-300">Deskripsi untuk Tim IT Eksternal</span>
                                <input
                                    type="text"
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="Jelaskan kegunaan data & parameter filter yang didukung..."
                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                />
                            </label>

                            <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                                        Query SQL Baca-Saja (Gunakan <code className="font-mono text-teal-600 dark:text-teal-400">{'{{nama_param}}'}</code> untuk parameter dinamis)
                                    </span>
                                    <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                                        READ ONLY · Timeout 5 detik
                                    </span>
                                </div>
                                <textarea
                                    rows={9}
                                    required
                                    value={sqlQuery}
                                    onChange={(e) => setSqlQuery(e.target.value)}
                                    spellCheck={false}
                                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-950 text-emerald-300 p-3 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-500"
                                />
                            </div>

                            {/* Parameter Inputs */}
                            {detectedParams.length > 0 && (
                                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-2">
                                    <div className="font-semibold text-slate-700 dark:text-slate-200">
                                        Parameter Terdeteksi (nilai default &amp; uji coba):
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                        {detectedParams.map((p) => (
                                            <label key={p} className="space-y-1">
                                                <span className="font-mono text-[11px] text-teal-700 dark:text-teal-300">
                                                    {`{{${p}}}`}
                                                </span>
                                                <input
                                                    type="text"
                                                    value={testParams[p] ?? ''}
                                                    onChange={(e) =>
                                                        setTestParams((prev) => ({ ...prev, [p]: e.target.value }))
                                                    }
                                                    placeholder="(kosong = semua)"
                                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-white"
                                                />
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                                <button
                                    type="button"
                                    disabled={previewing}
                                    onClick={() => void runPreview()}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-950/60 px-4 py-2 text-xs font-semibold text-teal-800 dark:text-teal-200"
                                >
                                    {previewing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                                    Uji Query &amp; Lihat Hasil
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingEndpoint}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white"
                                >
                                    {savingEndpoint ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                    {editingId ? 'Simpan Perubahan Endpoint' : 'Publikasikan Endpoint'}
                                </button>
                            </div>
                        </form>

                        {/* Live Preview Table */}
                        {previewResult && (
                            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-[#111827] overflow-hidden">
                                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-emerald-50/70 dark:bg-emerald-950/20 flex items-center justify-between text-xs">
                                    <span className="font-bold text-emerald-800 dark:text-emerald-200">
                                        Hasil Uji Query: {previewResult.row_count} baris ({previewResult.duration_ms} ms)
                                    </span>
                                    <span className="text-[11px] text-slate-500">Preview maks. 50 baris</span>
                                </div>
                                <div className="overflow-x-auto max-h-72">
                                    <table className="w-full text-left border-collapse text-[11px] font-mono">
                                        <thead>
                                            <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                                                {previewResult.columns.map((c) => (
                                                    <th key={c} className="px-3 py-2 whitespace-nowrap">
                                                        {c}
                                                    </th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                            {previewResult.rows.length === 0 ? (
                                                <tr>
                                                    <td
                                                        colSpan={Math.max(1, previewResult.columns.length)}
                                                        className="px-3 py-6 text-center text-slate-500 font-sans"
                                                    >
                                                        Query valid dan berjalan sukses, tetapi belum ada baris data yang cocok.
                                                    </td>
                                                </tr>
                                            ) : (
                                                previewResult.rows.map((row, idx) => (
                                                    <tr key={idx}>
                                                        {previewResult.columns.map((c) => (
                                                            <td key={c} className="px-3 py-1.5 whitespace-nowrap text-slate-800 dark:text-slate-200">
                                                                {row[c] === null || row[c] === undefined
                                                                    ? '—'
                                                                    : typeof row[c] === 'object'
                                                                      ? JSON.stringify(row[c])
                                                                      : String(row[c])}
                                                            </td>
                                                        ))}
                                                    </tr>
                                                ))
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {/* Copyable Integration Docs for External IT */}
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3 text-xs">
                            <h3 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                                <Terminal className="w-4 h-4 text-teal-500" /> Panduan Integrasi untuk IT Eksternal
                            </h3>
                            <div className="space-y-2">
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <span className="text-[11px] font-semibold text-slate-500">URL Endpoint (GET / POST JSON)</span>
                                        <button
                                            type="button"
                                            onClick={() => copyText('url', fullEndpointUrl)}
                                            className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                                        >
                                            {copiedCode === 'url' ? 'Tersalin!' : 'Salin URL'}
                                        </button>
                                    </div>
                                    <code className="block rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 font-mono text-[11px] text-slate-900 dark:text-teal-300 break-all">
                                        GET {fullEndpointUrl}
                                    </code>
                                </div>
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <span className="text-[11px] font-semibold text-slate-500">Contoh cURL</span>
                                        <button
                                            type="button"
                                            onClick={() => copyText('curl', curlExample)}
                                            className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                                        >
                                            {copiedCode === 'curl' ? 'Tersalin!' : 'Salin cURL'}
                                        </button>
                                    </div>
                                    <pre className="rounded-lg bg-slate-950 text-slate-100 p-2.5 font-mono text-[11px] overflow-x-auto">
                                        {curlExample}
                                    </pre>
                                </div>
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <span className="text-[11px] font-semibold text-slate-500">Contoh PowerShell (Windows / Excel / ERP)</span>
                                        <button
                                            type="button"
                                            onClick={() => copyText('ps', psExample)}
                                            className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                                        >
                                            {copiedCode === 'ps' ? 'Tersalin!' : 'Salin PowerShell'}
                                        </button>
                                    </div>
                                    <pre className="rounded-lg bg-slate-950 text-slate-100 p-2.5 font-mono text-[11px] overflow-x-auto">
                                        {psExample}
                                    </pre>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* TAB 2: API Keys */}
            {activeTab === 'keys' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                            <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 uppercase">
                                    <th className="px-4 py-3">Nama Penerima / Sistem</th>
                                    <th className="px-4 py-3">Prefix Kunci</th>
                                    <th className="px-4 py-3">Hak Akses Endpoint</th>
                                    <th className="px-4 py-3 text-right">Total Request</th>
                                    <th className="px-4 py-3">Status</th>
                                    <th className="px-4 py-3 text-right">Aksi</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {keys.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                                            Belum ada API Key. Klik <strong>Buat API Key Baru</strong> di kanan atas untuk memberikan akses aman ke tim IT eksternal.
                                        </td>
                                    </tr>
                                ) : (
                                    keys.map((k) => (
                                        <tr key={k.id}>
                                            <td className="px-4 py-3">
                                                <div className="font-semibold text-slate-900 dark:text-white">{k.name}</div>
                                                {k.description && (
                                                    <div className="text-[11px] text-slate-500">{k.description}</div>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 font-mono text-teal-700 dark:text-teal-300">
                                                {k.key_prefix}
                                            </td>
                                            <td className="px-4 py-3">
                                                {k.allowed_endpoints?.length ? (
                                                    <div className="flex flex-wrap gap-1">
                                                        {k.allowed_endpoints.map((s) => (
                                                            <span
                                                                key={s}
                                                                className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px]"
                                                            >
                                                                {s}
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                                                        Semua Endpoint Aktif
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-right font-mono">
                                                <div>{k.request_count.toLocaleString('id-ID')}</div>
                                                {k.last_used_at && (
                                                    <div className="text-[10px] text-slate-400">
                                                        {new Date(k.last_used_at).toLocaleString('id-ID')}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span
                                                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                                        k.is_active
                                                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                                            : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                                    }`}
                                                >
                                                    {k.is_active ? 'Aktif' : 'Nonaktif'}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right whitespace-nowrap">
                                                <div className="inline-flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => void toggleKey(k)}
                                                        title={k.is_active ? 'Nonaktifkan API Key' : 'Aktifkan API Key'}
                                                        className="rounded-lg border border-slate-300 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                                    >
                                                        <Power className="w-3.5 h-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => void deleteKey(k)}
                                                        title="Cabut & Hapus Permanen"
                                                        className="rounded-lg border border-rose-500/40 p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* TAB 3: Access Logs */}
            {activeTab === 'logs' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                            <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 uppercase">
                                    <th className="px-4 py-3">Waktu</th>
                                    <th className="px-4 py-3">API Key</th>
                                    <th className="px-4 py-3">Endpoint</th>
                                    <th className="px-4 py-3">Status</th>
                                    <th className="px-4 py-3 text-right">Baris / Durasi</th>
                                    <th className="px-4 py-3">IP Pengakses</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {logs.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                                            Belum ada riwayat panggilan API eksternal.
                                        </td>
                                    </tr>
                                ) : (
                                    logs.map((l) => (
                                        <tr key={l.id}>
                                            <td className="px-4 py-2.5 font-mono text-[11px] whitespace-nowrap">
                                                {new Date(l.created_at).toLocaleString('id-ID')}
                                            </td>
                                            <td className="px-4 py-2.5">
                                                <div className="font-semibold text-slate-900 dark:text-white">
                                                    {l.api_key_name || '—'}
                                                </div>
                                                <div className="font-mono text-[10px] text-slate-400">{l.key_prefix}</div>
                                            </td>
                                            <td className="px-4 py-2.5 font-mono text-teal-700 dark:text-teal-300">
                                                /v1/{l.endpoint_slug}
                                            </td>
                                            <td className="px-4 py-2.5">
                                                <span
                                                    className={`rounded px-2 py-0.5 font-mono font-bold text-[11px] ${
                                                        l.status_code < 300
                                                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                                            : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                                    }`}
                                                >
                                                    {l.status_code}
                                                </span>
                                            </td>
                                            <td className="px-4 py-2.5 text-right font-mono">
                                                {l.row_count} baris · {l.duration_ms} ms
                                            </td>
                                            <td className="px-4 py-2.5 font-mono text-slate-500">{l.ip_address}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Create API Key Modal */}
            {keyModalOpen && (
                <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
                    <div
                        ref={keyModalRef}
                        role="dialog"
                        aria-modal="true"
                        tabIndex={-1}
                        className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden focus:outline-none"
                    >
                        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                            <h2 className="text-base font-bold text-slate-900 dark:text-white">Buat API Key Baru</h2>
                            <button
                                type="button"
                                onClick={() => setKeyModalOpen(false)}
                                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                        <form onSubmit={(e) => void handleCreateKey(e)} className="p-5 space-y-4 text-xs">
                            <label className="block space-y-1">
                                <span className="font-semibold text-slate-700 dark:text-slate-200">
                                    Nama Penerima / Aplikasi IT *
                                </span>
                                <input
                                    type="text"
                                    required
                                    placeholder="Contoh: Power BI Management / ERP SAP Connector"
                                    value={keyName}
                                    onChange={(e) => setKeyName(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                />
                            </label>
                            <label className="block space-y-1">
                                <span className="font-semibold text-slate-700 dark:text-slate-200">Catatan / PIC IT</span>
                                <input
                                    type="text"
                                    placeholder="Opsional: nama PIC IT & tujuan penarikan data"
                                    value={keyDesc}
                                    onChange={(e) => setKeyDesc(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                />
                            </label>
                            <label className="block space-y-1">
                                <span className="font-semibold text-slate-700 dark:text-slate-200">Masa Berlaku</span>
                                <select
                                    value={keyExpiresDays}
                                    onChange={(e) => setKeyExpiresDays(Number(e.target.value))}
                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                >
                                    <option value={0}>Tidak Ada Batas Waktu (Sampai Dicabut)</option>
                                    <option value={30}>30 Hari</option>
                                    <option value={90}>90 Hari</option>
                                    <option value={365}>1 Tahun</option>
                                </select>
                            </label>
                            <div className="space-y-1.5">
                                <span className="font-semibold text-slate-700 dark:text-slate-200 block">
                                    Batasi Endpoint (kosongkan = boleh akses semua endpoint aktif)
                                </span>
                                <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 p-2 space-y-1">
                                    {endpoints.map((ep) => {
                                        const checked = keyAllowedSlugs.includes(ep.slug);
                                        return (
                                            <label key={ep.id} className="flex items-center gap-2 text-xs cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() =>
                                                        setKeyAllowedSlugs((prev) =>
                                                            checked
                                                                ? prev.filter((s) => s !== ep.slug)
                                                                : [...prev, ep.slug]
                                                        )
                                                    }
                                                    className="rounded border-slate-400 text-teal-600"
                                                />
                                                <span className="font-mono text-teal-700 dark:text-teal-300">
                                                    {ep.slug}
                                                </span>
                                                <span className="text-slate-500 truncate">— {ep.name}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>
                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                                <button
                                    type="button"
                                    disabled={creatingKey}
                                    onClick={() => setKeyModalOpen(false)}
                                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold text-slate-700 dark:text-slate-200"
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={creatingKey}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 px-4 py-2 font-semibold text-white"
                                >
                                    {creatingKey && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                    Generate API Key
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};
