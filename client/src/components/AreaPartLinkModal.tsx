import React, { useCallback, useEffect, useState } from 'react';
import {
    AlertCircle,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Loader2,
    Plus,
    QrCode,
    Search,
    Trash2,
    X,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { QrBarcodeScannerModal } from './QrBarcodeScannerModal';

interface AreaSummary {
    id: number;
    code: string;
    name: string;
    plant: string;
    site_plant?: string;
}

interface LinkedPartRow {
    id: number;
    part_number: string;
    check_area_code: string;
    material_description: string;
    model: string;
    customer: string;
    plant?: string;
    is_active: boolean;
}

interface AreaPartLinkModalProps {
    area: AreaSummary;
    plant: 'KIIC' | 'GIIC';
    onClose: () => void;
    onChanged: () => void;
}

export const AreaPartLinkModal: React.FC<AreaPartLinkModalProps> = ({
    area,
    plant,
    onClose,
    onChanged,
}) => {
    const [linkedParts, setLinkedParts] = useState<LinkedPartRow[]>([]);
    const [linkedTotal, setLinkedTotal] = useState(0);
    const [linkedPage, setLinkedPage] = useState(1);
    const [linkedSearch, setLinkedSearch] = useState('');
    const [loadingLinked, setLoadingLinked] = useState(false);

    const [addQuery, setAddQuery] = useState('');
    const [candidates, setCandidates] = useState<LinkedPartRow[]>([]);
    const [loadingCandidates, setLoadingCandidates] = useState(false);
    const [mutating, setMutating] = useState(false);
    const [cameraOpen, setCameraOpen] = useState(false);
    const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

    const loadLinked = useCallback(async () => {
        setLoadingLinked(true);
        try {
            const qs = new URLSearchParams({ page: String(linkedPage), limit: '20' });
            if (linkedSearch.trim()) qs.set('search', linkedSearch.trim());
            const res = await apiRequest<{ items: LinkedPartRow[]; total: number }>(
                `/master/areas/${area.id}/parts?${qs.toString()}`
            );
            setLinkedParts(res.items || []);
            setLinkedTotal(res.total || 0);
        } catch (err) {
            setNotice({
                type: 'err',
                text: err instanceof Error ? err.message : 'Gagal memuat daftar part tertaut.',
            });
        } finally {
            setLoadingLinked(false);
        }
    }, [area.id, linkedPage, linkedSearch]);

    useEffect(() => {
        void loadLinked();
    }, [loadLinked]);

    const searchCandidates = useCallback(
        async (q: string) => {
            const clean = q.trim();
            if (!clean) {
                setCandidates([]);
                return;
            }
            setLoadingCandidates(true);
            try {
                const qs = new URLSearchParams({
                    search: clean,
                    limit: '15',
                    active: 'true',
                });
                // For CUSTOMER areas allow searching across both KIIC & GIIC parts
                if (area.site_plant !== 'CUSTOMER') {
                    qs.set('plant', plant);
                }
                const res = await apiRequest<{ items: LinkedPartRow[] }>(
                    `/master/parts?${qs.toString()}`
                );
                setCandidates(res.items || []);
            } catch {
                /* ignore transient search errors */
            } finally {
                setLoadingCandidates(false);
            }
        },
        [area.site_plant, plant]
    );

    useEffect(() => {
        const timer = window.setTimeout(() => {
            void searchCandidates(addQuery);
        }, 200);
        return () => window.clearTimeout(timer);
    }, [addQuery, searchCandidates]);

    const linkParts = useCallback(
        async (partIds: number[], labelText?: string) => {
            if (!partIds.length || mutating) return;
            setMutating(true);
            setNotice(null);
            try {
                const res = await apiRequest<{ added_count: number; linked_parts_count: number }>(
                    `/master/areas/${area.id}/parts`,
                    {
                        method: 'POST',
                        body: JSON.stringify({ add_part_ids: partIds }),
                    }
                );
                setNotice({
                    type: 'ok',
                    text:
                        res.added_count > 0
                            ? `${labelText || `${res.added_count} part`} berhasil ditautkan ke ${area.name} (total ${res.linked_parts_count} part).`
                            : `${labelText || 'Part'} sudah tertaut di ${area.name}.`,
                });
                await loadLinked();
                onChanged();
            } catch (err) {
                setNotice({
                    type: 'err',
                    text: err instanceof Error ? err.message : 'Gagal menautkan part.',
                });
            } finally {
                setMutating(false);
            }
        },
        [area.id, area.name, mutating, loadLinked, onChanged]
    );

    const unlinkPart = async (part: LinkedPartRow) => {
        if (mutating) return;
        setMutating(true);
        setNotice(null);
        try {
            await apiRequest(`/master/areas/${area.id}/parts`, {
                method: 'POST',
                body: JSON.stringify({ remove_part_ids: [part.id] }),
            });
            setNotice({
                type: 'ok',
                text: `${part.part_number} dilepas dari ${area.name}.`,
            });
            await loadLinked();
            onChanged();
        } catch (err) {
            setNotice({
                type: 'err',
                text: err instanceof Error ? err.message : 'Gagal melepas tautan part.',
            });
        } finally {
            setMutating(false);
        }
    };

    const resolveScanPart = useCallback(
        async (rawCode: string) => {
            const code = rawCode.trim();
            if (!code) return;
            setNotice(null);
            try {
                const qs = new URLSearchParams({ kind: 'part', code });
                if (area.site_plant !== 'CUSTOMER') qs.set('plant', plant);
                const res = await apiRequest<{
                    items: LinkedPartRow[];
                }>(`/master/lookup-code?${qs.toString()}`);
                const items = res.items || [];
                if (items.length === 0) {
                    setNotice({
                        type: 'err',
                        text: `Part dengan kode "${code}" tidak ditemukan.`,
                    });
                    return;
                }
                if (items.length === 1) {
                    await linkParts([items[0].id], items[0].part_number);
                    setAddQuery('');
                    setCandidates([]);
                    return;
                }
                setCandidates(items);
                setAddQuery(code);
                setNotice({
                    type: 'ok',
                    text: `Ditemukan ${items.length} varian part untuk "${code}". Klik + Tautkan di daftar bawah.`,
                });
            } catch (err) {
                setNotice({
                    type: 'err',
                    text: err instanceof Error ? err.message : 'Gagal mencocokkan barcode part.',
                });
            }
        },
        [area.site_plant, plant, linkParts]
    );

    const linkedIdSet = new Set(linkedParts.map((p) => p.id));

    return (
        <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-black/80 p-4 flex items-start justify-center overflow-y-auto"
            onClick={onClose}
        >
            <div
                className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 p-5 space-y-4 my-4 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                            Tautkan Part ke Area: {area.name}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Kode: <span className="font-mono font-semibold">{area.code}</span> &middot;{' '}
                            <strong className="text-teal-700 dark:text-teal-300">
                                {linkedTotal.toLocaleString('id-ID')} part tertaut
                            </strong>
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Tutup modal tautan area"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Add Part via Search / Hardware Scan / Camera QR */}
                <div className="rounded-xl border border-teal-500/30 bg-teal-50/50 dark:bg-teal-950/20 p-3 space-y-2.5">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Tambah Part (Cari atau Scan QR / Barcode)
                    </p>
                    <div className="flex items-center gap-2">
                        <div className="relative flex-1 min-w-0">
                            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                type="text"
                                value={addQuery}
                                onChange={(e) => setAddQuery(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        if (addQuery.trim()) void resolveScanPart(addQuery);
                                    }
                                }}
                                placeholder="Ketik Part Number / nama atau scan barcode lalu Enter..."
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-8 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                            />
                            {loadingCandidates && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500 absolute right-3 top-1/2 -translate-y-1/2" />
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => setCameraOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 px-3 py-2 text-xs font-semibold text-white shrink-0"
                        >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>Scan QR</span>
                        </button>
                    </div>

                    {candidates.length > 0 && (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 max-h-40 overflow-y-auto">
                            {candidates.map((c) => {
                                const already = linkedIdSet.has(c.id);
                                return (
                                    <div
                                        key={c.id}
                                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5">
                                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                                    {c.part_number}
                                                </span>
                                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                    {c.check_area_code}
                                                </span>
                                            </div>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                {c.material_description || '—'} {c.model ? `· ${c.model}` : ''}
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            disabled={mutating}
                                            onClick={() => void linkParts([c.id], c.part_number)}
                                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold shrink-0 transition ${
                                                already
                                                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                                    : 'bg-teal-600 hover:bg-teal-500 text-white'
                                            }`}
                                        >
                                            <Plus className="w-3 h-3" />
                                            <span>{already ? 'Tertaut' : 'Tautkan'}</span>
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {notice && (
                    <div
                        className={`rounded-xl px-3 py-2 text-xs font-medium flex items-center gap-2 border ${
                            notice.type === 'ok'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-500/40 text-rose-700 dark:text-rose-300'
                        }`}
                    >
                        {notice.type === 'ok' ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                            <AlertCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{notice.text}</span>
                    </div>
                )}

                {/* Currently Linked Parts */}
                <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Daftar Part yang Sudah Tertaut ({linkedTotal.toLocaleString('id-ID')})
                        </p>
                        <input
                            type="text"
                            value={linkedSearch}
                            onChange={(e) => {
                                setLinkedPage(1);
                                setLinkedSearch(e.target.value);
                            }}
                            placeholder="Filter part tertaut..."
                            className="w-full sm:w-56 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                        />
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                        {loadingLinked ? (
                            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                <Loader2 className="w-4 h-4 animate-spin inline mr-1.5 text-teal-500" />
                                Memuat part tertaut...
                            </div>
                        ) : linkedParts.length === 0 ? (
                            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                Belum ada part tertaut yang cocok.
                            </div>
                        ) : (
                            linkedParts.map((p) => (
                                <div
                                    key={p.id}
                                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-mono font-bold text-slate-900 dark:text-white">
                                                {p.part_number}
                                            </span>
                                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                {p.check_area_code}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                            {p.material_description || '—'}{' '}
                                            {p.customer ? `· ${p.customer}` : ''}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={mutating}
                                        onClick={() => void unlinkPart(p)}
                                        title="Lepas part dari area ini"
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            ))
                        )}
                    </div>

                    {linkedTotal > 20 && (
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1">
                            <span>
                                Halaman {linkedPage} &bull; {linkedTotal.toLocaleString('id-ID')} part
                            </span>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    disabled={linkedPage <= 1 || loadingLinked}
                                    onClick={() => setLinkedPage((p) => Math.max(1, p - 1))}
                                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                                >
                                    <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    type="button"
                                    disabled={linkedPage * 20 >= linkedTotal || loadingLinked}
                                    onClick={() => setLinkedPage((p) => p + 1)}
                                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                                >
                                    <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
                    >
                        Selesai
                    </button>
                </div>
            </div>

            <QrBarcodeScannerModal
                isOpen={cameraOpen}
                title={`Scan Part untuk ${area.name}`}
                subtitle="Pindai barcode/QR Part secara beruntun untuk langsung menautkannya ke area ini."
                continuous
                statusMessage={notice}
                onScan={(code) => resolveScanPart(code)}
                onClose={() => setCameraOpen(false)}
            />
        </div>
    );
};
