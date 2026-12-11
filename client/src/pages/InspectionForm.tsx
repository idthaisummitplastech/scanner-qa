import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertCircle,
    Barcode,
    Camera,
    CheckCircle2,
    Copy,
    History,
    ImagePlus,
    Loader2,
    MapPin,
    Plus,
    RotateCcw,
    Save,
    Search,
    Send,
    Trash2,
    X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiRequest } from '../utils/api';
import { generateUuid } from '../utils/browser';
import { useDialogFocus } from '../hooks/useDialogFocus';
import {
    PlacementDetectionResult,
    PlacementPlant,
    PlantCode,
    detectAutoPlantFromGps,
    detectPlantFromGpsOrAccount,
    saveManualPlant,
} from '../utils/plantLocation';
import {
    MAX_INSPECTION_PHOTOS_PER_LINE,
    formatPhotoSizeKb,
    prepareInspectionPhoto,
} from '../utils/imageUpload';

export interface IrqWorkingAreaOption {
    id: number;
    code: string;
    name: string;
    area_type: string;
    plant: string;
    site_plant?: PlacementPlant;
    part_scope_mode: string;
}

export interface IrqShiftOption {
    id: number;
    code: string;
    name: string;
    start_time: string | null;
    end_time: string | null;
}

export interface IrqTypeOption {
    id: number;
    code: string;
    name: string;
    category: string;
}

export interface IrqMethodOption {
    id: number;
    code: string;
    name: string;
}

export interface IrqQGateOption {
    id: number;
    code: string;
    name: string;
    plant: PlantCode;
    working_area_id: number | null;
}

export interface IrqNgTypeOption {
    id: number;
    code: string;
    name: string;
    ng_group: string;
    plant?: 'ALL' | PlantCode;
    mapped_part_ids?: number[];
}

export interface IrqAutoContext {
    working_date: string;
    shift_id: number | null;
    shift_code: string;
    shift_name: string;
    jakarta_date: string;
    jakarta_time: string;
    actor_plant?: PlacementPlant | string;
    customer_working_area_id?: number | null;
    customer_working_area_name?: string | null;
}

export interface IrqOptionsPayload {
    working_areas: IrqWorkingAreaOption[];
    shifts: IrqShiftOption[];
    inspection_types: IrqTypeOption[];
    methods: IrqMethodOption[];
    ng_types: IrqNgTypeOption[];
    qgates?: IrqQGateOption[];
    auto_context?: IrqAutoContext;
}

export interface PartSubpartOption {
    id: number;
    code: string;
    name: string;
}

export interface PartSearchItem {
    id: number;
    plant?: PlantCode;
    part_number: string;
    check_area_code: string;
    material_description: string;
    model: string;
    product_type: string;
    manufactured_by: string;
    customer: string;
    delivery_by?: string;
    supplier_name?: string;
    unique_code: string;
    usage_count?: number;
    subparts?: PartSubpartOption[];
}

export interface LinePhotoDraft {
    localKey: string;
    file: File;
    previewUrl: string;
    sizeBytes: number;
}

export interface FormDefectDraft {
    localKey: string;
    ng_type_id: string;
    ng_qty: string;
    repair_ok_qty: string;
    specified_ng_part: string;
}

export interface FormLineDraft {
    localKey: string;
    method_id: string;
    part_variant_id: number | null;
    part_snapshot: PartSearchItem | null;
    subpart_id: string;
    total_ok: string;
    total_ng: string;
    total_instant_repair: string;
    remarks: string;
    defects: FormDefectDraft[];
    photos: LinePhotoDraft[];
}

export function isSmeMethodOption(method?: { code?: string; name?: string } | null): boolean {
    if (!method) return false;
    return (method.code || '').toUpperCase() === 'SME' || /\bsme\b/i.test(method.name || '');
}

export function buildGroupedNgTypesForPart(
    allNgTypes: IrqNgTypeOption[],
    partVariantId: number | null,
    activePlant?: PlantCode
): [string, IrqNgTypeOption[]][] {
    const filtered = allNgTypes.filter(
        (ng) => !activePlant || !ng.plant || ng.plant === 'ALL' || ng.plant === activePlant
    );
    const groups = new Map<string, IrqNgTypeOption[]>();
    const partSpecific: IrqNgTypeOption[] = [];
    for (const ng of filtered) {
        if (partVariantId && ng.mapped_part_ids?.includes(partVariantId)) {
            partSpecific.push(ng);
        }
        const g = ng.ng_group || 'Lainnya';
        const list = groups.get(g) || [];
        list.push(ng);
        groups.set(g, list);
    }
    const entries = Array.from(groups.entries());
    if (partSpecific.length > 0) {
        return [['Disarankan untuk Part Ini', partSpecific], ...entries];
    }
    return entries;
}

export interface FieldErrorEntry {
    field: string;
    message: string;
    lineIndex?: number;
    defectIndex?: number;
}

function getJakartaTodayIso(): string {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
}

export function createBlankLine(defaultMethodId = ''): FormLineDraft {
    return {
        localKey: generateUuid(),
        method_id: defaultMethodId,
        part_variant_id: null,
        part_snapshot: null,
        subpart_id: '',
        total_ok: '0',
        total_ng: '0',
        total_instant_repair: '0',
        remarks: '',
        defects: [],
        photos: [],
    };
}

export function createBlankDefect(ngQty = '1', repairOkQty = '0'): FormDefectDraft {
    return {
        localKey: generateUuid(),
        ng_type_id: '',
        ng_qty: ngQty,
        repair_ok_qty: repairOkQty,
        specified_ng_part: '',
    };
}

function toIntOrZero(val: string): number {
    if (!/^\d+$/.test(val.trim())) return 0;
    return Number(val.trim());
}

function isStrictIntText(val: string): boolean {
    return /^\d+$/.test(val.trim());
}

export function applyLineNgChange(prev: FormLineDraft, nextVal: string): FormLineDraft {
    const trimmed = nextVal.trim();
    if (trimmed === '') {
        return { ...prev, total_ng: nextVal };
    }
    if (!/^\d+$/.test(trimmed)) {
        return { ...prev, total_ng: nextVal };
    }
    const n = Number(trimmed);
    if (n === 0) {
        return {
            ...prev,
            total_ng: nextVal,
            total_instant_repair: '0',
            defects: [],
        };
    }
    const prevRepair = toIntOrZero(prev.total_instant_repair);
    const clampedRepair = Math.min(prevRepair, n);
    const nextRepairStr =
        prevRepair > n ? String(clampedRepair) : prev.total_instant_repair;
    if (prev.defects.length === 0) {
        return {
            ...prev,
            total_ng: nextVal,
            total_instant_repair: nextRepairStr,
            defects: [createBlankDefect(String(n), String(clampedRepair))],
        };
    }
    if (prev.defects.length === 1) {
        return {
            ...prev,
            total_ng: nextVal,
            total_instant_repair: nextRepairStr,
            defects: [
                {
                    ...prev.defects[0],
                    ng_qty: String(n),
                    repair_ok_qty: String(clampedRepair),
                },
            ],
        };
    }
    return {
        ...prev,
        total_ng: nextVal,
        total_instant_repair: nextRepairStr,
    };
}

export function applyLineRepairChange(prev: FormLineDraft, nextVal: string): FormLineDraft {
    const trimmed = nextVal.trim();
    if (trimmed === '' || !/^\d+$/.test(trimmed)) {
        return { ...prev, total_instant_repair: nextVal };
    }
    if (prev.defects.length === 1) {
        return {
            ...prev,
            total_instant_repair: nextVal,
            defects: [{ ...prev.defects[0], repair_ok_qty: trimmed }],
        };
    }
    return { ...prev, total_instant_repair: nextVal };
}

export function applyDefectRepairChange(
    prev: FormLineDraft,
    defectIndex: number,
    nextVal: string
): FormLineDraft {
    const nextDefects = prev.defects.map((item, j) =>
        j === defectIndex ? { ...item, repair_ok_qty: nextVal } : item
    );
    const trimmed = nextVal.trim();
    if (trimmed === '' || /^\d+$/.test(trimmed)) {
        const sumRepair = nextDefects.reduce((s, d) => s + toIntOrZero(d.repair_ok_qty), 0);
        return {
            ...prev,
            total_instant_repair: String(sumRepair),
            defects: nextDefects,
        };
    }
    return { ...prev, defects: nextDefects };
}

interface PartSelectorProps {
    areaId: string;
    plant?: PlantCode;
    selectedPart: PartSearchItem | null;
    onSelect: (part: PartSearchItem) => void;
    onClear: () => void;
    errorMessage?: string;
    disabledReason?: string;
}

export const PartSelectorField: React.FC<PartSelectorProps> = ({
    areaId,
    plant,
    selectedPart,
    onSelect,
    onClear,
    errorMessage,
    disabledReason,
}) => {
    const isLocked = !areaId || Boolean(disabledReason);
    const [searchText, setSearchText] = useState('');
    const [results, setResults] = useState<PartSearchItem[]>([]);
    const [frequentParts, setFrequentParts] = useState<PartSearchItem[]>([]);
    const [openDropdown, setOpenDropdown] = useState(false);
    const [loadingSearch, setLoadingSearch] = useState(false);
    const [showBarcodeBox, setShowBarcodeBox] = useState(false);
    const [barcodeInput, setBarcodeInput] = useState('');
    const [barcodeLoading, setBarcodeLoading] = useState(false);
    const [barcodeNotice, setBarcodeNotice] = useState<string | null>(null);
    const [multiMatches, setMultiMatches] = useState<PartSearchItem[]>([]);
    const wrapperRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!areaId) {
            setFrequentParts([]);
            return;
        }
        let cancelled = false;
        const params = new URLSearchParams({ working_area_id: areaId, limit: '8' });
        if (plant) params.set('plant', plant);
        void apiRequest<{ items: PartSearchItem[] }>(`/irq/parts/search?${params.toString()}`)
            .then((res) => {
                if (!cancelled) setFrequentParts(res.items || []);
            })
            .catch(() => {
                if (!cancelled) setFrequentParts([]);
            });
        return () => {
            cancelled = true;
        };
    }, [areaId, plant]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
                setOpenDropdown(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    useEffect(() => {
        if (!openDropdown || !areaId) return;
        const timer = window.setTimeout(async () => {
            setLoadingSearch(true);
            try {
                const params = new URLSearchParams({
                    working_area_id: areaId,
                    limit: '25',
                });
                if (plant) params.set('plant', plant);
                if (searchText.trim()) params.set('q', searchText.trim());
                const res = await apiRequest<{ items: PartSearchItem[] }>(
                    `/irq/parts/search?${params.toString()}`
                );
                setResults(res.items || []);
            } catch {
                setResults([]);
            } finally {
                setLoadingSearch(false);
            }
        }, 200);
        return () => window.clearTimeout(timer);
    }, [openDropdown, areaId, plant, searchText]);

    const handleBarcodeLookup = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        const code = barcodeInput.trim();
        if (!code) {
            setBarcodeNotice('Masukkan atau scan kode barcode terlebih dahulu.');
            return;
        }
        if (!areaId) {
            setBarcodeNotice('Scan barcode Area Kerja terlebih dahulu sebelum scan barcode part.');
            return;
        }
        setBarcodeLoading(true);
        setBarcodeNotice(null);
        setMultiMatches([]);
        try {
            const params = new URLSearchParams({
                working_area_id: areaId,
                barcode: code,
            });
            const res = await apiRequest<{
                match_type: 'none' | 'exact' | 'multiple';
                items: PartSearchItem[];
            }>(`/irq/parts/resolve-barcode?${params.toString()}`);

            if (res.match_type === 'exact' && res.items[0]) {
                onSelect(res.items[0]);
                setBarcodeInput('');
                setShowBarcodeBox(false);
                setOpenDropdown(false);
            } else if (res.match_type === 'multiple') {
                setMultiMatches(res.items);
                setBarcodeNotice(
                    `Ditemukan ${res.items.length} varian part untuk barcode ini. Pilih varian yang sesuai:`
                );
            } else {
                setBarcodeNotice('Barcode tidak ditemukan di Data Master untuk area kerja yang dipilih.');
            }
        } catch (err) {
            setBarcodeNotice(err instanceof Error ? err.message : 'Gagal memeriksa barcode.');
        } finally {
            setBarcodeLoading(false);
        }
    };

    return (
        <div ref={wrapperRef} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Part Number / Material <span className="text-rose-500">*</span>
                </label>
                <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => {
                        setShowBarcodeBox((prev) => !prev);
                        setBarcodeNotice(null);
                        setMultiMatches([]);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-500 hover:text-teal-600 dark:hover:text-teal-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                    <Barcode className="w-3.5 h-3.5" />
                    {showBarcodeBox ? 'Tutup Scan Barcode' : 'Scan Barcode'}
                </button>
            </div>

            {showBarcodeBox && (
                <div className="rounded-xl border border-teal-500/30 bg-teal-50/70 dark:bg-teal-950/20 p-3 space-y-2">
                    <div className="flex flex-col sm:flex-row gap-2">
                        <input
                            type="text"
                            value={barcodeInput}
                            onChange={(e) => setBarcodeInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleBarcodeLookup();
                                }
                            }}
                            placeholder="Arahkan scanner barcode ke sini atau ketik alias barcode..."
                            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                        <button
                            type="button"
                            onClick={() => void handleBarcodeLookup()}
                            disabled={barcodeLoading}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                        >
                            {barcodeLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                            Cek Barcode
                        </button>
                    </div>
                    {barcodeNotice && (
                        <p className="text-xs text-amber-700 dark:text-amber-300">{barcodeNotice}</p>
                    )}
                    {multiMatches.length > 0 && (
                        <div className="max-h-44 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-700 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                            {multiMatches.map((m) => (
                                <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => {
                                        onSelect(m);
                                        setMultiMatches([]);
                                        setShowBarcodeBox(false);
                                        setBarcodeInput('');
                                        setBarcodeNotice(null);
                                    }}
                                    className="w-full text-left px-3 py-2 hover:bg-teal-50 dark:hover:bg-teal-900/30 transition-colors"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                                            {m.part_number}
                                        </span>
                                        <span className="text-[11px] rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-slate-600 dark:text-slate-300">
                                            {m.check_area_code} · {m.model || '-'}
                                        </span>
                                    </div>
                                    <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
                                        {m.material_description || '-'} · {m.customer || '-'}
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {selectedPart ? (
                <div
                    className={`rounded-xl border p-3 bg-slate-50 dark:bg-slate-900/70 ${
                        errorMessage
                            ? 'border-rose-500/70'
                            : 'border-slate-200 dark:border-slate-700/80'
                    }`}
                >
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm font-bold text-teal-700 dark:text-teal-300">
                                    {selectedPart.part_number}
                                </span>
                                <span className="rounded-md bg-slate-200 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                                    {selectedPart.check_area_code}
                                </span>
                                {selectedPart.model && (
                                    <span className="rounded-md bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                                        Model: {selectedPart.model}
                                    </span>
                                )}
                            </div>
                            <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                                {selectedPart.material_description || '(Tanpa nama material)'}
                            </p>
                            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                <span>Tipe: {selectedPart.product_type || '-'}</span>
                                <span>Produksi: {selectedPart.manufactured_by || '-'}</span>
                                <span>Customer: {selectedPart.customer || '-'}</span>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                onClear();
                                setSearchText('');
                                setOpenDropdown(true);
                            }}
                            title="Ganti Part"
                            className="rounded-lg p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            ) : (
                <div className="relative">
                    <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={searchText}
                            disabled={isLocked}
                            onFocus={() => setOpenDropdown(true)}
                            onChange={(e) => {
                                setSearchText(e.target.value);
                                setOpenDropdown(true);
                            }}
                            placeholder={
                                !areaId
                                    ? 'Scan barcode Area Kerja terlebih dahulu'
                                    : disabledReason
                                      ? disabledReason
                                      : 'Cari part number, nama part, model, atau customer...'
                            }
                            className={`w-full rounded-xl border bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-60 ${
                                errorMessage
                                    ? 'border-rose-500 focus:ring-rose-500'
                                    : 'border-slate-300 dark:border-slate-700'
                            }`}
                        />
                    </div>
                    {openDropdown && !isLocked && (
                        <div className="absolute z-30 mt-1 w-full max-h-64 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl">
                            {loadingSearch ? (
                                <div className="flex items-center gap-2 px-3 py-3 text-xs text-slate-500">
                                    <Loader2 className="w-4 h-4 animate-spin" /> Mencari part master...
                                </div>
                            ) : results.length === 0 ? (
                                <div className="px-3 py-3 text-xs text-slate-500 dark:text-slate-400">
                                    Tidak ada part aktif yang cocok untuk area kerja ini.
                                </div>
                            ) : (
                                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {results.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => {
                                                onSelect(item);
                                                setOpenDropdown(false);
                                                setSearchText('');
                                            }}
                                            className="w-full text-left px-3 py-2.5 hover:bg-teal-50 dark:hover:bg-teal-900/30 transition-colors"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                                                    {item.part_number}
                                                </span>
                                                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                                    {item.check_area_code} · {item.model || '-'}
                                                </span>
                                            </div>
                                            <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                                                {item.material_description || '-'}
                                            </div>
                                            <div className="text-[11px] text-slate-400 truncate">
                                                {item.customer || '-'} · {item.manufactured_by || '-'}
                                            </div>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {errorMessage && (
                <p className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{errorMessage}</span>
                </p>
            )}

            {!selectedPart && !isLocked && frequentParts.length > 0 && (
                <div className="space-y-1">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Part Sering Diperiksa di Area Ini:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                        {frequentParts.map((fp) => (
                            <button
                                key={fp.id}
                                type="button"
                                onClick={() => {
                                    onSelect(fp);
                                    setOpenDropdown(false);
                                    setSearchText('');
                                }}
                                title={`${fp.material_description || fp.part_number} (${fp.model || '-'})`}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-teal-500 hover:bg-teal-50 dark:hover:bg-teal-950/40 px-2.5 py-1 text-xs font-mono text-slate-800 dark:text-slate-100 transition"
                            >
                                <span className="font-bold">{fp.part_number}</span>
                                {fp.model && (
                                    <span className="text-[10px] font-sans text-slate-500 dark:text-slate-400 truncate max-w-[90px]">
                                        {fp.model}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};

interface ReceiptState {
    id: number;
    receipt_code: string;
    plant?: PlacementPlant;
    working_date: string;
    working_area_name: string;
    shift_name: string;
    qgate_name?: string;
    inspection_type_name: string;
    totals: {
        line_count: number;
        total_ok: number;
        total_ng: number;
        total_instant_repair: number;
        total_checked: number;
    };
}

export const InspectionForm: React.FC = () => {
    const { user, can } = useAuth();
    const navigate = useNavigate();
    const canSwitchPlantManually = can('user.manage') || can('role.manage') || can('master.manage');
    const isCustomerPlacement = user?.plant === 'CUSTOMER';

    const [options, setOptions] = useState<IrqOptionsPayload | null>(null);
    const [loadingOptions, setLoadingOptions] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [plantInfo, setPlantInfo] = useState<PlacementDetectionResult>(() => ({
        plant:
            user?.plant === 'CUSTOMER'
                ? 'CUSTOMER'
                : user?.plant === 'GIIC'
                  ? 'GIIC'
                  : 'KIIC',
        source: user?.plant === 'CUSTOMER' ? 'customer' : 'account',
        message:
            user?.plant === 'CUSTOMER'
                ? 'Penempatan Customer / Luar Area KIIC & GIIC (diatur Admin).'
                : 'Mendeteksi lokasi pabrik via GPS...',
    }));
    const [detectingPlant, setDetectingPlant] = useState(false);

    const [operationId, setOperationId] = useState<string>(() => generateUuid());
    const [workingDate, setWorkingDate] = useState<string>(() => getJakartaTodayIso());
    const [workingAreaId, setWorkingAreaId] = useState<string>('');
    const [shiftId, setShiftId] = useState<string>('');
    const [qgateId, setQgateId] = useState<string>('');
    const qgateSelectRef = useRef<HTMLSelectElement>(null);
    const [areaBarcodeLoading, setAreaBarcodeLoading] = useState(false);
    const [areaBarcodeNotice, setAreaBarcodeNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
    const [lines, setLines] = useState<FormLineDraft[]>([createBlankLine()]);

    const [fieldErrors, setFieldErrors] = useState<FieldErrorEntry[]>([]);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [uncertainWarning, setUncertainWarning] = useState<string | null>(null);
    const [draftMessage, setDraftMessage] = useState<string | null>(null);
    const [restoredFromDraft, setRestoredFromDraft] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [receipt, setReceipt] = useState<ReceiptState | null>(null);

    const receiptModalRef = useRef<HTMLDivElement>(null);

    const draftKey = user ? `qgate_inspection_draft_v2_${user.id}` : null;
    const stickyAreaKey = user ? `qgate_sticky_area_v1_${user.id}` : null;

    const persistStickyArea = useCallback(
        (id: string) => {
            if (!stickyAreaKey) return;
            try {
                if (id) localStorage.setItem(stickyAreaKey, id);
                else localStorage.removeItem(stickyAreaKey);
            } catch {
                /* ignore */
            }
        },
        [stickyAreaKey]
    );

    const readStickyArea = useCallback(() => {
        if (!stickyAreaKey) return '';
        try {
            return localStorage.getItem(stickyAreaKey) || '';
        } catch {
            return '';
        }
    }, [stickyAreaKey]);

    const runPlantDetect = useCallback(async () => {
        if (isCustomerPlacement) {
            setPlantInfo({
                plant: 'CUSTOMER',
                source: 'customer',
                message: 'Penempatan Customer / Luar Area KIIC & GIIC (diatur Admin).',
            });
            return;
        }
        setDetectingPlant(true);
        try {
            const res = canSwitchPlantManually
                ? await detectPlantFromGpsOrAccount(user?.plant, true)
                : await detectAutoPlantFromGps(user?.plant);
            setPlantInfo(res);
        } finally {
            setDetectingPlant(false);
        }
    }, [canSwitchPlantManually, isCustomerPlacement, user?.plant]);

    useEffect(() => {
        void runPlantDetect();
    }, [runPlantDetect]);

    const loadOptions = useCallback(async () => {
        setLoadingOptions(true);
        setLoadError(null);
        try {
            const data = await apiRequest<IrqOptionsPayload & { success: boolean }>('/irq/options');
            setOptions(data);

            const defaultMethod = data.methods[0]?.id ? String(data.methods[0].id) : '';
            const autoWorkingDate = data.auto_context?.working_date || getJakartaTodayIso();
            const autoShiftId = data.auto_context?.shift_id
                ? String(data.auto_context.shift_id)
                : data.shifts[0]?.id
                  ? String(data.shifts[0].id)
                  : '';

            setWorkingDate(autoWorkingDate);
            setShiftId(autoShiftId);

            const savedStickyAreaId = readStickyArea();
            const stickyValid = savedStickyAreaId && data.working_areas.some((a) => String(a.id) === savedStickyAreaId);
            const assignedCustomerAreaId =
                isCustomerPlacement && data.auto_context?.customer_working_area_id
                    ? String(data.auto_context.customer_working_area_id)
                    : '';
            const assignedCustomerValid =
                Boolean(assignedCustomerAreaId) &&
                data.working_areas.some((a) => String(a.id) === assignedCustomerAreaId);

            if (isCustomerPlacement) {
                const custAreaLabel = data.auto_context?.customer_working_area_name;
                setPlantInfo({
                    plant: 'CUSTOMER',
                    source: 'customer',
                    message: custAreaLabel
                        ? `Penempatan Customer: ${custAreaLabel} (di luar KIIC & GIIC, diatur Admin).`
                        : 'Penempatan Customer / Luar Area KIIC & GIIC (diatur Admin).',
                });
            }

            let loadedDraft = false;
            if (draftKey) {
                try {
                    const raw = localStorage.getItem(draftKey);
                    if (raw) {
                        const parsed = JSON.parse(raw);
                        if (parsed && Array.isArray(parsed.lines) && parsed.lines.length > 0) {
                            const draftAreaAllowed = data.working_areas.some(
                                (a) => String(a.id) === String(parsed.workingAreaId)
                            );
                            const resolvedAreaId = assignedCustomerValid
                                ? assignedCustomerAreaId
                                : stickyValid
                                  ? savedStickyAreaId
                                  : draftAreaAllowed
                                    ? String(parsed.workingAreaId)
                                    : '';
                            setWorkingAreaId(resolvedAreaId);
                            if (parsed.qgateId) setQgateId(String(parsed.qgateId));
                            setLines(
                                parsed.lines.map((l: Partial<FormLineDraft>) => ({
                                    ...createBlankLine(defaultMethod),
                                    ...l,
                                    subpart_id: typeof l.subpart_id === 'string' ? l.subpart_id : '',
                                    photos: [],
                                }))
                            );
                            setOperationId(
                                typeof parsed.operationId === 'string' && parsed.operationId
                                    ? parsed.operationId
                                    : generateUuid()
                            );
                            setRestoredFromDraft(true);
                            loadedDraft = true;
                        }
                    }
                } catch {
                    // ignore broken localStorage draft
                }
            }

            if (!loadedDraft) {
                const resolvedAreaId = assignedCustomerValid
                    ? assignedCustomerAreaId
                    : stickyValid
                      ? savedStickyAreaId
                      : '';
                setWorkingAreaId((prev) => (assignedCustomerValid ? assignedCustomerAreaId : prev || resolvedAreaId));
                setLines((prev) =>
                    prev.map((line) => (line.method_id ? line : { ...line, method_id: defaultMethod }))
                );
            }
        } catch (err) {
            setLoadError(
                err instanceof Error ? err.message : 'Gagal memuat opsi master inspeksi.'
            );
        } finally {
            setLoadingOptions(false);
        }
    }, [draftKey, isCustomerPlacement, readStickyArea]);

    useEffect(() => {
        void loadOptions();
    }, [loadOptions]);

    // Auto-persist local draft per user id (without File blobs)
    const buildSerializableLines = useCallback(
        (items: FormLineDraft[]) =>
            items.map((l) => ({
                localKey: l.localKey,
                method_id: l.method_id,
                part_variant_id: l.part_variant_id,
                part_snapshot: l.part_snapshot,
                subpart_id: l.subpart_id,
                total_ok: l.total_ok,
                total_ng: l.total_ng,
                total_instant_repair: l.total_instant_repair,
                remarks: l.remarks,
                defects: l.defects,
            })),
        []
    );

    useEffect(() => {
        if (!draftKey || loadingOptions || receipt) return;
        const timer = window.setTimeout(() => {
            try {
                localStorage.setItem(
                    draftKey,
                    JSON.stringify({
                        operationId,
                        workingAreaId,
                        qgateId,
                        lines: buildSerializableLines(lines),
                        savedAt: new Date().toISOString(),
                    })
                );
            } catch {
                // ignore storage quota errors
            }
        }, 400);
        return () => window.clearTimeout(timer);
    }, [draftKey, loadingOptions, receipt, operationId, workingAreaId, qgateId, lines, buildSerializableLines]);

    const saveDraftExplicitly = () => {
        if (!draftKey) return;
        try {
            localStorage.setItem(
                draftKey,
                JSON.stringify({
                    operationId,
                    workingAreaId,
                    qgateId,
                    lines: buildSerializableLines(lines),
                    savedAt: new Date().toISOString(),
                })
            );
            setDraftMessage('Draft tersimpan di browser ini (lampiran foto perlu dipilih ulang jika halaman dimuat ulang).');
            window.setTimeout(() => setDraftMessage(null), 3500);
        } catch {
            setSubmitError('Gagal menyimpan draft ke browser.');
        }
    };

    const clearDraft = (keepHeader: boolean) => {
        for (const l of lines) {
            for (const p of l.photos) URL.revokeObjectURL(p.previewUrl);
        }
        const defaultMethod = options?.methods[0]?.id ? String(options.methods[0].id) : '';
        if (!keepHeader) {
            const sticky = readStickyArea();
            if (!sticky) {
                setWorkingAreaId('');
                setQgateId('');
            }
        }
        setWorkingDate(options?.auto_context?.working_date || getJakartaTodayIso());
        setShiftId(
            options?.auto_context?.shift_id
                ? String(options.auto_context.shift_id)
                : options?.shifts[0]?.id
                  ? String(options.shifts[0].id)
                  : ''
        );
        setLines([createBlankLine(defaultMethod)]);
        setOperationId(generateUuid());
        setFieldErrors([]);
        setSubmitError(null);
        setUncertainWarning(null);
        setRestoredFromDraft(false);
        if (draftKey) localStorage.removeItem(draftKey);
    };

    useDialogFocus(
        receiptModalRef,
        () => {
            setReceipt(null);
            clearDraft(true);
        },
        false,
        Boolean(receipt)
    );

    const headerErrors = useMemo(() => {
        const map = new Map<string, string>();
        for (const err of fieldErrors) {
            if (err.lineIndex === undefined && !map.has(err.field)) {
                map.set(err.field, err.message);
            }
        }
        return map;
    }, [fieldErrors]);

    const getLineError = (lineIndex: number, field?: string, defectIndex?: number): string | undefined => {
        return fieldErrors.find(
            (err) =>
                err.lineIndex === lineIndex &&
                (!field || err.field === field) &&
                (defectIndex === undefined ? err.defectIndex === undefined : err.defectIndex === defectIndex)
        )?.message;
    };

    const totalsSummary = useMemo(() => {
        let totalOk = 0;
        let totalNg = 0;
        let totalRepair = 0;
        for (const l of lines) {
            totalOk += toIntOrZero(l.total_ok);
            totalNg += toIntOrZero(l.total_ng);
            totalRepair += toIntOrZero(l.total_instant_repair);
        }
        return {
            partCount: lines.length,
            totalOk,
            totalNg,
            totalRepair,
            totalChecked: totalOk + totalNg,
        };
    }, [lines]);

    const selectedWorkingArea = useMemo(() => {
        if (!options || !workingAreaId) return null;
        return options.working_areas.find((a) => String(a.id) === workingAreaId) || null;
    }, [options, workingAreaId]);

    const plantQgates = useMemo(() => {
        if (!options?.qgates) return [];
        return options.qgates.filter(
            (qg) =>
                (plantInfo.plant === 'CUSTOMER' || qg.plant === plantInfo.plant) &&
                (!qg.working_area_id || !workingAreaId || String(qg.working_area_id) === workingAreaId)
        );
    }, [options?.qgates, plantInfo.plant, workingAreaId]);

    const updateLine = (index: number, updater: (prev: FormLineDraft) => FormLineDraft) => {
        setLines((prev) => prev.map((line, i) => (i === index ? updater(line) : line)));
    };

    const areaScanInFlightRef = useRef(false);

    const resolveAreaBarcode = useCallback(
        async (rawCode: string) => {
            const code = rawCode.trim();
            if (!code || areaScanInFlightRef.current) return;

            // Hands-free QGate QR/Barcode scan support
            const lowerCode = code.toLowerCase();
            const matchedQgate = plantQgates.find(
                (qg) => qg.code.toLowerCase() === lowerCode || qg.name.toLowerCase() === lowerCode
            );
            if (matchedQgate) {
                setQgateId(String(matchedQgate.id));
                setFieldErrors((prev) => prev.filter((err) => err.field !== 'qgate_id'));
                setAreaBarcodeNotice({
                    type: 'ok',
                    text: `QGate aktif dipilih via scan: ${matchedQgate.name} (${matchedQgate.code}).`,
                });
                return;
            }

            areaScanInFlightRef.current = true;
            setAreaBarcodeLoading(true);
            setAreaBarcodeNotice(null);
            try {
                const res = await apiRequest<{
                    area: IrqWorkingAreaOption & { site_plant?: PlacementPlant };
                }>(`/irq/areas/resolve-barcode?barcode=${encodeURIComponent(code)}&plant=${plantInfo.plant}`);
                const scannedArea = res.area;
                if (
                    !isCustomerPlacement &&
                    scannedArea.site_plant &&
                    scannedArea.site_plant !== plantInfo.plant
                ) {
                    if (canSwitchPlantManually && (scannedArea.site_plant === 'KIIC' || scannedArea.site_plant === 'GIIC')) {
                        saveManualPlant(scannedArea.site_plant);
                    }
                    setPlantInfo({
                        plant: scannedArea.site_plant,
                        source: scannedArea.site_plant === 'CUSTOMER' ? 'customer' : 'gps',
                        message: `Lokasi disesuaikan ke ${scannedArea.site_plant} sesuai barcode area "${scannedArea.name}".`,
                    });
                }
                const nextId = String(scannedArea.id);
                persistStickyArea(nextId);
                setFieldErrors((prev) => prev.filter((err) => err.field !== 'working_area_id'));
                if (nextId !== workingAreaId) {
                    setWorkingAreaId(nextId);
                    setQgateId('');
                    setLines((prev) =>
                        prev.map((line) => ({
                            ...line,
                            part_variant_id: null,
                            part_snapshot: null,
                            subpart_id: '',
                        }))
                    );
                    setAreaBarcodeNotice({
                        type: 'ok',
                        text: `Area aktif: ${scannedArea.name} (${scannedArea.code}) — tersimpan otomatis hingga Anda scan area lain.`,
                    });
                } else {
                    setAreaBarcodeNotice({
                        type: 'ok',
                        text: `Area aktif tetap di ${scannedArea.name} (${scannedArea.code}).`,
                    });
                }
            } catch (err) {
                setAreaBarcodeNotice({
                    type: 'err',
                    text: err instanceof Error ? err.message : 'Barcode area kerja tidak ditemukan.',
                });
            } finally {
                areaScanInFlightRef.current = false;
                setAreaBarcodeLoading(false);
            }
        },
        [canSwitchPlantManually, isCustomerPlacement, persistStickyArea, plantInfo.plant, plantQgates, workingAreaId]
    );

    const resolveAreaBarcodeRef = useRef(resolveAreaBarcode);
    resolveAreaBarcodeRef.current = resolveAreaBarcode;

    const receiptOpenRef = useRef(Boolean(receipt));
    receiptOpenRef.current = Boolean(receipt);

    // Global hands-free hardware barcode scanner listener (Honeywell EDA52 / USB wedge).
    // Captures rapid keystrokes + Enter/Tab without requiring the user to click any input.
    useEffect(() => {
        const MAX_INTER_KEY_MS = 180;
        const IDLE_RESET_MS = 300;
        let buffer = '';
        let lastKeyTime = 0;
        let idleTimer: number | null = null;

        const clearBuffer = () => {
            buffer = '';
            if (idleTimer !== null) {
                window.clearTimeout(idleTimer);
                idleTimer = null;
            }
        };

        const isEditableTarget = (target: EventTarget | null): boolean => {
            if (!(target instanceof HTMLElement)) return false;
            if (target.isContentEditable) return true;
            if (target.tagName === 'TEXTAREA') return true;
            if (target.tagName === 'INPUT') {
                const inputType = ((target as HTMLInputElement).type || 'text').toLowerCase();
                return !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(inputType);
            }
            return false;
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            if (receiptOpenRef.current) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (isEditableTarget(e.target)) {
                clearBuffer();
                return;
            }
            if (
                e.key === 'Shift' ||
                e.key === 'CapsLock' ||
                e.key === 'Control' ||
                e.key === 'Alt' ||
                e.key === 'Meta'
            ) {
                return;
            }

            const now = Date.now();
            const diff = now - lastKeyTime;

            if (e.key === 'Enter' || e.key === 'Tab') {
                if (buffer.length >= 2 && diff <= IDLE_RESET_MS) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
                        document.activeElement.blur();
                    }
                    const scanned = buffer.trim();
                    clearBuffer();
                    if (scanned.length >= 2) {
                        void resolveAreaBarcodeRef.current(scanned);
                    }
                } else {
                    clearBuffer();
                }
                return;
            }

            if (e.key === 'Backspace' || e.key === 'Escape') {
                clearBuffer();
                return;
            }

            if (e.key.length === 1) {
                if (diff > MAX_INTER_KEY_MS) {
                    buffer = '';
                }
                if (
                    buffer.length >= 1 &&
                    e.key === ' ' &&
                    e.target instanceof HTMLElement &&
                    e.target.tagName === 'BUTTON'
                ) {
                    e.preventDefault();
                }
                buffer += e.key;
                lastKeyTime = now;
                if (idleTimer !== null) window.clearTimeout(idleTimer);
                idleTimer = window.setTimeout(() => {
                    buffer = '';
                    idleTimer = null;
                }, IDLE_RESET_MS);
            }
        };

        window.addEventListener('keydown', handleKeyDown, true);
        return () => {
            window.removeEventListener('keydown', handleKeyDown, true);
            clearBuffer();
        };
    }, []);

    const handleLinePhotosSelected = async (lineIndex: number, fileList: FileList | null) => {
        if (!fileList || !fileList.length) return;
        setSubmitError(null);
        const currentCount = lines[lineIndex]?.photos.length || 0;
        const remaining = MAX_INSPECTION_PHOTOS_PER_LINE - currentCount;
        if (remaining <= 0) {
            setSubmitError(`Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto per baris part.`);
            return;
        }
        const selectedFiles = Array.from(fileList).slice(0, remaining);
        const processed: LinePhotoDraft[] = [];
        for (const f of selectedFiles) {
            try {
                const prepared = await prepareInspectionPhoto(f);
                processed.push({
                    localKey: generateUuid(),
                    file: prepared,
                    previewUrl: URL.createObjectURL(prepared),
                    sizeBytes: prepared.size,
                });
            } catch (err) {
                setSubmitError(err instanceof Error ? err.message : 'Gagal memproses foto.');
            }
        }
        if (processed.length > 0) {
            updateLine(lineIndex, (prev) => ({
                ...prev,
                photos: [...prev.photos, ...processed].slice(0, MAX_INSPECTION_PHOTOS_PER_LINE),
            }));
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting) return;
        setFieldErrors([]);
        setSubmitError(null);
        setUncertainWarning(null);

        const clientErrors: FieldErrorEntry[] = [];
        if (!workingAreaId) {
            clientErrors.push({ field: 'working_area_id', message: 'Scan barcode Area Kerja terlebih dahulu.' });
        }
        if (plantQgates.length > 0 && !qgateId) {
            clientErrors.push({ field: 'qgate_id', message: 'QGate wajib dipilih terlebih dahulu.' });
        }

        const methodMap = new Map((options?.methods || []).map((m) => [String(m.id), m]));

        lines.forEach((line, idx) => {
            const method = methodMap.get(line.method_id);
            const isSme = isSmeMethodOption(method);
            if (!line.method_id) {
                clientErrors.push({
                    field: 'method_id',
                    lineIndex: idx,
                    message: 'Cara pemeriksaan wajib dipilih.',
                });
            }
            if (!line.part_variant_id) {
                clientErrors.push({
                    field: 'part_variant_id',
                    lineIndex: idx,
                    message: 'Part number wajib dipilih dari Data Master.',
                });
            }
            if (line.photos.length > MAX_INSPECTION_PHOTOS_PER_LINE) {
                clientErrors.push({
                    field: 'photos',
                    lineIndex: idx,
                    message: `Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto per baris part.`,
                });
            }
            if (isSme) {
                if (line.photos.length < 1) {
                    clientErrors.push({
                        field: 'photos',
                        lineIndex: idx,
                        message: 'Metode SME Check wajib mengunggah minimal 1 foto (maks. 3 foto, maks. 1 MB/foto).',
                    });
                }
            } else {
                if (!isStrictIntText(line.total_ok)) {
                    clientErrors.push({
                        field: 'total_ok',
                        lineIndex: idx,
                        message: 'Total OK harus bilangan bulat >= 0.',
                    });
                }
                if (!isStrictIntText(line.total_ng)) {
                    clientErrors.push({
                        field: 'total_ng',
                        lineIndex: idx,
                        message: 'Total NG harus bilangan bulat >= 0.',
                    });
                }
                if (line.total_instant_repair.trim() !== '' && !isStrictIntText(line.total_instant_repair)) {
                    clientErrors.push({
                        field: 'total_instant_repair',
                        lineIndex: idx,
                        message: 'Total OK setelah perbaikan harus bilangan bulat >= 0.',
                    });
                }
            }
        });

        if (clientErrors.length > 0) {
            setFieldErrors(clientErrors);
            setSubmitError(clientErrors[0].message);
            if (clientErrors.some((err) => err.field === 'qgate_id')) {
                qgateSelectRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                qgateSelectRef.current?.focus();
            }
            return;
        }

        const payload = {
            operation_id: operationId,
            auto_schedule: true,
            plant: plantInfo.plant,
            working_area_id: Number(workingAreaId),
            qgate_id: qgateId ? Number(qgateId) : null,
            lines: lines.map((line) => {
                const isSme = isSmeMethodOption(methodMap.get(line.method_id));
                return {
                    method_id: Number(line.method_id),
                    part_variant_id: line.part_variant_id,
                    subpart_id: line.subpart_id ? Number(line.subpart_id) : null,
                    total_ok: isSme ? 0 : Number(line.total_ok),
                    total_ng: isSme ? 0 : Number(line.total_ng),
                    total_instant_repair: isSme
                        ? 0
                        : line.total_instant_repair.trim() === ''
                          ? 0
                          : Number(line.total_instant_repair),
                    remarks: line.remarks.trim(),
                    defects:
                        !isSme && Number(line.total_ng) > 0
                            ? line.defects.map((d) => ({
                                  ng_type_id: d.ng_type_id ? Number(d.ng_type_id) : 0,
                                  ng_qty: isStrictIntText(d.ng_qty) ? Number(d.ng_qty) : -1,
                                  repair_ok_qty:
                                      d.repair_ok_qty.trim() === ''
                                          ? 0
                                          : isStrictIntText(d.repair_ok_qty)
                                            ? Number(d.repair_ok_qty)
                                            : -1,
                                  specified_ng_part: d.specified_ng_part.trim(),
                              }))
                            : [],
                };
            }),
        };

        const hasPhotos = lines.some((l) => l.photos.length > 0);
        let requestBody: BodyInit;
        if (hasPhotos) {
            const fd = new FormData();
            fd.append('payload', JSON.stringify(payload));
            lines.forEach((line, idx) => {
                for (const photo of line.photos) {
                    fd.append(`line_photos_${idx}`, photo.file, photo.file.name);
                }
            });
            requestBody = fd;
        } else {
            requestBody = JSON.stringify(payload);
        }

        setSubmitting(true);
        try {
            const res = await apiRequest<{
                success: boolean;
                batch: ReceiptState;
                idempotent_replay?: boolean;
            }>('/inspections', {
                method: 'POST',
                body: requestBody,
            });

            if (draftKey) localStorage.removeItem(draftKey);
            setRestoredFromDraft(false);
            setReceipt(res.batch);
        } catch (err) {
            if (err instanceof ApiError) {
                if (err.fieldErrors.length > 0) {
                    setFieldErrors(err.fieldErrors);
                }
                setSubmitError(err.message);
            } else {
                // Network/timeout uncertain error: verify whether server already committed this operationId
                try {
                    const check = await apiRequest<{
                        exists: boolean;
                        batch: ReceiptState | null;
                    }>(`/inspections/operations/${operationId}`);
                    if (check.exists && check.batch) {
                        if (draftKey) localStorage.removeItem(draftKey);
                        setReceipt(check.batch);
                        return;
                    }
                } catch {
                    // ignore follow-up probe failure
                }
                setUncertainWarning(
                    'Koneksi terputus saat mengirim data. Input Anda masih aman tersimpan. Tekan "Kirim Data Inspeksi" lagi untuk mencoba ulang dengan pengaman anti-duplikat.'
                );
                setSubmitError(
                    err instanceof Error ? err.message : 'Gagal mengirim data ke server.'
                );
            }
        } finally {
            setSubmitting(false);
        }
    };

    if (loadingOptions) {
        return (
            <div className="min-h-[60vh] flex items-center justify-center">
                <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
                    <Loader2 className="w-5 h-5 animate-spin text-teal-500" />
                    <span>Memuat Form Input Inspeksi...</span>
                </div>
            </div>
        );
    }

    if (loadError || !options) {
        return (
            <div className="max-w-3xl mx-auto p-4 sm:p-6">
                <div className="rounded-2xl border border-rose-500/30 bg-rose-50 dark:bg-rose-950/30 p-6 text-center space-y-3">
                    <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                        Gagal Memuat Referensi Master
                    </h2>
                    <p className="text-sm text-rose-700 dark:text-rose-300">{loadError}</p>
                    <button
                        type="button"
                        onClick={() => void loadOptions()}
                        className="inline-flex items-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-500 px-4 py-2 text-sm font-medium text-white"
                    >
                        <RotateCcw className="w-4 h-4" /> Muat Ulang
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="max-w-5xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 pb-44 md:pb-24 space-y-5">
            {/* Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                        Input Hasil Inspeksi
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                        Catat hasil pemeriksaan part OK, NG, dan OK setelah perbaikan per batch shift.
                    </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => clearDraft(false)}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset Form
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate('/inspections')}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                        <History className="w-3.5 h-3.5" />
                        Riwayat
                    </button>
                </div>
            </div>

            {restoredFromDraft && (
                <div className="rounded-xl border border-indigo-500/30 bg-indigo-50 dark:bg-indigo-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-800 dark:text-indigo-200">
                    <span>Draft sebelumnya dipulihkan otomatis dari penyimpanan browser Anda.</span>
                    <button
                        type="button"
                        onClick={() => clearDraft(false)}
                        className="font-semibold underline hover:no-underline"
                    >
                        Buang Draft
                    </button>
                </div>
            )}

            {options.working_areas.length === 0 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
                    Akun role Anda belum memiliki Area Kerja aktif yang diizinkan. Hubungi Super Admin untuk mengatur scope area di Manajemen Role.
                </div>
            )}

            {submitError && (
                <div
                    role="alert"
                    className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 space-y-1 text-sm text-rose-800 dark:text-rose-200"
                >
                    <div className="flex items-center gap-2 font-semibold">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{submitError}</span>
                    </div>
                    {uncertainWarning && <p className="text-xs">{uncertainWarning}</p>}
                </div>
            )}

            {draftMessage && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                    {draftMessage}
                </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
                {/* Bagian A: Konteks Batch */}
                <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                        <div>
                            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                                Bagian A · Konteks Inspeksi ({plantInfo.plant === 'CUSTOMER' ? 'CUSTOMER / LUAR PLANT' : plantInfo.plant})
                            </h2>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                                <MapPin className="w-3 h-3 text-teal-500 shrink-0" />
                                <span>{plantInfo.message}</span>
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {isCustomerPlacement ? (
                                <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/40 px-3 py-1 text-xs font-bold text-amber-700 dark:text-amber-300 select-none">
                                    <MapPin className="w-3.5 h-3.5" />
                                    Penempatan: Customer (Terkunci Admin)
                                </span>
                            ) : canSwitchPlantManually ? (
                                <>
                                    <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 overflow-hidden text-xs font-semibold">
                                        {(['KIIC', 'GIIC'] as const).map((p) => (
                                            <button
                                                key={p}
                                                type="button"
                                                onClick={(e) => {
                                                    e.currentTarget.blur();
                                                    saveManualPlant(p);
                                                    setPlantInfo({
                                                        plant: p,
                                                        source: 'manual',
                                                        message: `Plant diatur ke ${p === 'KIIC' ? 'KIIC (Karawang)' : 'GIIC (Cikarang)'}.`,
                                                    });
                                                    setWorkingAreaId('');
                                                    persistStickyArea('');
                                                    setQgateId('');
                                                }}
                                                className={`px-3 py-1 transition ${
                                                    plantInfo.plant === p
                                                        ? 'bg-teal-600 text-white'
                                                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                                                }`}
                                            >
                                                {p}
                                            </button>
                                        ))}
                                    </div>
                                    <button
                                        type="button"
                                        disabled={detectingPlant}
                                        onClick={(e) => {
                                            e.currentTarget.blur();
                                            saveManualPlant(null);
                                            void runPlantDetect();
                                        }}
                                        title="Deteksi lokasi plant via GPS browser"
                                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-teal-500"
                                    >
                                        <MapPin className="w-3 h-3" />
                                        {detectingPlant ? 'Mendeteksi...' : 'GPS'}
                                    </button>
                                </>
                            ) : (
                                <span className="inline-flex items-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-50 dark:bg-teal-950/40 px-3 py-1 text-xs font-semibold text-teal-700 dark:text-teal-300 select-none">
                                    <MapPin className="w-3.5 h-3.5" />
                                    {detectingPlant
                                        ? 'Mendeteksi GPS...'
                                        : `Plant Otomatis: ${plantInfo.plant === 'GIIC' ? 'GIIC (Cikarang)' : 'KIIC (Karawang)'}`}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Hands-free Barcode Scan Working Area Status (No Click Required) */}
                    <div
                        aria-live="polite"
                        className="rounded-xl border border-teal-500/30 bg-teal-50/50 dark:bg-teal-950/20 p-3.5 space-y-2 select-none"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                <span
                                    className={`inline-block w-2 h-2 rounded-full ${
                                        areaBarcodeLoading ? 'bg-amber-500 animate-ping' : 'bg-emerald-500 animate-pulse'
                                    }`}
                                />
                                <Barcode className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                                <span>Scanner Barcode Area Kerja Siap (Otomatis Tanpa Klik)</span>
                            </div>
                            {areaBarcodeLoading ? (
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                    Memproses scan...
                                </span>
                            ) : selectedWorkingArea ? (
                                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                                    Area Aktif: {selectedWorkingArea.name} ({selectedWorkingArea.code})
                                </span>
                            ) : (
                                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                                    Menunggu Scan Barcode Area
                                </span>
                            )}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            {isCustomerPlacement
                                ? selectedWorkingArea
                                    ? 'Lokasi Customer aktif telah terisi. Anda tetap dapat scan barcode area Customer lain jika berpindah lokasi.'
                                    : `Mode Customer aktif — scan barcode lokasi Customer Anda${
                                          options.working_areas.some((a) => a.area_type === 'external' || a.site_plant === 'CUSTOMER')
                                              ? ` (${options.working_areas
                                                    .filter((a) => a.area_type === 'external' || a.site_plant === 'CUSTOMER')
                                                    .map((a) => a.code)
                                                    .join(', ')})`
                                              : ''
                                      } atau minta Admin mengunci lokasi Customer di Manajemen User.`
                                : 'Arahkan scanner Honeywell EDA52 ke barcode Area Kerja lalu tekan tombol scan (tanpa perlu klik kolom). Area yang sudah di-scan akan tersimpan otomatis hingga Anda scan barcode area lain.'}
                        </p>
                        {areaBarcodeNotice && (
                            <p className={`text-xs font-medium ${areaBarcodeNotice.type === 'ok' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}>
                                {areaBarcodeNotice.text}
                            </p>
                        )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Tanggal Kerja (Otomatis WIB)
                            </label>
                            <input
                                type="date"
                                value={workingDate}
                                disabled
                                aria-label="Tanggal Kerja Otomatis"
                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 px-3 py-2 text-sm text-slate-700 dark:text-slate-300 cursor-not-allowed opacity-90"
                            />
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Shift 2 (20:00–08:00 WIB) otomatis tercatat ke quality tanggal kemarin setelah 00:00.
                            </p>
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Shift Kerja (Otomatis)
                            </label>
                            <select
                                value={shiftId}
                                disabled
                                aria-label="Shift Kerja Otomatis"
                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 px-3 py-2 text-sm text-slate-700 dark:text-slate-300 cursor-not-allowed opacity-90"
                            >
                                <option value="">-- Otomatis Jam WIB --</option>
                                {options.shifts.map((s) => (
                                    <option key={s.id} value={s.id}>
                                        {s.name}
                                        {s.start_time && s.end_time ? ` (${s.start_time} - ${s.end_time})` : ''}
                                    </option>
                                ))}
                            </select>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                S1: 08:00–17:00 (OT 20:00) · S2: 20:00–05:00 (OT 08:00)
                            </p>
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Area Kerja (Otomatis Scan Barcode) <span className="text-rose-500">*</span>
                            </label>
                            <input
                                type="text"
                                value={
                                    selectedWorkingArea
                                        ? `${selectedWorkingArea.name} (${selectedWorkingArea.code})`
                                        : ''
                                }
                                placeholder="Belum di-scan — arahkan scanner ke barcode Area Kerja"
                                disabled
                                readOnly
                                tabIndex={-1}
                                aria-label="Area Kerja Otomatis dari Scan Barcode"
                                className={`w-full rounded-xl border bg-slate-100 dark:bg-slate-800/70 px-3 py-2 text-sm text-slate-700 dark:text-slate-200 cursor-not-allowed select-none pointer-events-none opacity-95 ${
                                    headerErrors.has('working_area_id')
                                        ? 'border-rose-500'
                                        : selectedWorkingArea
                                          ? 'border-emerald-500/50 font-medium'
                                          : 'border-slate-300 dark:border-slate-700'
                                }`}
                            />
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Terkunci dari klik manual — hanya terisi saat scan barcode Area Kerja.
                            </p>
                            {headerErrors.has('working_area_id') && (
                                <p className="text-xs text-rose-500">
                                    {headerErrors.get('working_area_id')}
                                </p>
                            )}
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                QGate <span className="text-rose-500">*</span>
                            </label>
                            <select
                                ref={qgateSelectRef}
                                required={plantQgates.length > 0}
                                value={qgateId}
                                onChange={(e) => {
                                    setQgateId(e.target.value);
                                    if (e.target.value) {
                                        setFieldErrors((prev) => prev.filter((err) => err.field !== 'qgate_id'));
                                    }
                                }}
                                className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                    headerErrors.has('qgate_id')
                                        ? 'border-rose-500 ring-2 ring-rose-500/20'
                                        : qgateId
                                          ? 'border-emerald-500/60 font-medium'
                                          : 'border-amber-500/70'
                                }`}
                            >
                                <option value="">-- Pilih QGate (Wajib) --</option>
                                {plantQgates.map((qg) => (
                                    <option key={qg.id} value={qg.id}>
                                        {qg.name}
                                    </option>
                                ))}
                            </select>
                            <p
                                className={`text-[11px] ${
                                    qgateId
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-amber-700 dark:text-amber-300 font-medium'
                                }`}
                            >
                                {qgateId
                                    ? 'QGate terpilih — Anda siap mengisi daftar part.'
                                    : 'Wajib dipilih dahulu (atau scan barcode QGate) sebelum mengisi part.'}
                            </p>
                            {headerErrors.has('qgate_id') && (
                                <p className="text-xs text-rose-500">{headerErrors.get('qgate_id')}</p>
                            )}
                        </div>
                    </div>

                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between pt-1">
                        <span>
                            Inspector: <strong className="text-slate-800 dark:text-slate-200">{user?.name || user?.username}</strong> (@{user?.username})
                        </span>
                    </div>
                </section>

                {/* Bagian B: Daftar Part */}
                <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                                Bagian B · Daftar Part Diperiksa ({lines.length})
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Jika Total NG &gt; 0, jumlah seluruh rincian jenis NG wajib sama persis dengan Total NG.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                const defaultMethod = options.methods[0]?.id
                                    ? String(options.methods[0].id)
                                    : '';
                                setLines((prev) => [...prev, createBlankLine(defaultMethod)]);
                            }}
                            disabled={lines.length >= 50 || (plantQgates.length > 0 && !qgateId)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors"
                        >
                            <Plus className="w-4 h-4" /> Tambah Part
                        </button>
                    </div>

                    {plantQgates.length > 0 && !qgateId && (
                        <div
                            role="alert"
                            className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200"
                        >
                            <div className="flex items-center gap-2">
                                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                                <span>
                                    <strong>QGate belum dipilih.</strong> Pilih QGate di Bagian A terlebih dahulu agar data inspeksi tidak kosong.
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    qgateSelectRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                    qgateSelectRef.current?.focus();
                                }}
                                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold shrink-0"
                            >
                                Pilih QGate
                            </button>
                        </div>
                    )}

                    {lines.map((line, lineIndex) => {
                        const selectedMethod = options.methods.find((m) => String(m.id) === line.method_id);
                        const isSme = isSmeMethodOption(selectedMethod);
                        const ngNum = isSme ? 0 : toIntOrZero(line.total_ng);
                        const repairNum = isSme ? 0 : toIntOrZero(line.total_instant_repair);
                        const okNum = isSme ? 0 : toIntOrZero(line.total_ok);
                        const sumDefNg = line.defects.reduce((acc, d) => acc + toIntOrZero(d.ng_qty), 0);
                        const sumDefRepair = line.defects.reduce(
                            (acc, d) => acc + toIntOrZero(d.repair_ok_qty),
                            0
                        );
                        const ngDelta = ngNum - sumDefNg;
                        const repairBalanced = sumDefRepair === repairNum;
                        const ngBalanced = ngNum === 0 ? line.defects.length === 0 : ngDelta === 0 && repairBalanced;

                        const lineNgError = getLineError(lineIndex, 'defects');
                        const photoError = getLineError(lineIndex, 'photos');
                        const usedNgIds = new Set(
                            line.defects.map((d) => d.ng_type_id).filter(Boolean)
                        );
                        const lineSubparts = line.part_snapshot?.subparts || [];
                        const groupedNgForPart = buildGroupedNgTypesForPart(
                            options.ng_types,
                            line.part_variant_id,
                            plantInfo.plant === 'CUSTOMER' ? undefined : plantInfo.plant
                        );

                        return (
                            <div
                                key={line.localKey}
                                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 shadow-sm space-y-4"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                                    <div className="flex items-center gap-2.5">
                                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-teal-500/15 text-xs font-bold text-teal-600 dark:text-teal-300">
                                            #{lineIndex + 1}
                                        </span>
                                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                                            {line.part_snapshot?.part_number || 'Pilih Part Number'}
                                        </span>
                                        <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs text-slate-600 dark:text-slate-300">
                                            {isSme ? `SME Check · ${line.photos.length}/3 foto` : `Total Cek: ${okNum + ngNum}`}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={lines.length <= 1}
                                        onClick={() => {
                                            for (const p of line.photos) URL.revokeObjectURL(p.previewUrl);
                                            setLines((prev) => prev.filter((_, i) => i !== lineIndex));
                                        }}
                                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40 transition-colors"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" /> Hapus Baris
                                    </button>
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
                                    <div className="lg:col-span-2">
                                        <PartSelectorField
                                            areaId={workingAreaId}
                                            plant={plantInfo.plant === 'CUSTOMER' ? undefined : plantInfo.plant}
                                            selectedPart={line.part_snapshot}
                                            errorMessage={getLineError(lineIndex, 'part_variant_id')}
                                            disabledReason={
                                                plantQgates.length > 0 && !qgateId
                                                    ? 'Pilih QGate di Bagian A terlebih dahulu'
                                                    : undefined
                                            }
                                            onSelect={(part) =>
                                                updateLine(lineIndex, (prev) => ({
                                                    ...prev,
                                                    part_variant_id: part.id,
                                                    part_snapshot: part,
                                                    subpart_id:
                                                        part.subparts && part.subparts.length === 1
                                                            ? String(part.subparts[0].id)
                                                            : '',
                                                }))
                                            }
                                            onClear={() =>
                                                updateLine(lineIndex, (prev) => ({
                                                    ...prev,
                                                    part_variant_id: null,
                                                    part_snapshot: null,
                                                    subpart_id: '',
                                                }))
                                            }
                                        />
                                    </div>

                                    <div className="space-y-1.5">
                                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                            Subpart {lineSubparts.length > 0 ? `(${lineSubparts.length} tersedia)` : ''}
                                        </label>
                                        <select
                                            value={line.subpart_id}
                                            disabled={!line.part_variant_id || lineSubparts.length === 0}
                                            onChange={(e) =>
                                                updateLine(lineIndex, (prev) => ({
                                                    ...prev,
                                                    subpart_id: e.target.value,
                                                }))
                                            }
                                            className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-60 ${
                                                getLineError(lineIndex, 'subpart_id')
                                                    ? 'border-rose-500'
                                                    : 'border-slate-300 dark:border-slate-700'
                                            }`}
                                        >
                                            <option value="">
                                                {!line.part_variant_id
                                                    ? '-- Pilih Part Dulu --'
                                                    : lineSubparts.length === 0
                                                      ? '-- Tidak Ada Subpart --'
                                                      : '-- Pilih Subpart --'}
                                            </option>
                                            {lineSubparts.map((sp) => (
                                                <option key={sp.id} value={sp.id}>
                                                    {sp.name}
                                                </option>
                                            ))}
                                        </select>
                                        {getLineError(lineIndex, 'subpart_id') && (
                                            <p className="text-xs text-rose-500">
                                                {getLineError(lineIndex, 'subpart_id')}
                                            </p>
                                        )}
                                    </div>

                                    <div className="space-y-1.5">
                                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                            Cara Pemeriksaan <span className="text-rose-500">*</span>
                                        </label>
                                        <select
                                            value={line.method_id}
                                            onChange={(e) => {
                                                const nextMethod = options.methods.find((m) => String(m.id) === e.target.value);
                                                const nextIsSme = isSmeMethodOption(nextMethod);
                                                updateLine(lineIndex, (prev) => ({
                                                    ...prev,
                                                    method_id: e.target.value,
                                                    ...(nextIsSme
                                                        ? {
                                                              total_ok: '0',
                                                              total_ng: '0',
                                                              total_instant_repair: '0',
                                                              defects: [],
                                                          }
                                                        : {}),
                                                }));
                                            }}
                                            className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                                getLineError(lineIndex, 'method_id')
                                                    ? 'border-rose-500'
                                                    : 'border-slate-300 dark:border-slate-700'
                                            }`}
                                        >
                                            <option value="">-- Pilih Metode --</option>
                                            {options.methods.map((m) => (
                                                <option key={m.id} value={m.id}>
                                                    {m.name}
                                                </option>
                                            ))}
                                        </select>
                                        {getLineError(lineIndex, 'method_id') && (
                                            <p className="text-xs text-rose-500">
                                                {getLineError(lineIndex, 'method_id')}
                                            </p>
                                        )}
                                    </div>
                                </div>

                                {isSme ? (
                                    <div className="rounded-xl border border-amber-500/30 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                                        <Camera className="w-4 h-4 shrink-0" />
                                        <span>
                                            <strong>Mode SME Check:</strong> Tidak perlu mengisi Qty OK/NG. Cukup unggah <strong>1 hingga 3 foto</strong> hasil pemeriksaan (maks. 1 MB per foto).
                                        </span>
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                    <div className="space-y-1.5">
                                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                            Total OK <span className="text-rose-500">*</span>
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            step={1}
                                            value={line.total_ok}
                                            onChange={(e) =>
                                                updateLine(lineIndex, (prev) => ({
                                                    ...prev,
                                                    total_ok: e.target.value,
                                                }))
                                            }
                                            className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                                getLineError(lineIndex, 'total_ok')
                                                    ? 'border-rose-500'
                                                    : 'border-slate-300 dark:border-slate-700'
                                            }`}
                                        />
                                        {getLineError(lineIndex, 'total_ok') && (
                                            <p className="text-xs text-rose-500">
                                                {getLineError(lineIndex, 'total_ok')}
                                            </p>
                                        )}
                                    </div>

                                    <div className="space-y-1.5">
                                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                            Total NG <span className="text-rose-500">*</span>
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            step={1}
                                            value={line.total_ng}
                                            onChange={(e) => {
                                                const nextVal = e.target.value;
                                                updateLine(lineIndex, (prev) =>
                                                    applyLineNgChange(prev, nextVal)
                                                );
                                            }}
                                            className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                                getLineError(lineIndex, 'total_ng')
                                                    ? 'border-rose-500'
                                                    : 'border-slate-300 dark:border-slate-700'
                                            }`}
                                        />
                                        {getLineError(lineIndex, 'total_ng') && (
                                            <p className="text-xs text-rose-500">
                                                {getLineError(lineIndex, 'total_ng')}
                                            </p>
                                        )}
                                    </div>

                                    <div className="space-y-1.5">
                                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                            OK Setelah Perbaikan (Instant Repair)
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            step={1}
                                            value={line.total_instant_repair}
                                            onChange={(e) =>
                                                updateLine(lineIndex, (prev) =>
                                                    applyLineRepairChange(prev, e.target.value)
                                                )
                                            }
                                            className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                                getLineError(lineIndex, 'total_instant_repair')
                                                    ? 'border-rose-500'
                                                    : 'border-slate-300 dark:border-slate-700'
                                            }`}
                                        />
                                        {getLineError(lineIndex, 'total_instant_repair') && (
                                            <p className="text-xs text-rose-500">
                                                {getLineError(lineIndex, 'total_instant_repair')}
                                            </p>
                                        )}
                                    </div>

                                    <div className="space-y-1.5">
                                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                            Catatan Part (Opsional)
                                        </label>
                                        <input
                                            type="text"
                                            maxLength={500}
                                            value={line.remarks}
                                            onChange={(e) =>
                                                updateLine(lineIndex, (prev) => ({
                                                    ...prev,
                                                    remarks: e.target.value,
                                                }))
                                            }
                                            placeholder="Catatan khusus part..."
                                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                                        />
                                    </div>
                                </div>
                                )}

                                {/* Upload Foto (maks 3 foto, maks 1 MB/foto) */}
                                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                                <Camera className="w-4 h-4 text-teal-500" />
                                                Foto Pemeriksaan ({line.photos.length}/{MAX_INSPECTION_PHOTOS_PER_LINE}){isSme ? ' *Wajib' : ' (Opsional)'}
                                            </p>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                Maksimal 3 foto, 1 MB per foto (otomatis dikompres dari kamera Android/EDA52).
                                            </p>
                                        </div>
                                        {line.photos.length < MAX_INSPECTION_PHOTOS_PER_LINE && (
                                            <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 px-3 py-1.5 text-xs font-semibold text-white transition">
                                                <ImagePlus className="w-3.5 h-3.5" />
                                                <span>Tambah / Ambil Foto</span>
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    capture="environment"
                                                    multiple
                                                    className="sr-only"
                                                    onChange={(e) => {
                                                        void handleLinePhotosSelected(lineIndex, e.target.files);
                                                        e.target.value = '';
                                                    }}
                                                />
                                            </label>
                                        )}
                                    </div>
                                    {photoError && (
                                        <p className="text-xs text-rose-500 flex items-center gap-1">
                                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                            <span>{photoError}</span>
                                        </p>
                                    )}
                                    {line.photos.length > 0 && (
                                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                            {line.photos.map((photo) => (
                                                <div
                                                    key={photo.localKey}
                                                    className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden"
                                                >
                                                    <img
                                                        src={photo.previewUrl}
                                                        alt={photo.file.name}
                                                        className="w-full h-24 object-cover"
                                                    />
                                                    <div className="px-2 py-1 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                                                        <span className="truncate font-mono">{formatPhotoSizeKb(photo.sizeBytes)}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                URL.revokeObjectURL(photo.previewUrl);
                                                                updateLine(lineIndex, (prev) => ({
                                                                    ...prev,
                                                                    photos: prev.photos.filter((p) => p.localKey !== photo.localKey),
                                                                }));
                                                            }}
                                                            className="text-rose-500 hover:text-rose-400 font-semibold"
                                                        >
                                                            Hapus
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* Detail NG Block */}
                                {!isSme && (ngNum > 0 || (line.total_ng.trim() === '' && line.defects.length > 0)) && (
                                    <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-900/50 p-4 space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                                    Detail Jenis NG
                                                </span>
                                                <span
                                                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                                        ngBalanced
                                                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                                    }`}
                                                >
                                                    {ngBalanced ? (
                                                        <>✓ Jumlah NG cocok ({sumDefNg}/{ngNum})</>
                                                    ) : ngDelta > 0 ? (
                                                        <>Sisa NG belum dibagi: {ngDelta} (total rincian {sumDefNg}/{ngNum})</>
                                                    ) : ngDelta < 0 ? (
                                                        <>Kelebihan rincian NG: {Math.abs(ngDelta)} ({sumDefNg}/{ngNum})</>
                                                    ) : (
                                                        <>Perbaikan rincian {sumDefRepair} ≠ Instant Repair {repairNum}</>
                                                    )}
                                                </span>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        defects: [
                                                            ...prev.defects,
                                                            createBlankDefect(
                                                                String(Math.max(1, ngNum - sumDefNg))
                                                            ),
                                                        ],
                                                    }))
                                                }
                                                className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-900/30 transition-colors"
                                            >
                                                <Plus className="w-3.5 h-3.5" /> Tambah Jenis NG
                                            </button>
                                        </div>

                                        {lineNgError && (
                                            <p className="text-xs text-rose-600 dark:text-rose-400">
                                                {lineNgError}
                                            </p>
                                        )}

                                        <div className="space-y-2.5">
                                            {line.defects.map((def, dIdx) => (
                                                <div
                                                    key={def.localKey}
                                                    className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3"
                                                >
                                                    <div className="md:col-span-5 space-y-1">
                                                        <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                            Jenis NG <span className="text-rose-500">*</span>
                                                        </label>
                                                        <select
                                                            value={def.ng_type_id}
                                                            onChange={(e) =>
                                                                updateLine(lineIndex, (prev) => ({
                                                                    ...prev,
                                                                    defects: prev.defects.map((item, j) =>
                                                                        j === dIdx
                                                                            ? { ...item, ng_type_id: e.target.value }
                                                                            : item
                                                                    ),
                                                                }))
                                                            }
                                                            className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                                                getLineError(lineIndex, 'ng_type_id', dIdx)
                                                                    ? 'border-rose-500'
                                                                    : 'border-slate-300 dark:border-slate-700'
                                                            }`}
                                                        >
                                                            <option value="">-- Pilih Jenis NG --</option>
                                                            {groupedNgForPart.map(([group, ngList]) => (
                                                                <optgroup key={group} label={group}>
                                                                    {ngList.map((ng) => (
                                                                        <option
                                                                            key={ng.id}
                                                                            value={ng.id}
                                                                            disabled={
                                                                                usedNgIds.has(String(ng.id)) &&
                                                                                def.ng_type_id !== String(ng.id)
                                                                            }
                                                                        >
                                                                            {ng.name}
                                                                        </option>
                                                                    ))}
                                                                </optgroup>
                                                            ))}
                                                        </select>
                                                        {getLineError(lineIndex, 'ng_type_id', dIdx) && (
                                                            <p className="text-[11px] text-rose-500">
                                                                {getLineError(lineIndex, 'ng_type_id', dIdx)}
                                                            </p>
                                                        )}
                                                    </div>

                                                    <div className="md:col-span-2 space-y-1">
                                                        <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                            Qty NG <span className="text-rose-500">*</span>
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={1}
                                                            step={1}
                                                            value={def.ng_qty}
                                                            onChange={(e) =>
                                                                updateLine(lineIndex, (prev) => ({
                                                                    ...prev,
                                                                    defects: prev.defects.map((item, j) =>
                                                                        j === dIdx
                                                                            ? { ...item, ng_qty: e.target.value }
                                                                            : item
                                                                    ),
                                                                }))
                                                            }
                                                            className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                                                getLineError(lineIndex, 'ng_qty', dIdx)
                                                                    ? 'border-rose-500'
                                                                    : 'border-slate-300 dark:border-slate-700'
                                                            }`}
                                                        />
                                                        {getLineError(lineIndex, 'ng_qty', dIdx) && (
                                                            <p className="text-[11px] text-rose-500">
                                                                {getLineError(lineIndex, 'ng_qty', dIdx)}
                                                            </p>
                                                        )}
                                                    </div>

                                                    <div className="md:col-span-2 space-y-1">
                                                        <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                            Repair OK
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            step={1}
                                                            value={def.repair_ok_qty}
                                                            onChange={(e) =>
                                                                updateLine(lineIndex, (prev) =>
                                                                    applyDefectRepairChange(
                                                                        prev,
                                                                        dIdx,
                                                                        e.target.value
                                                                    )
                                                                )
                                                            }
                                                            className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                                                getLineError(lineIndex, 'repair_ok_qty', dIdx)
                                                                    ? 'border-rose-500'
                                                                    : 'border-slate-300 dark:border-slate-700'
                                                            }`}
                                                        />
                                                        {getLineError(lineIndex, 'repair_ok_qty', dIdx) && (
                                                            <p className="text-[11px] text-rose-500">
                                                                {getLineError(lineIndex, 'repair_ok_qty', dIdx)}
                                                            </p>
                                                        )}
                                                    </div>

                                                    <div className="md:col-span-2 space-y-1">
                                                        <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                            Area / Catatan NG
                                                        </label>
                                                        <input
                                                            type="text"
                                                            maxLength={200}
                                                            value={def.specified_ng_part}
                                                            onChange={(e) =>
                                                                updateLine(lineIndex, (prev) => ({
                                                                    ...prev,
                                                                    defects: prev.defects.map((item, j) =>
                                                                        j === dIdx
                                                                            ? {
                                                                                  ...item,
                                                                                  specified_ng_part: e.target.value,
                                                                              }
                                                                            : item
                                                                    ),
                                                                }))
                                                            }
                                                            placeholder="Sisi / area NG"
                                                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                                                        />
                                                    </div>

                                                    <div className="md:col-span-1 flex md:justify-end pt-4">
                                                        <button
                                                            type="button"
                                                            disabled={line.defects.length <= 1}
                                                            onClick={() =>
                                                                updateLine(lineIndex, (prev) => {
                                                                    const remaining = prev.defects.filter(
                                                                        (_, j) => j !== dIdx
                                                                    );
                                                                    const sumRepair = remaining.reduce(
                                                                        (s, d) =>
                                                                            s + toIntOrZero(d.repair_ok_qty),
                                                                        0
                                                                    );
                                                                    return {
                                                                        ...prev,
                                                                        total_instant_repair:
                                                                            String(sumRepair),
                                                                        defects: remaining,
                                                                    };
                                                                })
                                                            }
                                                            title="Hapus jenis NG"
                                                            className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-30 transition-colors"
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </section>

                {/* Sticky Action Bar (floats cleanly above MobileBottomNav on phones & aligns beside Sidebar on desktop) */}
                <div className="fixed bottom-16 md:bottom-0 left-0 md:left-60 right-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0d1321]/95 backdrop-blur px-3.5 sm:px-6 py-2.5 md:py-3">
                    <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                            <span>
                                Part: <strong className="text-slate-900 dark:text-white">{totalsSummary.partCount}</strong>
                            </span>
                            <span>
                                Cek: <strong className="text-slate-900 dark:text-white">{totalsSummary.totalChecked}</strong>
                            </span>
                            <span>
                                OK: <strong className="text-emerald-600 dark:text-emerald-400">{totalsSummary.totalOk}</strong>
                            </span>
                            <span>
                                NG: <strong className="text-rose-600 dark:text-rose-400">{totalsSummary.totalNg}</strong>
                            </span>
                            <span>
                                Repair: <strong className="text-teal-600 dark:text-teal-400">{totalsSummary.totalRepair}</strong>
                            </span>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={saveDraftExplicitly}
                                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 sm:py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                            >
                                <Save className="w-3.5 h-3.5" />
                                Draft
                            </button>
                            <button
                                type="submit"
                                disabled={submitting || options.working_areas.length === 0}
                                className="flex-[2] sm:flex-none inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 px-5 py-2.5 sm:py-2 text-xs sm:text-sm font-semibold text-white transition-colors"
                            >
                                {submitting ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        Menyimpan...
                                    </>
                                ) : (
                                    <>
                                        <Send className="w-4 h-4" />
                                        Kirim Data Inspeksi
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            </form>

            {/* Post-Submit Receipt Modal */}
            {receipt && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
                    <div
                        ref={receiptModalRef}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="receipt-dialog-title"
                        tabIndex={-1}
                        className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11192c] p-6 shadow-2xl space-y-5 focus:outline-none"
                    >
                        <div className="flex items-start gap-3">
                            <div className="rounded-xl bg-emerald-100 dark:bg-emerald-950/60 p-2.5 text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="w-6 h-6" />
                            </div>
                            <div className="flex-1 min-w-0">
                                <h2
                                    id="receipt-dialog-title"
                                    className="text-lg font-bold text-slate-900 dark:text-white"
                                >
                                    Data Inspeksi Berhasil Disimpan
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    Kode Tanda Terima:{' '}
                                    <span className="font-mono font-bold text-teal-600 dark:text-teal-300">
                                        {receipt.receipt_code}
                                    </span>
                                </p>
                            </div>
                        </div>

                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 grid grid-cols-2 gap-3 text-xs">
                            <div>
                                <span className="text-slate-500 dark:text-slate-400">Tanggal &amp; Shift</span>
                                <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {receipt.working_date} · {receipt.shift_name}
                                </p>
                            </div>
                            <div>
                                <span className="text-slate-500 dark:text-slate-400">Area Kerja</span>
                                <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {receipt.working_area_name} {receipt.plant ? `(${receipt.plant})` : ''}
                                </p>
                            </div>
                            <div>
                                <span className="text-slate-500 dark:text-slate-400">QGate</span>
                                <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {receipt.qgate_name || receipt.inspection_type_name || '—'}
                                </p>
                            </div>
                            <div>
                                <span className="text-slate-500 dark:text-slate-400">Ringkasan Qty</span>
                                <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {receipt.totals.line_count} part · OK {receipt.totals.total_ok} / NG{' '}
                                    {receipt.totals.total_ng} (Repair {receipt.totals.total_instant_repair})
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2.5">
                            <button
                                type="button"
                                onClick={() => {
                                    setReceipt(null);
                                    clearDraft(true);
                                }}
                                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors"
                            >
                                <Copy className="w-4 h-4" />
                                Isi Lagi (Salin Header)
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setReceipt(null);
                                    navigate('/inspections');
                                }}
                                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                            >
                                <History className="w-4 h-4" />
                                Lihat Riwayat Saya
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
