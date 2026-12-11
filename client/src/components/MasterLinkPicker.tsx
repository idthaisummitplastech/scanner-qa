import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertCircle,
    Check,
    CheckCircle2,
    Loader2,
    QrCode,
    Search,
    X,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { QrBarcodeScannerModal } from './QrBarcodeScannerModal';

export interface LinkOptionItem {
    id: number;
    code: string;
    label: string;
    meta?: string;
}

interface MasterLinkPickerProps {
    title: string;
    helperText?: string;
    placeholder?: string;
    mode: 'local' | 'server_parts';
    lookupKind: 'part' | 'subpart' | 'ng_type' | 'area';
    plant?: 'KIIC' | 'GIIC';
    options?: LinkOptionItem[];
    selectedIds: number[];
    initialSelectedItems?: LinkOptionItem[];
    onChange: (nextIds: number[], nextItems: LinkOptionItem[]) => void;
}

export const MasterLinkPicker: React.FC<MasterLinkPickerProps> = ({
    title,
    helperText,
    placeholder = 'Cari nama/kode atau scan QR/Barcode lalu Enter...',
    mode,
    lookupKind,
    plant,
    options = [],
    selectedIds,
    initialSelectedItems = [],
    onChange,
}) => {
    const [searchText, setSearchText] = useState('');
    const [serverItems, setServerItems] = useState<LinkOptionItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [scanningCode, setScanningCode] = useState(false);
    const [cameraOpen, setCameraOpen] = useState(false);
    const [scanNotice, setScanNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
    const [itemRegistry, setItemRegistry] = useState<Record<number, LinkOptionItem>>({});
    const searchInputRef = useRef<HTMLInputElement>(null);

    // Seed registry from initialSelectedItems and local options
    useEffect(() => {
        setItemRegistry((prev) => {
            const next = { ...prev };
            let changed = false;
            for (const item of [...initialSelectedItems, ...options]) {
                if (!next[item.id] || (!next[item.id].label && item.label)) {
                    next[item.id] = item;
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [initialSelectedItems, options]);

    // Debounced server search for Parts (covers all 1,300+ parts without 100-item truncation)
    const fetchServerParts = useCallback(
        async (q: string) => {
            if (mode !== 'server_parts') return;
            setLoading(true);
            try {
                const params = new URLSearchParams({
                    limit: '30',
                    active: 'true',
                });
                if (plant) params.set('plant', plant);
                if (q.trim()) params.set('search', q.trim());
                const res = await apiRequest<{
                    items: Array<{
                        id: number;
                        part_number: string;
                        check_area_code?: string;
                        material_description?: string;
                        model?: string;
                        customer?: string;
                    }>;
                }>(`/master/parts?${params.toString()}`);
                const mapped: LinkOptionItem[] = (res.items || []).map((p) => ({
                    id: p.id,
                    code: p.part_number,
                    label: p.material_description || p.part_number,
                    meta: [p.check_area_code, p.model, p.customer].filter(Boolean).join(' · '),
                }));
                setServerItems(mapped);
                setItemRegistry((prev) => {
                    const next = { ...prev };
                    for (const item of mapped) next[item.id] = item;
                    return next;
                });
            } catch {
                // Keep previous results on transient failure
            } finally {
                setLoading(false);
            }
        },
        [mode, plant]
    );

    useEffect(() => {
        if (mode !== 'server_parts') return;
        const timer = window.setTimeout(() => {
            void fetchServerParts(searchText);
        }, searchText.trim() ? 200 : 0);
        return () => window.clearTimeout(timer);
    }, [mode, searchText, fetchServerParts]);

    const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

    const selectedItems = useMemo<LinkOptionItem[]>(
        () =>
            selectedIds.map(
                (id) =>
                    itemRegistry[id] || {
                        id,
                        code: `#${id}`,
                        label: `Item #${id}`,
                    }
            ),
        [selectedIds, itemRegistry]
    );

    const visibleOptions = useMemo<LinkOptionItem[]>(() => {
        if (mode === 'server_parts') return serverItems;
        const q = searchText.trim().toLowerCase();
        if (!q) return options;
        return options.filter(
            (opt) =>
                opt.code.toLowerCase().includes(q) ||
                opt.label.toLowerCase().includes(q) ||
                (opt.meta && opt.meta.toLowerCase().includes(q))
        );
    }, [mode, serverItems, options, searchText]);

    const commitIds = useCallback(
        (nextIds: number[], extraItems: LinkOptionItem[] = []) => {
            const mergedReg = { ...itemRegistry };
            for (const it of extraItems) mergedReg[it.id] = it;
            if (extraItems.length) {
                setItemRegistry(mergedReg);
            }
            const dedup = [...new Set(nextIds)];
            const itemsList = dedup.map(
                (id) => mergedReg[id] || { id, code: `#${id}`, label: `Item #${id}` }
            );
            onChange(dedup, itemsList);
        },
        [itemRegistry, onChange]
    );

    const toggleOption = (item: LinkOptionItem) => {
        if (selectedSet.has(item.id)) {
            commitIds(selectedIds.filter((id) => id !== item.id));
        } else {
            commitIds([...selectedIds, item.id], [item]);
        }
    };

    const addOptionIfMissing = useCallback(
        (item: LinkOptionItem): boolean => {
            if (selectedSet.has(item.id)) return false;
            commitIds([...selectedIds, item.id], [item]);
            return true;
        },
        [selectedSet, selectedIds, commitIds]
    );

    const resolveScannedCode = useCallback(
        async (rawCode: string) => {
            const code = rawCode.trim();
            if (!code) return;
            setScanningCode(true);
            setScanNotice(null);

            try {
                // Fast local exact check first when in local mode
                if (mode === 'local') {
                    const lower = code.toLowerCase();
                    const exactLocal = options.find(
                        (o) => o.code.toLowerCase() === lower || o.label.toLowerCase() === lower
                    );
                    if (exactLocal) {
                        const added = addOptionIfMissing(exactLocal);
                        setScanNotice({
                            type: 'ok',
                            text: added
                                ? `${exactLocal.code} (${exactLocal.label}) berhasil ditautkan.`
                                : `${exactLocal.code} sudah tertaut.`,
                        });
                        setSearchText('');
                        return;
                    }
                }

                // Server barcode / QR lookup
                const params = new URLSearchParams({
                    kind: lookupKind,
                    code,
                });
                if (plant && lookupKind !== 'area') params.set('plant', plant);
                const res = await apiRequest<{
                    match_type: 'none' | 'exact' | 'multiple';
                    items: Array<Record<string, unknown>>;
                }>(`/master/lookup-code?${params.toString()}`);

                const mapped: LinkOptionItem[] = (res.items || []).map((row) => {
                    if (lookupKind === 'part') {
                        return {
                            id: Number(row.id),
                            code: String(row.part_number || ''),
                            label: String(row.material_description || row.part_number || ''),
                            meta: [row.check_area_code, row.model, row.customer]
                                .filter(Boolean)
                                .join(' · '),
                        };
                    }
                    return {
                        id: Number(row.id),
                        code: String(row.code || ''),
                        label: String(row.name || row.code || ''),
                        meta: row.ng_group
                            ? String(row.ng_group)
                            : row.site_plant
                              ? String(row.site_plant)
                              : row.plant
                                ? String(row.plant)
                                : undefined,
                    };
                });

                if (mapped.length === 0) {
                    setScanNotice({
                        type: 'err',
                        text: `Kode "${code}" tidak ditemukan di Data Master.`,
                    });
                    return;
                }

                if (mapped.length === 1) {
                    const target = mapped[0];
                    const added = addOptionIfMissing(target);
                    setScanNotice({
                        type: 'ok',
                        text: added
                            ? `${target.code} (${target.label}) berhasil ditautkan.`
                            : `${target.code} sudah tertaut.`,
                    });
                    setSearchText('');
                    return;
                }

                // Multiple variants share same part number (e.g. different Check Areas) -> show them in list
                if (mode === 'server_parts') {
                    setServerItems(mapped);
                }
                setSearchText(code);
                setScanNotice({
                    type: 'ok',
                    text: `Ditemukan ${mapped.length} item cocok untuk "${code}". Pilih di daftar bawah atau klik Pilih Semua Hasil.`,
                });
            } catch (err) {
                setScanNotice({
                    type: 'err',
                    text: err instanceof Error ? err.message : 'Gagal mencocokkan kode scan.',
                });
            } finally {
                setScanningCode(false);
            }
        },
        [mode, options, lookupKind, plant, addOptionIfMissing]
    );

    const selectAllVisible = () => {
        if (!visibleOptions.length) return;
        const allSelected = visibleOptions.every((v) => selectedSet.has(v.id));
        if (allSelected) {
            const visibleSet = new Set(visibleOptions.map((v) => v.id));
            commitIds(selectedIds.filter((id) => !visibleSet.has(id)));
        } else {
            commitIds([...selectedIds, ...visibleOptions.map((v) => v.id)], visibleOptions);
        }
    };

    const allVisibleSelected =
        visibleOptions.length > 0 && visibleOptions.every((v) => selectedSet.has(v.id));

    return (
        <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {title}{' '}
                        <span className="ml-1 inline-flex items-center px-1.5 py-0.5 rounded-md bg-teal-100 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 font-mono text-[10px]">
                            {selectedIds.length} tertaut
                        </span>
                    </p>
                    {helperText && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {helperText}
                        </p>
                    )}
                </div>
                {selectedIds.length > 0 && (
                    <button
                        type="button"
                        onClick={() => commitIds([])}
                        className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline shrink-0"
                    >
                        Hapus Semua
                    </button>
                )}
            </div>

            {/* Selected Pills */}
            {selectedItems.length > 0 && (
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded-lg bg-white dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
                    {selectedItems.map((item) => (
                        <span
                            key={item.id}
                            title={`${item.code} — ${item.label}${item.meta ? ` (${item.meta})` : ''}`}
                            className="inline-flex items-center gap-1 rounded-md bg-teal-50 dark:bg-teal-950/60 border border-teal-300 dark:border-teal-700/70 px-2 py-0.5 text-[11px] text-teal-900 dark:text-teal-200 max-w-[230px]"
                        >
                            <span className="font-mono font-bold shrink-0">{item.code}</span>
                            {item.label && item.label !== item.code && (
                                <span className="truncate opacity-80">· {item.label}</span>
                            )}
                            <button
                                type="button"
                                aria-label={`Lepas ${item.code}`}
                                onClick={() => commitIds(selectedIds.filter((id) => id !== item.id))}
                                className="ml-0.5 rounded hover:bg-teal-200 dark:hover:bg-teal-800 p-0.5 shrink-0"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    ))}
                </div>
            )}

            {/* Search + Hardware Scanner + Camera QR Button */}
            <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                        ref={searchInputRef}
                        type="text"
                        value={searchText}
                        onChange={(e) => {
                            setSearchText(e.target.value);
                            if (scanNotice) setScanNotice(null);
                        }}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                if (searchText.trim()) {
                                    void resolveScannedCode(searchText);
                                }
                            }
                        }}
                        placeholder={placeholder}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-8 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
                    />
                    {(loading || scanningCode) && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500 absolute right-2.5 top-1/2 -translate-y-1/2" />
                    )}
                </div>
                <button
                    type="button"
                    onClick={() => {
                        setScanNotice(null);
                        setCameraOpen(true);
                    }}
                    title="Scan QR Code / Barcode pakai kamera"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/60 bg-teal-600 hover:bg-teal-500 px-2.5 py-1.5 text-xs font-semibold text-white shrink-0 transition"
                >
                    <QrCode className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Scan QR</span>
                </button>
            </div>

            {scanNotice && (
                <div
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium flex items-center gap-1.5 border ${
                        scanNotice.type === 'ok'
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-50 dark:bg-rose-950/40 border-rose-500/40 text-rose-700 dark:text-rose-300'
                    }`}
                >
                    {scanNotice.type === 'ok' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{scanNotice.text}</span>
                </div>
            )}

            {/* Quick Select Bar + Scrollable Results */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/70 overflow-hidden">
                {visibleOptions.length > 0 && (
                    <div className="px-2.5 py-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] bg-slate-50/70 dark:bg-slate-900/60">
                        <span className="text-slate-500 dark:text-slate-400">
                            Menampilkan {visibleOptions.length} hasil
                            {mode === 'server_parts' ? ' (ketik / scan untuk cari lebih spesifik)' : ''}
                        </span>
                        <button
                            type="button"
                            onClick={selectAllVisible}
                            className="font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                        >
                            {allVisibleSelected ? 'Batal Pilih Hasil' : 'Pilih Semua Hasil'}
                        </button>
                    </div>
                )}
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                    {loading && visibleOptions.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                            <Loader2 className="w-3.5 h-3.5 animate-spin inline mr-1.5 text-teal-500" />
                            Mencari data...
                        </div>
                    ) : visibleOptions.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                            Tidak ada item yang cocok. Coba kata kunci lain atau scan barcode.
                        </div>
                    ) : (
                        visibleOptions.map((item) => {
                            const checked = selectedSet.has(item.id);
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => toggleOption(item)}
                                    className={`w-full text-left px-2.5 py-2 flex items-center gap-2.5 text-xs transition-colors ${
                                        checked
                                            ? 'bg-teal-50/70 dark:bg-teal-500/10'
                                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                    }`}
                                >
                                    <span
                                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                            checked
                                                ? 'bg-teal-600 border-teal-600 text-white'
                                                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                                        }`}
                                    >
                                        {checked && <Check className="w-3 h-3" />}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">
                                                {item.code}
                                            </span>
                                            {item.label && item.label !== item.code && (
                                                <span className="text-slate-600 dark:text-slate-300 truncate">
                                                    {item.label}
                                                </span>
                                            )}
                                        </div>
                                        {item.meta && (
                                            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                                {item.meta}
                                            </p>
                                        )}
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>
            </div>

            <QrBarcodeScannerModal
                isOpen={cameraOpen}
                title={`Scan QR / Barcode — ${title}`}
                subtitle="Pindai satu atau beberapa label secara beruntun untuk langsung menautkan."
                continuous
                statusMessage={scanNotice}
                onScan={(code) => resolveScannedCode(code)}
                onClose={() => setCameraOpen(false)}
            />
        </div>
    );
};
