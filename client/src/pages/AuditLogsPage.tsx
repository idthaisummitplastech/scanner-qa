import React, { useCallback, useEffect, useState } from 'react';
import {
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    Loader2,
    RotateCcw,
    ScrollText,
    Search,
} from 'lucide-react';
import { apiRequest } from '../utils/api';

interface AuditRow {
    id: number;
    actor_user_id: number | null;
    actor_name: string | null;
    actor_username: string | null;
    action: string;
    entity_type: string;
    entity_id: string | null;
    before_value: unknown;
    after_value: unknown;
    created_at: string;
}

export const AuditLogsPage: React.FC = () => {
    const [items, setItems] = useState<AuditRow[]>([]);
    const [actions, setActions] = useState<string[]>([]);
    const [entityTypes, setEntityTypes] = useState<string[]>([]);
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [expandedId, setExpandedId] = useState<number | null>(null);

    const [filterAction, setFilterAction] = useState('');
    const [filterEntity, setFilterEntity] = useState('');
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [search, setSearch] = useState('');

    const fetchLogs = useCallback(async () => {
        setLoading(true);
        setErrorMsg(null);
        try {
            const params = new URLSearchParams({ page: String(page), limit: '20' });
            if (filterAction) params.set('action', filterAction);
            if (filterEntity) params.set('entity_type', filterEntity);
            if (fromDate) params.set('from_date', fromDate);
            if (toDate) params.set('to_date', toDate);
            if (search.trim()) params.set('search', search.trim());

            const res = await apiRequest<{
                items: AuditRow[];
                pagination: { page: number; total: number; total_pages: number };
                filter_options: { actions: string[]; entity_types: string[] };
            }>(`/audit-logs?${params.toString()}`);

            setItems(res.items || []);
            setTotal(res.pagination?.total || 0);
            setTotalPages(res.pagination?.total_pages || 1);
            if (res.filter_options) {
                setActions(res.filter_options.actions || []);
                setEntityTypes(res.filter_options.entity_types || []);
            }
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Audit Log.');
        } finally {
            setLoading(false);
        }
    }, [page, filterAction, filterEntity, fromDate, toDate, search]);

    useEffect(() => {
        void fetchLogs();
    }, [fetchLogs]);

    const formatTime = (iso: string) => {
        try {
            return new Date(iso).toLocaleString('id-ID', {
                dateStyle: 'medium',
                timeStyle: 'medium',
            });
        } catch {
            return iso;
        }
    };

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
            <div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                    <ScrollText className="w-4 h-4" />
                    Jejak Keamanan &amp; Perubahan Sistem
                </div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                    Audit Log Aktivitas
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                    Catatan lengkap seluruh perubahan role, user, data master, input/approval/hapus inspeksi, dan impor Excel.
                </p>
            </div>

            {errorMsg && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
                    {errorMsg}
                </div>
            )}

            {/* Filters */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <div className="space-y-1">
                    <label className="text-[11px] text-slate-500">Cari Aksi / Aktor / ID</label>
                    <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setPage(1);
                            }}
                            placeholder="Cari aktivitas..."
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-1.5"
                        />
                    </div>
                </div>
                <div className="space-y-1">
                    <label className="text-[11px] text-slate-500">Aksi</label>
                    <select
                        value={filterAction}
                        onChange={(e) => {
                            setFilterAction(e.target.value);
                            setPage(1);
                        }}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                    >
                        <option value="">Semua Aksi</option>
                        {actions.map((a) => (
                            <option key={a} value={a}>
                                {a}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="space-y-1">
                    <label className="text-[11px] text-slate-500">Entitas</label>
                    <select
                        value={filterEntity}
                        onChange={(e) => {
                            setFilterEntity(e.target.value);
                            setPage(1);
                        }}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                    >
                        <option value="">Semua Entitas</option>
                        {entityTypes.map((e) => (
                            <option key={e} value={e}>
                                {e}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="space-y-1">
                    <label className="text-[11px] text-slate-500">Dari Tanggal</label>
                    <input
                        type="date"
                        value={fromDate}
                        onChange={(e) => {
                            setFromDate(e.target.value);
                            setPage(1);
                        }}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                    />
                </div>
                <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1">
                        <label className="text-[11px] text-slate-500">Sampai Tanggal</label>
                        <input
                            type="date"
                            value={toDate}
                            onChange={(e) => {
                                setToDate(e.target.value);
                                setPage(1);
                            }}
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                        />
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            setFilterAction('');
                            setFilterEntity('');
                            setFromDate('');
                            setToDate('');
                            setSearch('');
                            setPage(1);
                        }}
                        title="Reset Filter"
                        className="rounded-xl border border-slate-300 dark:border-slate-700 p-2 text-slate-500 hover:text-teal-500"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>

            {/* Table */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                        <thead>
                            <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                                <th className="px-4 py-3">Waktu</th>
                                <th className="px-4 py-3">Aktor</th>
                                <th className="px-4 py-3">Aksi</th>
                                <th className="px-4 py-3">Entitas &amp; ID</th>
                                <th className="px-4 py-3 text-right">Rincian Perubahan</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {loading ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-10 text-center">
                                        <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-teal-500" />
                                        Memuat audit log...
                                    </td>
                                </tr>
                            ) : items.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                                        Tidak ada catatan audit pada filter ini.
                                    </td>
                                </tr>
                            ) : (
                                items.map((row) => {
                                    const isOpen = expandedId === row.id;
                                    return (
                                        <React.Fragment key={row.id}>
                                            <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                                                <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                                                    {formatTime(row.created_at)}
                                                </td>
                                                <td className="px-4 py-3">
                                                    <div className="font-medium text-slate-900 dark:text-white">
                                                        {row.actor_name || 'Sistem'}
                                                    </div>
                                                    {row.actor_username && (
                                                        <div className="text-[11px] text-slate-400">
                                                            @{row.actor_username}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span className="font-mono rounded-md bg-teal-500/10 text-teal-700 dark:text-teal-300 px-2 py-0.5 text-[11px] font-semibold">
                                                        {row.action}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300">
                                                    {row.entity_type}
                                                    {row.entity_id ? ` #${row.entity_id}` : ''}
                                                </td>
                                                <td className="px-4 py-3 text-right">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setExpandedId((prev) =>
                                                                prev === row.id ? null : row.id
                                                            )
                                                        }
                                                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                                                    >
                                                        {isOpen ? (
                                                            <>
                                                                <ChevronUp className="w-3.5 h-3.5" /> Tutup
                                                            </>
                                                        ) : (
                                                            <>
                                                                <ChevronDown className="w-3.5 h-3.5" /> Lihat JSON
                                                            </>
                                                        )}
                                                    </button>
                                                </td>
                                            </tr>
                                            {isOpen && (
                                                <tr className="bg-slate-50/70 dark:bg-slate-900/60">
                                                    <td colSpan={5} className="px-4 py-3">
                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                                                            <div>
                                                                <div className="font-semibold text-slate-500 mb-1">
                                                                    Before
                                                                </div>
                                                                <pre className="rounded-xl bg-slate-900 text-slate-200 p-3 overflow-auto max-h-60 font-mono">
                                                                    {JSON.stringify(row.before_value, null, 2)}
                                                                </pre>
                                                            </div>
                                                            <div>
                                                                <div className="font-semibold text-teal-500 mb-1">
                                                                    After
                                                                </div>
                                                                <pre className="rounded-xl bg-slate-900 text-slate-200 p-3 overflow-auto max-h-60 font-mono">
                                                                    {JSON.stringify(row.after_value, null, 2)}
                                                                </pre>
                                                            </div>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </React.Fragment>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-500">
                    <span>
                        Halaman {page} dari {totalPages} · Total {total.toLocaleString('id-ID')} entri
                    </span>
                    <div className="flex gap-1.5">
                        <button
                            type="button"
                            disabled={page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 p-1.5 disabled:opacity-40"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            disabled={page >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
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
