import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertCircle,
    Barcode,
    Camera,
    CheckCircle2,
    CloudOff,
    CloudUpload,
    Copy,
    History,
    ImagePlus,
    Loader2,
    Lock,
    MapPin,
    Plus,
    QrCode,
    RefreshCw,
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
import { triggerNotificationsRefresh } from '../utils/notifications';
import { generateUuid } from '../utils/browser';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { QrBarcodeScannerModal } from '../components/QrBarcodeScannerModal';
import { FormPageSkeleton } from '../components/Skeleton';
import { isConnectivityFailure, toFriendlyErrorMessage } from '../utils/friendlyError';
import { hapticSuccess, hapticTap } from '../utils/haptics';
import {
    OfflineInspectionItem,
    OfflineQueuedPhoto,
    enqueueOfflineInspection,
    listOfflineInspections,
    removeOfflineInspection,
    subscribeOfflineOutbox,
    syncOfflineInspections,
} from '../utils/offlineInspectionQueue';
import { loadCachedIrqOptions, saveCachedIrqOptions } from '../utils/offlineMasterCache';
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
    origin_areas?: IrqWorkingAreaOption[];
    ng_origin_defaults?: Record<string, number>;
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
    subpart_id: string;
    ng_qty: string;
    repair_ok_qty: string;
    specified_ng_part: string;
    origin_area_id?: string;
    disposition?: 'UNSPECIFIED' | 'SCRAP' | 'REWORK' | 'SORTING' | 'CONCESSION';
    replacement_needed?: boolean;
    replacement_target?: 'part' | 'subpart';
    replacement_qty?: string;
    photos: LinePhotoDraft[];
}

export interface LineReplacementItemDraft {
    ng_type_name: string;
    target: 'part' | 'subpart';
    subpart_id?: number | null;
    specific_ng_part?: string | null;
    qty: number;
}

export interface LineReplacementDocumentDraft {
    id: string;
    original_name: string;
    mime_type: string;
    file_size: number;
    storage_path: string;
    uploaded_by: number;
    uploaded_by_name: string;
    uploaded_at: string;
    note?: string | null;
}

export interface LineReplacementDraft {
    decision: 'yes' | 'no' | 'irreparable';
    requested: boolean;
    qty: number;
    subpart_id?: number | null;
    specific_ng_part?: string | null;
    items?: LineReplacementItemDraft[];
    types: string[];
    approval_status?: 'pending' | 'approved' | 'rejected';
    approved_by?: number | null;
    approved_by_name?: string | null;
    approved_at?: string | null;
    approval_note?: string | null;
    delivery_status?: 'not_shipped' | 'shipped';
    shipped_by?: number | null;
    shipped_by_name?: string | null;
    shipped_at?: string | null;
    delivery_note?: string | null;
    documents?: LineReplacementDocumentDraft[];
}

export interface FormLineDraft {
    localKey: string;
    method_id: string;
    part_variant_id: number | null;
    part_snapshot: PartSearchItem | null;
    subpart_id: string;
    total_ok: string;
    replacement?: LineReplacementDraft;
    total_ng: string;
    total_instant_repair: string;
    is_first_pass?: boolean;
    lot_no?: string;
    kanban_id?: string;
    do_number?: string;
    remarks: string;
    defects: FormDefectDraft[];
    photos: LinePhotoDraft[];
}

export function isSmeMethodOption(method?: { code?: string; name?: string } | null): boolean {
    if (!method) return false;
    return (method.code || '').toUpperCase() === 'SME' || /\bsme\b/i.test(method.name || '');
}

export function buildLineReplacementFromDefects(
    line: FormLineDraft,
    allNgTypes: IrqNgTypeOption[],
    hadExistingReplacement = false
): LineReplacementDraft | undefined {
    const lineSubparts = line.part_snapshot?.subparts || [];
    const ngById = new Map(allNgTypes.map((ng) => [String(ng.id), ng]));
    const items: LineReplacementItemDraft[] = [];

    for (const def of line.defects) {
        if (!def.replacement_needed) continue;
        const ngName = (ngById.get(String(def.ng_type_id))?.name || '').trim();
        const sp = def.subpart_id
            ? lineSubparts.find((item) => String(item.id) === def.subpart_id)
            : undefined;
        const spName = (sp?.name || def.specified_ng_part || '').trim();
        const target: 'part' | 'subpart' =
            def.replacement_target === 'subpart' && spName ? 'subpart' : 'part';
        const rawQty = (def.replacement_qty || '').trim();
        const fallbackQty = /^\d+$/.test((def.ng_qty || '').trim()) ? Number(def.ng_qty.trim()) : 1;
        const parsedQty = /^\d+$/.test(rawQty) && Number(rawQty) > 0 ? Number(rawQty) : Math.max(1, fallbackQty);

        items.push({
            ng_type_name: ngName,
            target,
            ...(target === 'subpart' && sp?.id ? { subpart_id: sp.id } : {}),
            ...(target === 'subpart' && spName ? { specific_ng_part: spName } : {}),
            qty: parsedQty,
        });
    }

    if (items.length === 0) {
        return hadExistingReplacement
            ? { decision: 'no', requested: false, qty: 0, types: [] }
            : undefined;
    }

    const totalQty = items.reduce((sum, it) => sum + it.qty, 0);
    const uniqueSubparts = Array.from(
        new Set(
            items
                .filter((it) => it.target === 'subpart' && it.specific_ng_part)
                .map((it) => it.specific_ng_part as string)
        )
    );
    const uniqueTypes = Array.from(
        new Set(items.map((it) => it.ng_type_name).filter(Boolean))
    );

    return {
        decision: 'yes',
        requested: true,
        qty: totalQty,
        ...(uniqueSubparts.length > 0 ? { specific_ng_part: uniqueSubparts.join(', ').slice(0, 150) } : {}),
        items,
        types: uniqueTypes,
    };
}

export function hydrateDefectsReplacement<T extends FormDefectDraft>(
    defects: T[],
    lineReplacement: LineReplacementDraft | undefined,
    allNgTypes: IrqNgTypeOption[],
    lineSubparts: PartSubpartOption[]
): T[] {
    if (!lineReplacement?.requested || defects.length === 0) return defects;
    const ngById = new Map(allNgTypes.map((ng) => [String(ng.id), ng]));
    const items = lineReplacement.items || [];

    if (items.length > 0) {
        const usedItemIndexes = new Set<number>();
        return defects.map((def) => {
            const defNgName = (ngById.get(String(def.ng_type_id))?.name || '').trim().toLowerCase();
            const defSp = def.subpart_id
                ? lineSubparts.find((sp) => String(sp.id) === def.subpart_id)
                : undefined;
            const defSpName = (defSp?.name || def.specified_ng_part || '').trim().toLowerCase();

            let matchIdx = items.findIndex((it, idx) => {
                if (usedItemIndexes.has(idx)) return false;
                const ngMatch = !it.ng_type_name || it.ng_type_name.trim().toLowerCase() === defNgName;
                const spMatch =
                    it.target === 'subpart'
                        ? (it.subpart_id != null && String(it.subpart_id) === def.subpart_id) ||
                          (Boolean(it.specific_ng_part) &&
                              it.specific_ng_part!.trim().toLowerCase() === defSpName)
                        : true;
                return ngMatch && spMatch;
            });
            if (matchIdx === -1) {
                matchIdx = items.findIndex(
                    (it, idx) =>
                        !usedItemIndexes.has(idx) &&
                        Boolean(it.ng_type_name) &&
                        it.ng_type_name.trim().toLowerCase() === defNgName
                );
            }
            if (matchIdx === -1) return def;
            usedItemIndexes.add(matchIdx);
            const matched = items[matchIdx];
            return {
                ...def,
                replacement_needed: true,
                replacement_target: matched.target,
                replacement_qty: String(matched.qty),
            };
        });
    }

    // Legacy records without per-defect items: pre-check the first defect cleanly
    const legacyTarget: 'part' | 'subpart' = lineReplacement.specific_ng_part ? 'subpart' : 'part';
    return defects.map((def, idx) =>
        idx === 0
            ? {
                  ...def,
                  replacement_needed: true,
                  replacement_target: legacyTarget,
                  replacement_qty: String(lineReplacement.qty || def.ng_qty || '1'),
              }
            : def
    );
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
        replacement: undefined,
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

export function createBlankDefect(ngQty = '1', repairOkQty = '0', defaultSubpartId = ''): FormDefectDraft {
    return {
        localKey: generateUuid(),
        ng_type_id: '',
        subpart_id: defaultSubpartId,
        ng_qty: ngQty,
        repair_ok_qty: repairOkQty,
        specified_ng_part: '',
        photos: [],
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
    qgateId?: string;
    selectedPart: PartSearchItem | null;
    onSelect: (part: PartSearchItem) => void;
    onClear: () => void;
    onRequestCameraScan?: () => void;
    externalScanMatch?: { nonce: number; code: string; items: PartSearchItem[] } | null;
    errorMessage?: string;
    disabledReason?: string;
}

export const PartSelectorField: React.FC<PartSelectorProps> = ({
    areaId,
    plant,
    qgateId,
    selectedPart,
    onSelect,
    onClear,
    onRequestCameraScan,
    externalScanMatch,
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
        if (qgateId) params.set('qgate_id', qgateId);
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
    }, [areaId, plant, qgateId]);

    useEffect(() => {
        if (!externalScanMatch || !externalScanMatch.items.length) return;
        setShowBarcodeBox(true);
        setBarcodeInput(externalScanMatch.code);
        setMultiMatches(externalScanMatch.items);
        setBarcodeNotice(
            `Ditemukan ${externalScanMatch.items.length} varian part untuk "${externalScanMatch.code}". Pilih varian yang sesuai:`
        );
    }, [externalScanMatch]);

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
                if (qgateId) params.set('qgate_id', qgateId);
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
    }, [openDropdown, areaId, plant, qgateId, searchText]);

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
            if (plant) params.set('plant', plant);
            if (qgateId) params.set('qgate_id', qgateId);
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
                <div className="flex items-center gap-1.5">
                    {onRequestCameraScan && (
                        <button
                            type="button"
                            disabled={isLocked}
                            onClick={onRequestCameraScan}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/40 bg-teal-50 dark:bg-teal-950/30 px-2.5 py-1 text-xs font-medium text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                            <QrCode className="w-3.5 h-3.5" />
                            Kamera Part
                        </button>
                    )}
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
    const roleTextCombined = `${user?.role_name || ''} ${user?.role || ''}`.trim();
    const canSelectLocationManually =
        canSwitchPlantManually ||
        can('inspection.edit_all') ||
        (Boolean(roleTextCombined) && !/\boperator\b/i.test(roleTextCombined));
    const isCustomerPlacement = user?.plant === 'CUSTOMER';
    const isStrictOperatorAccount = !canSelectLocationManually;
    const lockedOperatorPlant: PlacementPlant | null = isStrictOperatorAccount
        ? isCustomerPlacement
            ? 'CUSTOMER'
            : user?.plant === 'GIIC'
              ? 'GIIC'
              : 'KIIC'
        : null;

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
    const lastGpsFixRef = useRef<{ plant: PlantCode; accuracyMeters?: number } | null>(null);
    const [gpsMismatchLock, setGpsMismatchLock] = useState<{
        detectedPlant: PlantCode;
        accountPlant: PlantCode;
        accuracyMeters?: number;
    } | null>(null);

    const [operationId, setOperationId] = useState<string>(() => generateUuid());
    const [workingDate, setWorkingDate] = useState<string>(() => getJakartaTodayIso());
    const [workingAreaId, setWorkingAreaId] = useState<string>('');
    const selectedAreaObj = options?.working_areas.find((a) => String(a.id) === workingAreaId);
    const assignedCustAreaId = options?.auto_context?.customer_working_area_id;
    const isCustomerOrExternalArea =
        selectedAreaObj?.site_plant === 'CUSTOMER' || selectedAreaObj?.area_type === 'external';
    const canReplace =
        user?.role_name?.trim().toLowerCase() === 'super admin' ||
        (isCustomerPlacement &&
            Boolean(workingAreaId) &&
            (assignedCustAreaId
                ? Number(workingAreaId) === assignedCustAreaId
                : isCustomerOrExternalArea)) ||
        (canSelectLocationManually && Boolean(workingAreaId) && isCustomerOrExternalArea);
    const [shiftId, setShiftId] = useState<string>('');
    const [qgateId, setQgateId] = useState<string>('');
    const [cameraScanOpen, setCameraScanOpen] = useState(false);
    const [areaBarcodeLoading, setAreaBarcodeLoading] = useState(false);
    const [areaBarcodeNotice, setAreaBarcodeNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
    const [honeywellBuffer, setHoneywellBuffer] = useState('');
    const honeywellInputRef = useRef<HTMLInputElement>(null);
    const honeywellDebounceRef = useRef<number | null>(null);
    const lastHardwareScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
    const partSectionRef = useRef<HTMLElement | null>(null);
    const [pendingPartMatches, setPendingPartMatches] = useState<{
        lineIndex: number;
        nonce: number;
        code: string;
        items: PartSearchItem[];
    } | null>(null);
    const [lines, setLines] = useState<FormLineDraft[]>([createBlankLine()]);

    const [fieldErrors, setFieldErrors] = useState<FieldErrorEntry[]>([]);
    const [highlightedErrorKey, setHighlightedErrorKey] = useState<string | null>(null);
    const highlightTimerRef = useRef<number | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [uncertainWarning, setUncertainWarning] = useState<string | null>(null);
    const [draftMessage, setDraftMessage] = useState<string | null>(null);
    const [offlineSavedBanner, setOfflineSavedBanner] = useState<string | null>(null);
    const [offlineQueue, setOfflineQueue] = useState<OfflineInspectionItem[]>([]);
    const [syncingOffline, setSyncingOffline] = useState(false);
    const [restoredFromDraft, setRestoredFromDraft] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [receipt, setReceipt] = useState<ReceiptState | null>(null);

    const receiptModalRef = useRef<HTMLDivElement>(null);

    const draftKey = user ? `qgate_inspection_draft_v3_${user.id}` : null;
    const stickyAreaKey = user ? `qgate_sticky_area_v1_${user.id}` : null;
    const stickyQgateKey = user ? `qgate_sticky_qgate_v1_${user.id}` : null;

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

    const persistStickyQgate = useCallback(
        (id: string) => {
            if (!stickyQgateKey) return;
            try {
                if (id) localStorage.setItem(stickyQgateKey, id);
                else localStorage.removeItem(stickyQgateKey);
            } catch {
                /* ignore */
            }
        },
        [stickyQgateKey]
    );

    const readStickyQgate = useCallback(() => {
        if (!stickyQgateKey) return '';
        try {
            return localStorage.getItem(stickyQgateKey) || '';
        } catch {
            return '';
        }
    }, [stickyQgateKey]);

    // Load & subscribe to IndexedDB Offline Outbox
    const refreshOfflineQueue = useCallback(async () => {
        if (!user) return;
        const items = await listOfflineInspections(user.id);
        setOfflineQueue(items);
    }, [user]);

    useEffect(() => {
        void refreshOfflineQueue();
        return subscribeOfflineOutbox(() => {
            void refreshOfflineQueue();
        });
    }, [refreshOfflineQueue]);

    const handleSyncOfflineNow = useCallback(async () => {
        if (!user || syncingOffline) return;
        setSyncingOffline(true);
        try {
            const res = await syncOfflineInspections(user.id);
            await refreshOfflineQueue();
            if (res.syncedCount > 0) {
                hapticSuccess();
                setDraftMessage(
                    `${res.syncedCount} data inspeksi offline berhasil terkirim ke server sesuai jam & tanggal aslinya${
                        res.receipts.length ? ` (${res.receipts.join(', ')})` : ''
                    }.`
                );
                window.setTimeout(() => setDraftMessage(null), 6000);
            } else if (res.remainingCount > 0 && typeof navigator !== 'undefined' && !navigator.onLine) {
                setSubmitError('Perangkat masih offline. Data tetap aman di antrean dan akan terkirim otomatis saat koneksi kembali.');
            }
        } finally {
            setSyncingOffline(false);
        }
    }, [user, syncingOffline, refreshOfflineQueue]);

    const runPlantDetect = useCallback(async () => {
        if (isCustomerPlacement) {
            lastGpsFixRef.current = null;
            setGpsMismatchLock(null);
            setPlantInfo({
                plant: 'CUSTOMER',
                source: 'customer',
                message: 'Penempatan Customer / Luar Area KIIC & GIIC (diatur Admin).',
            });
            return;
        }
        if (lockedOperatorPlant === 'KIIC' || lockedOperatorPlant === 'GIIC') {
            setDetectingPlant(true);
            try {
                const gpsRes = await detectAutoPlantFromGps(lockedOperatorPlant);
                if (gpsRes.source === 'gps') {
                    lastGpsFixRef.current = {
                        plant: gpsRes.plant,
                        accuracyMeters: gpsRes.accuracyMeters,
                    };
                } else {
                    lastGpsFixRef.current = null;
                }
                const gpsDiffers = gpsRes.source === 'gps' && gpsRes.plant !== lockedOperatorPlant;
                const accuracyOk =
                    gpsRes.accuracyMeters === undefined || gpsRes.accuracyMeters <= 3000;
                const closerDistKm =
                    gpsRes.plant === 'GIIC' ? gpsRes.distanceGiicKm : gpsRes.distanceKiicKm;
                const nearOppositePlant = closerDistKm === undefined || closerDistKm <= 8;
                const shouldBlock = gpsDiffers && accuracyOk && nearOppositePlant;
                setGpsMismatchLock(
                    shouldBlock
                        ? {
                              detectedPlant: gpsRes.plant,
                              accountPlant: lockedOperatorPlant,
                              accuracyMeters: gpsRes.accuracyMeters,
                          }
                        : null
                );
                setPlantInfo({
                    plant: lockedOperatorPlant,
                    source: 'account',
                    message: shouldBlock
                        ? `Input inspeksi diblokir: lokasi GPS terdeteksi di ${gpsRes.plant}, sedangkan akun Operator Anda khusus plant ${lockedOperatorPlant}.`
                        : gpsDiffers
                          ? `GPS mendeteksi lokasi ${gpsRes.plant}, namun akun Operator Anda terkunci khusus plant ${lockedOperatorPlant} (hanya dapat input inspeksi di ${lockedOperatorPlant}).`
                          : `Akun Operator terdaftar khusus plant ${lockedOperatorPlant}.`,
                });
            } finally {
                setDetectingPlant(false);
            }
            return;
        }
        setDetectingPlant(true);
        try {
            const res = canSwitchPlantManually
                ? await detectPlantFromGpsOrAccount(user?.plant, true)
                : await detectAutoPlantFromGps(user?.plant);
            lastGpsFixRef.current =
                res.source === 'gps'
                    ? { plant: res.plant, accuracyMeters: res.accuracyMeters }
                    : null;
            setGpsMismatchLock(null);
            setPlantInfo(res);
        } finally {
            setDetectingPlant(false);
        }
    }, [canSwitchPlantManually, isCustomerPlacement, lockedOperatorPlant, user?.plant]);

    useEffect(() => {
        void runPlantDetect();
    }, [runPlantDetect]);

    const loadOptions = useCallback(async () => {
        setLoadingOptions(true);
        setLoadError(null);
        try {
            let data: IrqOptionsPayload & { success?: boolean };
            try {
                data = await apiRequest<IrqOptionsPayload & { success: boolean }>('/irq/options');
                saveCachedIrqOptions(user?.id, data);
            } catch (fetchErr) {
                const cached = loadCachedIrqOptions<IrqOptionsPayload>(user?.id);
                if (cached?.data && isConnectivityFailure(fetchErr)) {
                    data = cached.data;
                } else {
                    throw fetchErr;
                }
            }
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
            const stickyAreaObj = savedStickyAreaId
                ? data.working_areas.find((a) => String(a.id) === savedStickyAreaId)
                : undefined;
            const stickyAreaPlantOk =
                !lockedOperatorPlant ||
                (lockedOperatorPlant === 'CUSTOMER'
                    ? stickyAreaObj?.site_plant === 'CUSTOMER' || stickyAreaObj?.area_type === 'external'
                    : stickyAreaObj?.site_plant === lockedOperatorPlant);
            const stickyValid = Boolean(stickyAreaObj) && stickyAreaPlantOk;
            const savedStickyQgateId = readStickyQgate();
            const rawStickyQgateObj = savedStickyQgateId
                ? (data.qgates || []).find((q) => String(q.id) === savedStickyQgateId)
                : undefined;
            const stickyQgateObj =
                rawStickyQgateObj &&
                (lockedOperatorPlant === 'KIIC' || lockedOperatorPlant === 'GIIC') &&
                rawStickyQgateObj.plant !== lockedOperatorPlant
                    ? undefined
                    : rawStickyQgateObj;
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
                                  : stickyQgateObj?.working_area_id
                                    ? String(stickyQgateObj.working_area_id)
                                    : draftAreaAllowed
                                      ? String(parsed.workingAreaId)
                                      : '';
                            const draftQgateAllowed =
                                Boolean(parsed.qgateId) &&
                                (data.qgates || []).some((q) => String(q.id) === String(parsed.qgateId));
                            setWorkingAreaId(resolvedAreaId);
                            if (stickyQgateObj) setQgateId(String(stickyQgateObj.id));
                            else if (draftQgateAllowed) setQgateId(String(parsed.qgateId));
                            setLines(
                                parsed.lines.map((l: Partial<FormLineDraft>) => ({
                                    ...createBlankLine(defaultMethod),
                                    ...l,
                                    subpart_id: typeof l.subpart_id === 'string' ? l.subpart_id : '',
                                    defects: Array.isArray(l.defects)
                                        ? l.defects.map((d: Partial<FormDefectDraft>) => ({
                                              ...createBlankDefect(),
                                              ...d,
                                              subpart_id: typeof d.subpart_id === 'string' ? d.subpart_id : '',
                                              photos: [],
                                          }))
                                        : [],
                                    photos: [],
                                }))
                            );
                            const hasSelectedPartInDraft = parsed.lines.some(
                                (l: Partial<FormLineDraft>) => Boolean(l.part_variant_id)
                            );
                            setOperationId(
                                hasSelectedPartInDraft &&
                                    typeof parsed.operationId === 'string' &&
                                    parsed.operationId
                                    ? parsed.operationId
                                    : generateUuid()
                            );
                            setRestoredFromDraft(hasSelectedPartInDraft);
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
                      : stickyQgateObj?.working_area_id
                        ? String(stickyQgateObj.working_area_id)
                        : '';
                setWorkingAreaId((prev) => (assignedCustomerValid ? assignedCustomerAreaId : prev || resolvedAreaId));
                if (stickyQgateObj) setQgateId(String(stickyQgateObj.id));
                setLines((prev) =>
                    prev.map((line) => (line.method_id ? line : { ...line, method_id: defaultMethod }))
                );
            }
        } catch (err) {
            setLoadError(toFriendlyErrorMessage(err, 'Gagal memuat opsi master inspeksi.'));
        } finally {
            setLoadingOptions(false);
        }
    }, [draftKey, isCustomerPlacement, lockedOperatorPlant, readStickyArea, readStickyQgate, user?.id]);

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
                is_first_pass: l.is_first_pass ?? true,
                lot_no: l.lot_no || '',
                kanban_id: l.kanban_id || '',
                do_number: l.do_number || '',
                replacement: l.replacement,
                remarks: l.remarks,
                defects: l.defects.map((d) => ({
                    localKey: d.localKey,
                    ng_type_id: d.ng_type_id,
                    subpart_id: d.subpart_id,
                    ng_qty: d.ng_qty,
                    repair_ok_qty: d.repair_ok_qty,
                    specified_ng_part: d.specified_ng_part,
                    origin_area_id: d.origin_area_id || '',
                    disposition: d.disposition || 'UNSPECIFIED',
                    replacement_needed: Boolean(d.replacement_needed),
                    replacement_target: d.replacement_target,
                    replacement_qty: d.replacement_qty,
                })),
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
            for (const d of l.defects) {
                for (const dp of d.photos) URL.revokeObjectURL(dp.previewUrl);
            }
        }
        const defaultMethod = options?.methods[0]?.id ? String(options.methods[0].id) : '';
        if (!keepHeader) {
            persistStickyArea('');
            persistStickyQgate('');
            setWorkingAreaId('');
            setQgateId('');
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
        setPendingPartMatches(null);
        setFieldErrors([]);
        setHighlightedErrorKey(null);
        setSubmitError(null);
        setUncertainWarning(null);
        setRestoredFromDraft(false);
        if (draftKey) localStorage.removeItem(draftKey);
    };

    useDialogFocus(
        receiptModalRef,
        () => {
            setReceipt(null);
            focusHardwareScannerAfterLocation();
        },
        false,
        Boolean(receipt)
    );

    const getFieldErrorDomKey = useCallback((entry: FieldErrorEntry): string => {
        if (entry.lineIndex === undefined) return entry.field;
        if (entry.defectIndex !== undefined) {
            return `line-${entry.lineIndex}-defect-${entry.defectIndex}-${entry.field}`;
        }
        return `line-${entry.lineIndex}-${entry.field}`;
    }, []);

    const errorHighlightClass = useCallback(
        (domKey: string) =>
            highlightedErrorKey === domKey
                ? 'ring-2 ring-rose-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900 rounded-xl animate-pulse'
                : '',
        [highlightedErrorKey]
    );

    const scrollToErrorEntry = useCallback(
        (entry?: FieldErrorEntry) => {
            window.setTimeout(() => {
                if (entry) {
                    const domKey = getFieldErrorDomKey(entry);
                    const candidateKeys = [domKey];
                    if (entry.lineIndex !== undefined && entry.defectIndex !== undefined) {
                        candidateKeys.push(`line-${entry.lineIndex}-defect-${entry.defectIndex}`);
                    }
                    if (entry.lineIndex !== undefined) {
                        candidateKeys.push(`line-${entry.lineIndex}-defects`, `line-${entry.lineIndex}`);
                    }
                    for (const key of candidateKeys) {
                        const el = document.querySelector<HTMLElement>(`[data-error-key="${key}"]`);
                        if (el) {
                            setHighlightedErrorKey(key);
                            if (highlightTimerRef.current !== null) {
                                window.clearTimeout(highlightTimerRef.current);
                            }
                            highlightTimerRef.current = window.setTimeout(() => {
                                setHighlightedErrorKey(null);
                            }, 2800);
                            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            const focusTarget = el.matches('input, select, button, textarea')
                                ? el
                                : el.querySelector<HTMLElement>(
                                      'select:not([disabled]), input:not([disabled]):not([type="file"]), button:not([disabled])'
                                  );
                            if (focusTarget) {
                                focusTarget.focus({ preventScroll: true });
                            }
                            return;
                        }
                    }
                }
                const banner =
                    document.getElementById('form-top-error-banner') ||
                    document.getElementById('bottom-error-summary');
                banner?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 60);
        },
        [getFieldErrorDomKey]
    );

    useEffect(() => {
        return () => {
            if (highlightTimerRef.current !== null) {
                window.clearTimeout(highlightTimerRef.current);
            }
        };
    }, []);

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

    const selectedQgate = useMemo(() => {
        if (!options?.qgates || !qgateId) return null;
        return options.qgates.find((q) => String(q.id) === qgateId) || null;
    }, [options?.qgates, qgateId]);

    // Derive strict effective plant from selected Location -> selected Area Kerja -> plantInfo
    // so KIIC and GIIC parts never mix even when switching Locations or in Customer/Semua Area mode.
    const activeFormPlant: PlantCode | undefined = useMemo(() => {
        if (selectedQgate?.plant === 'KIIC' || selectedQgate?.plant === 'GIIC') {
            return selectedQgate.plant;
        }
        if (selectedWorkingArea?.site_plant === 'KIIC' || selectedWorkingArea?.site_plant === 'GIIC') {
            return selectedWorkingArea.site_plant;
        }
        return plantInfo.plant === 'KIIC' || plantInfo.plant === 'GIIC' ? plantInfo.plant : undefined;
    }, [selectedQgate, selectedWorkingArea, plantInfo.plant]);

    const plantQgates = useMemo(() => {
        if (!options?.qgates) return [];
        const filterPlant = activeFormPlant || plantInfo.plant;
        return options.qgates.filter(
            (qg) =>
                (filterPlant === 'CUSTOMER' || qg.plant === filterPlant) &&
                (!qg.working_area_id || !workingAreaId || String(qg.working_area_id) === workingAreaId)
        );
    }, [options?.qgates, activeFormPlant, plantInfo.plant, workingAreaId]);

    const manualLocationOptions = useMemo(() => {
        if (!options?.qgates) return [];
        return plantInfo.plant === 'CUSTOMER'
            ? options.qgates
            : options.qgates.filter((qg) => qg.plant === plantInfo.plant);
    }, [options?.qgates, plantInfo.plant]);

    const focusHardwareScannerAfterLocation = useCallback(() => {
        window.setTimeout(() => {
            if (!cameraScanOpen) {
                honeywellInputRef.current?.focus({ preventScroll: true });
            }
        }, 120);
    }, [cameraScanOpen]);

    const handleManualLocationChange = useCallback(
        (nextId: string) => {
            setQgateId(nextId);
            persistStickyQgate(nextId);
            setFieldErrors((prev) => prev.filter((err) => err.field !== 'qgate_id'));
            setPendingPartMatches(null);
            if (!nextId) {
                setAreaBarcodeNotice(null);
                return;
            }
            const chosen = options?.qgates?.find((q) => String(q.id) === nextId);
            if (!chosen) return;
            if (!isCustomerPlacement && chosen.plant && chosen.plant !== plantInfo.plant) {
                if (canSwitchPlantManually) saveManualPlant(chosen.plant);
                setPlantInfo({
                    plant: chosen.plant,
                    source: 'gps',
                    message: `Lokasi aktif disesuaikan ke ${chosen.plant} (${chosen.name}).`,
                });
            }
            const areaMap = new Map((options?.working_areas || []).map((a) => [String(a.id), a]));
            const linkedArea = chosen.working_area_id ? areaMap.get(String(chosen.working_area_id)) : undefined;
            if (linkedArea) {
                const nextAreaId = String(linkedArea.id);
                persistStickyArea(nextAreaId);
                setFieldErrors((prev) => prev.filter((err) => err.field !== 'working_area_id'));
                if (nextAreaId !== workingAreaId) {
                    setWorkingAreaId(nextAreaId);
                    setLines((prev) =>
                        prev.map((line) => ({
                            ...line,
                            part_variant_id: null,
                            replacement: undefined,
                            part_snapshot: null,
                            subpart_id: '',
                        }))
                    );
                }
                hapticSuccess();
                setAreaBarcodeNotice({
                    type: 'ok',
                    text: `Location "${chosen.name}" (${chosen.plant}) & Area Kerja "${linkedArea.name}" terisi! Langsung arahkan laser ke barcode Part (tanpa perlu klik lagi).`,
                });
                focusHardwareScannerAfterLocation();
            } else {
                const currentAreaObj = workingAreaId ? areaMap.get(workingAreaId) : undefined;
                if (
                    currentAreaObj &&
                    currentAreaObj.site_plant &&
                    currentAreaObj.site_plant !== 'CUSTOMER' &&
                    currentAreaObj.site_plant !== chosen.plant
                ) {
                    setWorkingAreaId('');
                    persistStickyArea('');
                    setLines((prev) =>
                        prev.map((line) => ({
                            ...line,
                            part_variant_id: null,
                            replacement: undefined,
                            part_snapshot: null,
                            subpart_id: '',
                        }))
                    );
                }
                hapticTap();
                setAreaBarcodeNotice({
                    type: 'ok',
                    text: `Location "${chosen.name}" (${chosen.plant}) diset Berlaku di Semua Area. Pilih atau scan Area Kerja untuk memfilter part ${chosen.plant}.`,
                });
            }
        },
        [
            canSwitchPlantManually,
            focusHardwareScannerAfterLocation,
            isCustomerPlacement,
            options?.qgates,
            options?.working_areas,
            persistStickyArea,
            persistStickyQgate,
            plantInfo.plant,
            workingAreaId,
        ]
    );

    // Guarantee Area Kerja always stays synced when selected Location maps to a dedicated working_area_id
    useEffect(() => {
        if (loadingOptions || isCustomerPlacement || !options || !selectedQgate?.working_area_id) return;
        const targetAreaId = String(selectedQgate.working_area_id);
        const areaExists = options.working_areas.some((a) => String(a.id) === targetAreaId);
        if (areaExists && workingAreaId !== targetAreaId) {
            setWorkingAreaId(targetAreaId);
            persistStickyArea(targetAreaId);
            setFieldErrors((prev) => prev.filter((err) => err.field !== 'working_area_id'));
        }
    }, [loadingOptions, isCustomerPlacement, options, selectedQgate, workingAreaId, persistStickyArea]);

    const updateLine = (index: number, updater: (prev: FormLineDraft) => FormLineDraft) => {
        setLines((prev) => prev.map((line, i) => (i === index ? updater(line) : line)));
    };

    const areaScanInFlightRef = useRef(false);

    const resolveAreaBarcode = useCallback(
        async (rawCode: string) => {
            const code = rawCode.trim();
            if (!code || areaScanInFlightRef.current) return;

            areaScanInFlightRef.current = true;
            setAreaBarcodeLoading(true);
            setAreaBarcodeNotice(null);
            try {
                const res = await apiRequest<{
                    kind?: 'qgate' | 'area';
                    qgate?: IrqQGateOption | null;
                    area?: (IrqWorkingAreaOption & { site_plant?: PlacementPlant }) | null;
                    linked_qgates?: IrqQGateOption[];
                }>(`/irq/areas/resolve-barcode?barcode=${encodeURIComponent(code)}&plant=${plantInfo.plant}`);

                if (res.kind === 'qgate' && res.qgate) {
                    const scannedQgate = res.qgate;
                    const linkedArea = res.area || null;
                    // Ensure scanned Location & Area exist in local options state immediately so labels never stay blank
                    setOptions((prev) => {
                        if (!prev) return prev;
                        const hasQg = prev.qgates?.some((q) => Number(q.id) === Number(scannedQgate.id));
                        const nextQgates = hasQg
                            ? prev.qgates
                            : [...(prev.qgates || []), scannedQgate];
                        const hasArea =
                            !linkedArea ||
                            prev.working_areas.some((a) => Number(a.id) === Number(linkedArea.id));
                        const nextAreas = hasArea
                            ? prev.working_areas
                            : [...prev.working_areas, linkedArea];
                        if (hasQg && hasArea) return prev;
                        return {
                            ...prev,
                            qgates: nextQgates,
                            working_areas: nextAreas,
                        };
                    });
                    const nextQgateId = String(scannedQgate.id);
                    const plantChanged =
                        !isStrictOperatorAccount &&
                        !isCustomerPlacement &&
                        scannedQgate.plant &&
                        scannedQgate.plant !== plantInfo.plant;
                    if (plantChanged && (scannedQgate.plant === 'KIIC' || scannedQgate.plant === 'GIIC')) {
                        if (canSwitchPlantManually) saveManualPlant(scannedQgate.plant);
                        setPlantInfo({
                            plant: scannedQgate.plant,
                            source: 'gps',
                            message: `Lokasi disesuaikan ke ${scannedQgate.plant} sesuai ${scannedQgate.name}.`,
                        });
                    }
                    setQgateId(nextQgateId);
                    persistStickyQgate(nextQgateId);
                    setFieldErrors((prev) => prev.filter((err) => err.field !== 'qgate_id'));
                    setPendingPartMatches(null);

                    if (linkedArea) {
                        if (
                            !isStrictOperatorAccount &&
                            !isCustomerPlacement &&
                            linkedArea.site_plant &&
                            linkedArea.site_plant !== (plantChanged ? scannedQgate.plant : plantInfo.plant)
                        ) {
                            if (canSwitchPlantManually && (linkedArea.site_plant === 'KIIC' || linkedArea.site_plant === 'GIIC')) {
                                saveManualPlant(linkedArea.site_plant);
                            }
                            setPlantInfo({
                                plant: linkedArea.site_plant,
                                source: linkedArea.site_plant === 'CUSTOMER' ? 'customer' : 'gps',
                                message: `Lokasi disesuaikan ke ${linkedArea.site_plant} sesuai ${scannedQgate.name} (${linkedArea.name}).`,
                            });
                        }
                        const nextAreaId = String(linkedArea.id);
                        const changedArea = nextAreaId !== workingAreaId || Boolean(plantChanged);
                        persistStickyArea(nextAreaId);
                        setFieldErrors((prev) => prev.filter((err) => err.field !== 'working_area_id'));
                        setWorkingAreaId(nextAreaId);
                        if (changedArea) {
                            setLines((prev) =>
                                prev.map((line) => ({
                                    ...line,
                                    part_variant_id: null,
                                    replacement: undefined,
                                    part_snapshot: null,
                                    subpart_id: '',
                                }))
                            );
                        }
                        hapticSuccess();
                        setAreaBarcodeNotice({
                            type: 'ok',
                            text: `Location "${scannedQgate.name}" (${scannedQgate.plant}) & Area "${linkedArea.name}" terisi! Langsung tembak / scan barcode Part (tanpa perlu klik lagi).`,
                        });
                        focusHardwareScannerAfterLocation();
                    } else {
                        const currentAreaObj = options?.working_areas.find((a) => String(a.id) === workingAreaId);
                        const areaPlantMismatch =
                            currentAreaObj &&
                            currentAreaObj.site_plant &&
                            currentAreaObj.site_plant !== 'CUSTOMER' &&
                            currentAreaObj.site_plant !== scannedQgate.plant;
                        if (areaPlantMismatch || plantChanged) {
                            if (areaPlantMismatch) {
                                setWorkingAreaId('');
                                persistStickyArea('');
                            }
                            setLines((prev) =>
                                prev.map((line) => ({
                                    ...line,
                                    part_variant_id: null,
                                    replacement: undefined,
                                    part_snapshot: null,
                                    subpart_id: '',
                                }))
                            );
                        }
                        hapticSuccess();
                        setAreaBarcodeNotice({
                            type: 'ok',
                            text: workingAreaId && !areaPlantMismatch
                                ? `Location "${scannedQgate.name}" (${scannedQgate.plant}) terisi! Langsung arahkan scanner ke barcode Part.`
                                : `Location "${scannedQgate.name}" (${scannedQgate.plant}) dipindai. Location ini Semua Area — silakan scan atau pilih Area Kerja ${scannedQgate.plant}.`,
                        });
                        if (workingAreaId && !areaPlantMismatch) {
                            focusHardwareScannerAfterLocation();
                        }
                    }
                    return;
                }

                if (res.area) {
                    const scannedArea = res.area;
                    setOptions((prev) => {
                        if (!prev) return prev;
                        const exists = prev.working_areas.some((a) => Number(a.id) === Number(scannedArea.id));
                        if (exists) return prev;
                        return { ...prev, working_areas: [...prev.working_areas, scannedArea] };
                    });
                    if (
                        !isStrictOperatorAccount &&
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
                    const linkedQgates = res.linked_qgates || [];
                    if (nextId !== workingAreaId) {
                        setWorkingAreaId(nextId);
                        if (linkedQgates.length === 1) {
                            const autoQgId = String(linkedQgates[0].id);
                            setQgateId(autoQgId);
                            persistStickyQgate(autoQgId);
                            setFieldErrors((prev) => prev.filter((err) => err.field !== 'qgate_id'));
                        } else {
                            setQgateId('');
                            persistStickyQgate('');
                        }
                        setLines((prev) =>
                            prev.map((line) => ({
                                ...line,
                                part_variant_id: null,
                                replacement: undefined,
                                part_snapshot: null,
                                subpart_id: '',
                            }))
                        );
                    } else if (!qgateId && linkedQgates.length === 1) {
                        const autoQgId = String(linkedQgates[0].id);
                        setQgateId(autoQgId);
                        persistStickyQgate(autoQgId);
                    }
                    hapticSuccess();
                    const readyForPart = Boolean(linkedQgates.length === 1 || qgateId);
                    setAreaBarcodeNotice({
                        type: 'ok',
                        text:
                            linkedQgates.length === 1
                                ? `Area "${scannedArea.name}" & Location "${linkedQgates[0].name}" terisi! Langsung tembak / scan barcode Part (tanpa perlu klik lagi).`
                                : readyForPart
                                  ? `Area aktif: ${scannedArea.name}. Langsung tembak / scan barcode Part.`
                                  : `Area aktif: ${scannedArea.name} (${scannedArea.code}). Silakan scan barcode Location.`,
                    });
                    if (readyForPart) {
                        focusHardwareScannerAfterLocation();
                    }
                }
            } catch (err) {
                setAreaBarcodeNotice({
                    type: 'err',
                    text: toFriendlyErrorMessage(err, 'Barcode tidak dikenali sebagai Location maupun Area Kerja aktif.'),
                });
            } finally {
                areaScanInFlightRef.current = false;
                setAreaBarcodeLoading(false);
            }
        },
        [
            canSwitchPlantManually,
            focusHardwareScannerAfterLocation,
            isCustomerPlacement,
            isStrictOperatorAccount,
            options?.working_areas,
            persistStickyArea,
            persistStickyQgate,
            plantInfo.plant,
            qgateId,
            workingAreaId,
        ]
    );

    const resolveAreaBarcodeRef = useRef(resolveAreaBarcode);
    resolveAreaBarcodeRef.current = resolveAreaBarcode;

    const smartContextRef = useRef({
        qgateId,
        workingAreaId,
        activeFormPlant,
        lines,
        defaultMethodId: options?.methods?.[0]?.id ? String(options.methods[0].id) : '',
        workingAreaName: selectedWorkingArea?.name || '',
    });
    smartContextRef.current = {
        qgateId,
        workingAreaId,
        activeFormPlant,
        lines,
        defaultMethodId: options?.methods?.[0]?.id ? String(options.methods[0].id) : '',
        workingAreaName: selectedWorkingArea?.name || '',
    };

    const applyScannedPartToForm = useCallback((part: PartSearchItem) => {
        const currentLines = smartContextRef.current.lines;
        const emptyIdx = currentLines.findIndex((l) => !l.part_variant_id);
        const buildApplied = (prev: FormLineDraft): FormLineDraft => ({
            ...prev,
            part_variant_id: part.id,
            replacement: undefined,
            part_snapshot: part,
            subpart_id: '',
            defects: prev.defects.map((d) => ({
                ...d,
                subpart_id: part.subparts && part.subparts.length === 1 ? String(part.subparts[0].id) : '',
            })),
        });
        if (emptyIdx !== -1) {
            setLines((prev) => prev.map((l, i) => (i === emptyIdx ? buildApplied(l) : l)));
            setFieldErrors((prev) =>
                prev.filter((err) => !(err.field === 'part_variant_id' && err.lineIndex === emptyIdx))
            );
            return emptyIdx;
        }
        if (currentLines.length < 50) {
            const newIdx = currentLines.length;
            setLines((prev) => [...prev, buildApplied(createBlankLine(smartContextRef.current.defaultMethodId))]);
            return newIdx;
        }
        return -1;
    }, []);

    // Smart auto-route scan: if Location & Area already set, scan Part directly without extra click;
    // falls back to Area/Location resolution so operator can switch station at any time.
    const resolveSmartScan = useCallback(
        async (rawCode: string) => {
            const code = rawCode.trim();
            if (!code || areaScanInFlightRef.current) return;
            if (gpsMismatchLock) {
                hapticTap();
                setAreaBarcodeNotice({
                    type: 'err',
                    text: `Scan diblokir: lokasi perangkat terdeteksi di ${gpsMismatchLock.detectedPlant}, sedangkan akun Operator Anda khusus plant ${gpsMismatchLock.accountPlant}.`,
                });
                return;
            }
            const ctx = smartContextRef.current;

            if (!ctx.qgateId || !ctx.workingAreaId) {
                await resolveAreaBarcodeRef.current(code);
                return;
            }

            areaScanInFlightRef.current = true;
            setAreaBarcodeLoading(true);
            setAreaBarcodeNotice(null);
            try {
                const params = new URLSearchParams({
                    working_area_id: ctx.workingAreaId,
                    qgate_id: ctx.qgateId,
                    barcode: code,
                });
                if (ctx.activeFormPlant) params.set('plant', ctx.activeFormPlant);

                const res = await apiRequest<{
                    match_type: 'none' | 'exact' | 'multiple';
                    items: PartSearchItem[];
                }>(`/irq/parts/resolve-barcode?${params.toString()}`);

                if (res.match_type === 'exact' && res.items[0]) {
                    const matchedPart = res.items[0];
                    const appliedIdx = applyScannedPartToForm(matchedPart);
                    setPendingPartMatches(null);
                    hapticSuccess();
                    setAreaBarcodeNotice({
                        type: 'ok',
                        text:
                            appliedIdx >= 0
                                ? `Part ${matchedPart.part_number} (${matchedPart.material_description || matchedPart.check_area_code}) otomatis terisi ke Baris #${appliedIdx + 1}!`
                                : `Part ${matchedPart.part_number} terdeteksi, tetapi jumlah baris sudah maksimal (50).`,
                    });
                    setCameraScanOpen(false);
                    if (appliedIdx >= 0) {
                        window.setTimeout(() => {
                            partSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                        }, 80);
                    }
                    return;
                }

                if (res.match_type === 'multiple' && res.items.length > 0) {
                    const targetIdx = Math.max(0, ctx.lines.findIndex((l) => !l.part_variant_id));
                    setPendingPartMatches({
                        lineIndex: targetIdx,
                        nonce: Date.now(),
                        code,
                        items: res.items,
                    });
                    hapticTap();
                    setAreaBarcodeNotice({
                        type: 'ok',
                        text: `Ditemukan ${res.items.length} varian part untuk "${code}". Pilih varian pada Baris #${targetIdx + 1}.`,
                    });
                    setCameraScanOpen(false);
                    window.setTimeout(() => {
                        partSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }, 80);
                    return;
                }

                // Not a Part in the current plant/area: try resolving as a Location / Area switch!
                areaScanInFlightRef.current = false;
                await resolveAreaBarcodeRef.current(code);
            } catch (err) {
                setAreaBarcodeNotice({
                    type: 'err',
                    text: toFriendlyErrorMessage(
                        err,
                        `Barcode "${code}" tidak ditemukan sebagai Part di ${ctx.activeFormPlant || 'plant aktif'} maupun sebagai Location.`
                    ),
                });
            } finally {
                areaScanInFlightRef.current = false;
                setAreaBarcodeLoading(false);
            }
        },
        [applyScannedPartToForm, gpsMismatchLock]
    );

    const resolveSmartScanRef = useRef(resolveSmartScan);
    resolveSmartScanRef.current = resolveSmartScan;

    const triggerDedupedAreaScan = useCallback(
        (rawCode: string) => {
            const clean = rawCode.trim();
            if (clean.length < 2) return;
            if (gpsMismatchLock) {
                hapticTap();
                setAreaBarcodeNotice({
                    type: 'err',
                    text: `Scan diblokir: lokasi perangkat terdeteksi di ${gpsMismatchLock.detectedPlant}, sedangkan akun Operator Anda khusus plant ${gpsMismatchLock.accountPlant}.`,
                });
                return;
            }
            const now = Date.now();
            if (
                lastHardwareScanRef.current.code === clean &&
                now - lastHardwareScanRef.current.at < 700
            ) {
                return;
            }
            lastHardwareScanRef.current = { code: clean, at: now };
            void resolveSmartScanRef.current(clean);
        },
        [gpsMismatchLock]
    );

    // Native Android Honeywell EDA52 bridge (Broadcast Intent & KeyEvent.ACTION_MULTIPLE from MainActivity)
    useEffect(() => {
        const onNativeScan = (ev: Event) => {
            if (receiptOpenRef.current) return;
            const code = (ev as CustomEvent<{ code?: string }>).detail?.code?.trim() || '';
            if (!code) return;
            // If user explicitly focused another text/number input (e.g. Part search or Qty), let MainActivity/input handle it
            const activeEl = document.activeElement;
            if (
                activeEl instanceof HTMLElement &&
                activeEl !== honeywellInputRef.current &&
                (activeEl.tagName === 'TEXTAREA' ||
                    (activeEl.tagName === 'INPUT' &&
                        !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(
                            ((activeEl as HTMLInputElement).type || 'text').toLowerCase()
                        )))
            ) {
                return;
            }
            ev.preventDefault();
            triggerDedupedAreaScan(code);
        };
        window.addEventListener('qgate:hardware-scan', onNativeScan);
        return () => window.removeEventListener('qgate:hardware-scan', onNativeScan);
    }, [triggerDedupedAreaScan]);

    // Auto-arm Honeywell inputMode="none" receiver when form loads or Location+Area completes (never pops soft keyboard)
    useEffect(() => {
        if (loadingOptions || receipt || cameraScanOpen) return;
        const hasBlankPartLine = lines.some((l) => !l.part_variant_id);
        if (!qgateId || !workingAreaId || hasBlankPartLine) {
            const t = window.setTimeout(() => {
                if (document.activeElement === document.body || !document.activeElement) {
                    honeywellInputRef.current?.focus({ preventScroll: true });
                }
            }, 180);
            return () => window.clearTimeout(t);
        }
    }, [loadingOptions, receipt, cameraScanOpen, qgateId, workingAreaId, lines]);

    useEffect(() => {
        return () => {
            if (honeywellDebounceRef.current !== null) {
                window.clearTimeout(honeywellDebounceRef.current);
            }
        };
    }, []);

    const handleHoneywellInputChange = (val: string) => {
        setHoneywellBuffer(val);
        if (honeywellDebounceRef.current !== null) {
            window.clearTimeout(honeywellDebounceRef.current);
        }
        const cleaned = val.replace(/[\r\n\t]+/g, '').trim();
        if (val.includes('\n') || val.includes('\r')) {
            setHoneywellBuffer('');
            if (cleaned.length >= 2) triggerDedupedAreaScan(cleaned);
            return;
        }
        if (cleaned.length >= 2) {
            honeywellDebounceRef.current = window.setTimeout(() => {
                honeywellDebounceRef.current = null;
                setHoneywellBuffer('');
                triggerDedupedAreaScan(cleaned);
            }, 180);
        }
    };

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
                        triggerDedupedAreaScan(scanned);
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

    const handleDefectPhotosSelected = async (
        lineIndex: number,
        defectIndex: number,
        fileList: FileList | null
    ) => {
        if (!fileList || !fileList.length) return;
        setSubmitError(null);
        const currentCount = lines[lineIndex]?.defects[defectIndex]?.photos.length || 0;
        const remaining = MAX_INSPECTION_PHOTOS_PER_LINE - currentCount;
        if (remaining <= 0) {
            setSubmitError(`Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto untuk setiap detail NG.`);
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
                setSubmitError(toFriendlyErrorMessage(err, 'Gagal memproses foto. Pastikan format gambar JPG/PNG/WebP.'));
            }
        }
        if (processed.length > 0) {
            hapticTap();
            updateLine(lineIndex, (prev) => ({
                ...prev,
                defects: prev.defects.map((def, idx) =>
                    idx === defectIndex
                        ? {
                              ...def,
                              photos: [...def.photos, ...processed].slice(0, MAX_INSPECTION_PHOTOS_PER_LINE),
                          }
                        : def
                ),
            }));
        }
    };

    const methodMap = new Map((options?.methods || []).map((m) => [String(m.id), m]));
    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting) return;
        if (gpsMismatchLock) {
            setSubmitError(
                `Input inspeksi diblokir: lokasi perangkat Anda terdeteksi di ${gpsMismatchLock.detectedPlant}, sedangkan akun Operator Anda terdaftar khusus plant ${gpsMismatchLock.accountPlant}. Pindah ke area ${gpsMismatchLock.accountPlant} atau gunakan akun Operator ${gpsMismatchLock.detectedPlant} / penempatan Customer.`
            );
            hapticTap();
            scrollToErrorEntry(undefined);
            return;
        }
        setFieldErrors([]);
        setSubmitError(null);
        setUncertainWarning(null);
        setOfflineSavedBanner(null);

        const clientErrors: FieldErrorEntry[] = [];
        if (plantQgates.length > 0 && !qgateId) {
            clientErrors.push({
                field: 'qgate_id',
                message: canSelectLocationManually
                    ? 'Silakan pilih atau scan barcode Location terlebih dahulu (Area Kerja otomatis terisi).'
                    : 'Silakan scan barcode Location terlebih dahulu (Area Kerja akan ikut terisi otomatis).',
            });
        }
        if (!workingAreaId) {
            clientErrors.push({
                field: 'working_area_id',
                message: 'Area Kerja belum terisi. Scan barcode Location yang sudah tercatu ke Area Kerja atau scan barcode Area Kerja.',
            });
        }


        lines.forEach((line, idx) => {
            const method = methodMap.get(line.method_id);
            const isSme = isSmeMethodOption(method);
            if (!line.part_variant_id) {
                clientErrors.push({
                    field: 'part_variant_id',
                    lineIndex: idx,
                    message: 'Pilih atau scan Part Number terlebih dahulu sebelum mengisi jumlah pemeriksaan.',
                });
            }
            if (!line.method_id) {
                clientErrors.push({
                    field: 'method_id',
                    lineIndex: idx,
                    message: 'Cara pemeriksaan wajib dipilih.',
                });
            }
            if (isSme) {
                if (line.photos.length < 1) {
                    clientErrors.push({
                        field: 'photos',
                        lineIndex: idx,
                        message: 'Metode SME Check wajib mengunggah minimal 1 foto (maksimal 3 foto, 1 MB/foto).',
                    });
                }
            } else {
                if (!isStrictIntText(line.total_ok)) {
                    clientErrors.push({
                        field: 'total_ok',
                        lineIndex: idx,
                        message: 'Total OK harus berupa angka bulat (minimal 0).',
                    });
                }
                if (!isStrictIntText(line.total_ng)) {
                    clientErrors.push({
                        field: 'total_ng',
                        lineIndex: idx,
                        message: 'Total NG harus berupa angka bulat (minimal 0).',
                    });
                }
                if (line.total_instant_repair.trim() !== '' && !isStrictIntText(line.total_instant_repair)) {
                    clientErrors.push({
                        field: 'total_instant_repair',
                        lineIndex: idx,
                        message: 'Repair OK harus berupa angka bulat (minimal 0).',
                    });
                }
                line.defects.forEach((def, dIdx) => {
                    if (!def.ng_type_id) {
                        clientErrors.push({
                            field: 'ng_type_id',
                            lineIndex: idx,
                            defectIndex: dIdx,
                            message: `Baris #${idx + 1} Detail NG #${dIdx + 1}: Jenis NG wajib dipilih.`,
                        });
                    }
                    if (!isStrictIntText(def.ng_qty) || Number(def.ng_qty) < 1) {
                        clientErrors.push({
                            field: 'ng_qty',
                            lineIndex: idx,
                            defectIndex: dIdx,
                            message: `Baris #${idx + 1} Detail NG #${dIdx + 1}: Qty NG minimal 1.`,
                        });
                    }
                    if (def.repair_ok_qty.trim() !== '' && !isStrictIntText(def.repair_ok_qty)) {
                        clientErrors.push({
                            field: 'repair_ok_qty',
                            lineIndex: idx,
                            defectIndex: dIdx,
                            message: `Baris #${idx + 1} Detail NG #${dIdx + 1}: Repair OK harus berupa angka bulat.`,
                        });
                    }
                    if (def.photos.length > MAX_INSPECTION_PHOTOS_PER_LINE) {
                        clientErrors.push({
                            field: 'photos',
                            lineIndex: idx,
                            defectIndex: dIdx,
                            message: `Baris #${idx + 1} Detail NG #${dIdx + 1}: Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto.`,
                        });
                    }
                });
                const ngTotalNum = isStrictIntText(line.total_ng) ? Number(line.total_ng) : 0;
                if (ngTotalNum > 0) {
                    if (line.defects.length === 0) {
                        clientErrors.push({
                            field: 'defects',
                            lineIndex: idx,
                            message: `Baris #${idx + 1}: Tambahkan minimal 1 rincian Jenis NG karena Total NG = ${ngTotalNum}.`,
                        });
                    } else {
                        const sumDefNg = line.defects.reduce((s, d) => s + toIntOrZero(d.ng_qty), 0);
                        if (sumDefNg !== ngTotalNum) {
                            clientErrors.push({
                                field: 'defects',
                                lineIndex: idx,
                                message: `Baris #${idx + 1}: Total Qty rincian NG (${sumDefNg}) harus sama dengan Total NG (${ngTotalNum}).`,
                            });
                        }
                    }
                }
            }
        });

        if (clientErrors.length > 0) {
            setFieldErrors(clientErrors);
            setSubmitError(clientErrors[0].message);
            hapticTap();
            scrollToErrorEntry(clientErrors[0]);
            return;
        }

        // Capture exact user submission timestamp for offline-first accuracy
        const submittedAtIso = new Date().toISOString();
        const payload = {
            operation_id: operationId,
            auto_schedule: true,
            client_submitted_at: submittedAtIso,
            plant: plantInfo.plant,
            ...(lastGpsFixRef.current
                ? {
                      gps_detected_plant: lastGpsFixRef.current.plant,
                      ...(typeof lastGpsFixRef.current.accuracyMeters === 'number'
                          ? { gps_accuracy_m: lastGpsFixRef.current.accuracyMeters }
                          : {}),
                  }
                : {}),
            working_area_id: Number(workingAreaId),
            qgate_id: qgateId ? Number(qgateId) : null,
            lines: lines.map((line) => {
                const isSme = isSmeMethodOption(methodMap.get(line.method_id));
                return {
                    method_id: Number(line.method_id),
                    part_variant_id: line.part_variant_id,
                    subpart_id: null,
                    total_ok: isSme ? 0 : Number(line.total_ok),
                    total_ng: isSme ? 0 : Number(line.total_ng),
                    total_instant_repair: isSme
                        ? 0
                        : line.total_instant_repair.trim() === ''
                          ? 0
                          : Number(line.total_instant_repair),
                    replacement:
                        canReplace && !isSme && Number(line.total_ng) > 0
                            ? buildLineReplacementFromDefects(line, options?.ng_types || [], false)
                            : undefined,
                    is_first_pass: line.is_first_pass ?? true,
                    lot_no: (line.lot_no || '').trim(),
                    kanban_id: (line.kanban_id || '').trim(),
                    do_number: (line.do_number || '').trim(),
                    remarks: line.remarks.trim(),
                    defects:
                        !isSme && Number(line.total_ng) > 0
                            ? line.defects.map((d) => ({
                                  ng_type_id: d.ng_type_id ? Number(d.ng_type_id) : 0,
                                  subpart_id: d.subpart_id ? Number(d.subpart_id) : null,
                                  ng_qty: isStrictIntText(d.ng_qty) ? Number(d.ng_qty) : -1,
                                  repair_ok_qty:
                                      d.repair_ok_qty.trim() === ''
                                          ? 0
                                          : isStrictIntText(d.repair_ok_qty)
                                            ? Number(d.repair_ok_qty)
                                            : -1,
                                  specified_ng_part: d.specified_ng_part.trim(),
                                  origin_area_id: d.origin_area_id ? Number(d.origin_area_id) : null,
                                  disposition: d.disposition || 'UNSPECIFIED',
                              }))
                            : [],
                };
            }),
        };

        const enqueueForOfflineSync = async () => {
            if (!user) return;
            const linePhotos: OfflineQueuedPhoto[] = [];
            const defectPhotos: OfflineQueuedPhoto[] = [];
            lines.forEach((line, lIdx) => {
                const isSme = isSmeMethodOption(methodMap.get(line.method_id));
                if (isSme) {
                    line.photos.forEach((p) => {
                        linePhotos.push({
                            lineIndex: lIdx,
                            name: p.file.name,
                            type: p.file.type,
                            blob: p.file,
                        });
                    });
                } else {
                    line.defects.forEach((def, dIdx) => {
                        def.photos.forEach((p) => {
                            defectPhotos.push({
                                lineIndex: lIdx,
                                defectIndex: dIdx,
                                name: p.file.name,
                                type: p.file.type,
                                blob: p.file,
                            });
                        });
                    });
                }
            });

            const shiftName = options?.shifts.find((s) => String(s.id) === shiftId)?.name || 'Auto Shift';
            const partSummary = lines
                .map((l) => l.part_snapshot?.part_number)
                .filter(Boolean)
                .join(', ');

            await enqueueOfflineInspection({
                id: operationId,
                userId: user.id,
                queuedAt: submittedAtIso,
                workingDateLabel: workingDate,
                shiftLabel: shiftName,
                areaLabel: selectedWorkingArea?.name || '-',
                qgateLabel: selectedQgate?.name || '-',
                partSummary: partSummary || `${lines.length} part`,
                totalOk: totalsSummary.totalOk,
                totalNg: totalsSummary.totalNg,
                payload,
                linePhotos,
                defectPhotos,
                status: 'pending',
                attempts: 0,
            });
            await refreshOfflineQueue();
            const wibTime = new Date(submittedAtIso).toLocaleTimeString('id-ID', {
                timeZone: 'Asia/Jakarta',
                hour: '2-digit',
                minute: '2-digit',
            });
            hapticSuccess();
            clearDraft(true);
            setOfflineSavedBanner(
                `Koneksi internet / server sedang terputus. Data Anda SUDAH AMAN tersimpan di perangkat (dicatat pukul ${wibTime} WIB, tanggal ${workingDate}) dan akan otomatis terkirim saat koneksi kembali pulih.`
            );
        };

        // Fast-path when device already knows it is offline
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setSubmitting(true);
            try {
                await enqueueForOfflineSync();
            } finally {
                setSubmitting(false);
            }
            return;
        }

        const hasLinePhotos = lines.some((l) => isSmeMethodOption(methodMap.get(l.method_id)) && l.photos.length > 0);
        const hasDefectPhotos = lines.some((l) => l.defects.some((d) => d.photos.length > 0));
        let requestBody: BodyInit;
        if (hasLinePhotos || hasDefectPhotos) {
            const fd = new FormData();
            fd.append('payload', JSON.stringify(payload));
            lines.forEach((line, idx) => {
                const isSme = isSmeMethodOption(methodMap.get(line.method_id));
                if (isSme) {
                    for (const photo of line.photos) {
                        fd.append(`line_photos_${idx}`, photo.file, photo.file.name);
                    }
                } else {
                    line.defects.forEach((def, dIdx) => {
                        for (const photo of def.photos) {
                            fd.append(`defect_photos_${idx}_${dIdx}`, photo.file, photo.file.name);
                        }
                    });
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

            hapticSuccess();
            triggerNotificationsRefresh();
            // Immediately reset all form inputs & mint fresh operationId while preserving Location & Area Kerja
            clearDraft(true);
            setReceipt(res.batch);
        } catch (err) {
            if (isConnectivityFailure(err)) {
                // Verify quickly if server actually committed it, otherwise save safely to offline outbox!
                try {
                    const check = await apiRequest<{
                        exists: boolean;
                        batch: ReceiptState | null;
                    }>(`/inspections/operations/${operationId}`);
                    if (check.exists && check.batch) {
                        clearDraft(true);
                        setReceipt(check.batch);
                        return;
                    }
                } catch {
                    // Server unreachable -> save into Offline Outbox so user loses NOTHING!
                }
                await enqueueForOfflineSync();
            } else if (err instanceof ApiError) {
                if (err.fieldErrors.length > 0) {
                    setFieldErrors(err.fieldErrors);
                }
                if (err.status === 409 && /operation_id/i.test(err.message)) {
                    setOperationId(generateUuid());
                    setSubmitError(
                        'ID pengiriman sebelumnya sudah tercatat di server. Sistem sudah menyiapkan ID pengiriman baru — silakan klik Kirim Data Inspeksi sekali lagi.'
                    );
                } else {
                    setSubmitError(toFriendlyErrorMessage(err));
                }
                scrollToErrorEntry(err.fieldErrors[0]);
            } else {
                setSubmitError(toFriendlyErrorMessage(err, 'Gagal mengirim data inspeksi. Silakan coba lagi.'));
                scrollToErrorEntry(undefined);
            }
        } finally {
            setSubmitting(false);
        }
    };

    if (loadingOptions) {
        return <FormPageSkeleton label="Memuat Form Input Inspeksi..." />;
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

            {gpsMismatchLock && (
                <div
                    role="alert"
                    className="rounded-2xl border-2 border-rose-500/60 bg-rose-50 dark:bg-rose-950/50 p-4 sm:p-5 space-y-2.5 text-rose-900 dark:text-rose-100 shadow-sm"
                >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                            <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                            <div className="space-y-1">
                                <p className="text-sm font-bold">
                                    Input Inspeksi Diblokir — Lokasi Anda di {gpsMismatchLock.detectedPlant} (Akun Operator {gpsMismatchLock.accountPlant})
                                </p>
                                <p className="text-xs leading-relaxed text-rose-800 dark:text-rose-200">
                                    Akun Operator <strong>{gpsMismatchLock.accountPlant}</strong> hanya dapat menginput inspeksi saat berada di area <strong>{gpsMismatchLock.accountPlant}</strong>.
                                    Untuk bertugas di <strong>{gpsMismatchLock.detectedPlant}</strong> gunakan akun Operator {gpsMismatchLock.detectedPlant}, atau minta Admin mengubah penempatan akun ke <strong>Customer / Supplier</strong> bila bekerja di luar area KIIC &amp; GIIC.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            disabled={detectingPlant}
                            onClick={() => void runPlantDetect()}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 px-3.5 py-2 text-xs font-bold text-white shadow-sm shrink-0"
                        >
                            <MapPin className="w-3.5 h-3.5" />
                            {detectingPlant ? 'Mengecek GPS...' : 'Cek Ulang Lokasi GPS'}
                        </button>
                    </div>
                </div>
            )}

            {options.working_areas.length === 0 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
                    Akun role Anda belum memiliki Area Kerja aktif yang diizinkan. Hubungi Super Admin untuk mengatur scope area di Manajemen Role.
                </div>
            )}

            {submitError && (
                <div
                    id="form-top-error-banner"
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

            {offlineSavedBanner && (
                <div
                    role="status"
                    className="rounded-xl border border-sky-500/40 bg-sky-50 dark:bg-sky-950/35 px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm text-sky-900 dark:text-sky-200"
                >
                    <CloudOff className="w-4 h-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
                    <div className="flex-1">{offlineSavedBanner}</div>
                    <button
                        type="button"
                        onClick={() => setOfflineSavedBanner(null)}
                        className="text-sky-700 dark:text-sky-300 hover:opacity-75"
                        aria-label="Tutup pesan"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}

            {offlineQueue.length > 0 && (
                <div className="rounded-2xl border border-amber-500/40 bg-amber-50/90 dark:bg-amber-950/30 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200">
                            <CloudUpload className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span>Antrean Sinkronisasi Offline ({offlineQueue.length} data menunggu kirim)</span>
                        </div>
                        <button
                            type="button"
                            disabled={syncingOffline}
                            onClick={() => void handleSyncOfflineNow()}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-white transition active:scale-95"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${syncingOffline ? 'animate-spin' : ''}`} />
                            {syncingOffline ? 'Mengirim...' : 'Kirim Sekarang'}
                        </button>
                    </div>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300">
                        Data di bawah akan terkirim otomatis saat koneksi internet/server kembali normal dengan jam &amp; tanggal asli saat Anda klik Simpan.
                    </p>
                    <div className="space-y-1.5">
                        {offlineQueue.map((qItem) => (
                            <div
                                key={qItem.id}
                                className="rounded-xl border border-amber-300/60 dark:border-amber-700/50 bg-white dark:bg-slate-900/90 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                                <div className="min-w-0">
                                    <p className="font-semibold text-slate-900 dark:text-white truncate">
                                        {qItem.partSummary} · OK {qItem.totalOk} / NG {qItem.totalNg}
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                        {qItem.qgateLabel} · {qItem.areaLabel} · Dicatat{' '}
                                        {new Date(qItem.queuedAt).toLocaleString('id-ID', {
                                            timeZone: 'Asia/Jakarta',
                                        })}{' '}
                                        WIB
                                    </p>
                                    {qItem.lastError && (
                                        <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5">
                                            {qItem.lastError}
                                        </p>
                                    )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <span
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                            qItem.status === 'syncing'
                                                ? 'bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300'
                                                : qItem.status === 'failed'
                                                  ? 'bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300'
                                                  : 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300'
                                        }`}
                                    >
                                        {qItem.status === 'syncing'
                                            ? 'Mengirim'
                                            : qItem.status === 'failed'
                                              ? 'Perlu Cek'
                                              : 'Menunggu'}
                                    </span>
                                    {qItem.status === 'failed' && (
                                        <button
                                            type="button"
                                            onClick={() => void removeOfflineInspection(qItem.id)}
                                            className="text-rose-600 dark:text-rose-400 hover:underline text-[11px] font-semibold"
                                        >
                                            Hapus
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {draftMessage && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>{draftMessage}</span>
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

                    {/* Hands-free + Camera Barcode Scan for Location & Area Kerja */}
                    <div
                        aria-live="polite"
                        className="rounded-xl border border-teal-500/30 bg-teal-50/50 dark:bg-teal-950/20 p-3.5 space-y-2.5"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                <span
                                    className={`inline-block w-2 h-2 rounded-full ${
                                        areaBarcodeLoading ? 'bg-amber-500 animate-ping' : 'bg-emerald-500 animate-pulse'
                                    }`}
                                />
                                <Barcode className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                                <span>
                                    {canSelectLocationManually
                                        ? 'Scanner Location & Area Kerja Siap (Scan atau Pilih Manual)'
                                        : 'Scanner Location & Area Kerja Siap (Otomatis via Scan)'}
                                </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                {areaBarcodeLoading ? (
                                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        Memproses scan...
                                    </span>
                                ) : selectedQgate && selectedWorkingArea ? (
                                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                                        ✓ {selectedQgate.name} ({selectedQgate.plant}) · Siap Scan Part
                                    </span>
                                ) : (
                                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                                        {canSelectLocationManually ? 'Belum Memilih Location' : 'Menunggu Scan Barcode Location'}
                                    </span>
                                )}
                                {typeof window !== 'undefined' &&
                                    Boolean((window as unknown as { QGateHoneywell?: { isAvailable?: () => boolean; triggerScan?: () => void } }).QGateHoneywell?.isAvailable?.()) && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                hapticTap();
                                                (window as unknown as { QGateHoneywell?: { triggerScan?: () => void } }).QGateHoneywell?.triggerScan?.();
                                            }}
                                            className="neu-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-white"
                                        >
                                            <Barcode className="w-3.5 h-3.5" />
                                            Tembak Laser Honeywell
                                        </button>
                                    )}
                                <button
                                    type="button"
                                    onClick={() => {
                                        hapticTap();
                                        setCameraScanOpen(true);
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 active:scale-95 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition"
                                >
                                    <QrCode className="w-3.5 h-3.5" />
                                    Scan Kamera Location / Area
                                </button>
                            </div>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                            {canSelectLocationManually ? (
                                <>
                                    Arahkan laser scanner <strong>Honeywell EDA52</strong>, tekan <strong>Scan Kamera Location / Area</strong>, atau pilih <strong>Location</strong> secara manual di kolom bawah agar <strong>Area Kerja</strong> terisi otomatis.
                                </>
                            ) : (
                                <>
                                    Arahkan laser scanner <strong>Honeywell EDA52</strong> (atau tekan <strong>Scan Kamera Location / Area</strong>) ke barcode <strong>Location</strong>. Saat barcode Location dipindai, kolom <strong>Location</strong> dan <strong>Area Kerja</strong> otomatis terisi.
                                </>
                            )}
                        </p>
                        {/* Focusable inputMode="none" receiver for Honeywell EDA52 Android Keyboard Wedge (never pops up soft keyboard) */}
                        <div className="flex items-center gap-2">
                            <input
                                ref={honeywellInputRef}
                                type="text"
                                inputMode="none"
                                autoComplete="off"
                                autoCorrect="off"
                                spellCheck={false}
                                value={honeywellBuffer}
                                onChange={(e) => handleHoneywellInputChange(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === 'Tab') {
                                        e.preventDefault();
                                        if (honeywellDebounceRef.current !== null) {
                                            window.clearTimeout(honeywellDebounceRef.current);
                                            honeywellDebounceRef.current = null;
                                        }
                                        const code = honeywellBuffer.trim();
                                        setHoneywellBuffer('');
                                        if (code.length >= 2) triggerDedupedAreaScan(code);
                                    }
                                }}
                                aria-label="Penerima scan laser Honeywell EDA52 untuk Location, Area Kerja, dan Part"
                                placeholder={
                                    qgateId && workingAreaId
                                        ? 'Siap menerima scan barcode PART langsung (tidak perlu klik lagi)...'
                                        : 'Siap menerima scan Location / Area Kerja (Honeywell EDA52)...'
                                }
                                className="flex-1 rounded-xl border border-teal-500/35 bg-white/90 dark:bg-slate-900/80 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                            />
                        </div>
                        {areaBarcodeNotice && (
                            <p
                                className={`text-xs font-semibold ${
                                    areaBarcodeNotice.type === 'ok'
                                        ? 'text-emerald-700 dark:text-emerald-300'
                                        : 'text-rose-600 dark:text-rose-400'
                                }`}
                            >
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

                        <div
                            data-error-key="qgate_id"
                            className={`space-y-1.5 ${errorHighlightClass('qgate_id')}`}
                        >
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                {canSelectLocationManually
                                    ? 'Location (Scan / Pilih Manual)'
                                    : 'Location (Otomatis Scan Barcode)'}{' '}
                                <span className="text-rose-500">*</span>
                            </label>
                            {canSelectLocationManually ? (
                                <select
                                    value={qgateId}
                                    onChange={(e) => handleManualLocationChange(e.target.value)}
                                    aria-label="Pilih Location Inspeksi"
                                    className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer ${
                                        headerErrors.has('qgate_id')
                                            ? 'border-rose-500'
                                            : selectedQgate
                                              ? 'border-emerald-500/60 font-medium'
                                              : 'border-amber-500/70'
                                    }`}
                                >
                                    <option value="">-- Pilih Location --</option>
                                    {manualLocationOptions.map((qg) => {
                                        const linkedAreaName = qg.working_area_id
                                            ? options.working_areas.find((a) => a.id === qg.working_area_id)?.name
                                            : undefined;
                                        return (
                                            <option key={qg.id} value={qg.id}>
                                                {qg.name} ({qg.code})
                                                {linkedAreaName ? ` - ${linkedAreaName}` : ' · Semua Area'}
                                            </option>
                                        );
                                    })}
                                </select>
                            ) : (
                                <input
                                    type="text"
                                    value={
                                        selectedQgate
                                            ? `${selectedQgate.name} (${selectedQgate.code})`
                                            : ''
                                    }
                                    placeholder="Belum di-scan — scan barcode Location"
                                    disabled
                                    readOnly
                                    tabIndex={-1}
                                    aria-label="Location Otomatis dari Scan Barcode"
                                    className={`w-full rounded-xl border bg-slate-100 dark:bg-slate-800/70 px-3 py-2 text-sm text-slate-700 dark:text-slate-200 cursor-not-allowed select-none pointer-events-none opacity-95 ${
                                        headerErrors.has('qgate_id')
                                            ? 'border-rose-500'
                                            : selectedQgate
                                              ? 'border-emerald-500/60 font-medium'
                                              : 'border-amber-500/70'
                                    }`}
                                />
                            )}
                            <p
                                className={`text-[11px] ${
                                    selectedQgate
                                        ? selectedQgate.working_area_id
                                            ? 'text-emerald-700 dark:text-emerald-400'
                                            : 'text-sky-700 dark:text-sky-300'
                                        : 'text-amber-700 dark:text-amber-300 font-medium'
                                }`}
                            >
                                {selectedQgate
                                    ? selectedQgate.working_area_id
                                        ? 'Location terhubung ke 1 Area Kerja khusus, sehingga Area Kerja otomatis terisi.'
                                        : 'Location diset "Semua Area" di Data Master. Silakan pilih atau scan Area Kerja.'
                                    : canSelectLocationManually
                                      ? 'Pilih Location di dropdown atau scan barcode (jika tercatu ke 1 area, Area Kerja otomatis terisi).'
                                      : 'Terkunci dari pilih manual: scan barcode Location (Area Kerja otomatis terisi).'}
                            </p>
                            {headerErrors.has('qgate_id') && (
                                <p className="text-xs text-rose-500">{headerErrors.get('qgate_id')}</p>
                            )}
                        </div>

                        <div
                            data-error-key="working_area_id"
                            className={`space-y-1.5 ${errorHighlightClass('working_area_id')}`}
                        >
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Area Kerja {selectedQgate?.working_area_id ? '(Otomatis dari Location)' : canSelectLocationManually ? '(Pilih / Scan)' : '(Otomatis dari Location / Scan)'}{' '}
                                <span className="text-rose-500">*</span>
                            </label>
                            {canSelectLocationManually && !selectedQgate?.working_area_id && !isCustomerPlacement ? (
                                <select
                                    value={workingAreaId}
                                    onChange={(e) => {
                                        const nextArea = e.target.value;
                                        if (nextArea !== workingAreaId) {
                                            setPendingPartMatches(null);
                                            setLines((prev) =>
                                                prev.map((line) => ({
                                                    ...line,
                                                    part_variant_id: null,
                                                    replacement: undefined,
                                                    part_snapshot: null,
                                                    subpart_id: '',
                                                }))
                                            );
                                        }
                                        setWorkingAreaId(nextArea);
                                        persistStickyArea(nextArea);
                                        setFieldErrors((prev) => prev.filter((err) => err.field !== 'working_area_id'));
                                    }}
                                    aria-label="Pilih Area Kerja Inspeksi"
                                    className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer ${
                                        headerErrors.has('working_area_id')
                                            ? 'border-rose-500'
                                            : selectedWorkingArea
                                              ? 'border-emerald-500/60 font-medium'
                                              : 'border-amber-500/70'
                                    }`}
                                >
                                    <option value="">-- Pilih Area Kerja --</option>
                                    {options.working_areas
                                        .filter((a) => !a.site_plant || a.site_plant === (activeFormPlant || plantInfo.plant))
                                        .map((a) => (
                                            <option key={a.id} value={a.id}>
                                                {a.name} ({a.code})
                                            </option>
                                        ))}
                                </select>
                            ) : (
                                <input
                                    type="text"
                                    value={
                                        selectedWorkingArea
                                            ? `${selectedWorkingArea.name} (${selectedWorkingArea.code})`
                                            : ''
                                    }
                                    placeholder="Otomatis terisi dari Location / Scan Area Kerja"
                                    disabled
                                    readOnly
                                    tabIndex={-1}
                                    aria-label="Area Kerja Otomatis dari Location atau Scan Barcode"
                                    className={`w-full rounded-xl border bg-slate-100 dark:bg-slate-800/70 px-3 py-2 text-sm text-slate-700 dark:text-slate-200 cursor-not-allowed select-none pointer-events-none opacity-95 ${
                                        headerErrors.has('working_area_id')
                                            ? 'border-rose-500'
                                            : selectedWorkingArea
                                              ? 'border-emerald-500/50 font-medium'
                                              : 'border-slate-300 dark:border-slate-700'
                                    }`}
                                />
                            )}
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {selectedQgate?.working_area_id
                                    ? 'Terisi otomatis & dikunci sesuai relasi Location di Data Master.'
                                    : canSelectLocationManually && !isCustomerPlacement
                                      ? 'Karena Location diset Semua Area, Anda bisa memilih Area Kerja manual atau scan barcode Area.'
                                      : 'Terisi otomatis dari Location terpilih atau hasil scan barcode Area Kerja.'}
                            </p>
                            {headerErrors.has('working_area_id') && (
                                <p className="text-xs text-rose-500">
                                    {headerErrors.get('working_area_id')}
                                </p>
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
                <section ref={partSectionRef} className="space-y-4">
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

                    {((plantQgates.length > 0 && !qgateId) || !workingAreaId) && (
                        <div
                            role="alert"
                            className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200"
                        >
                            <div className="flex items-center gap-2">
                                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                                <span>
                                    <strong>Location &amp; Area Kerja belum terisi.</strong>{' '}
                                    {canSelectLocationManually
                                        ? 'Pilih Location pada dropdown atau scan barcode dengan scanner Honeywell EDA52 / kamera agar Area Kerja otomatis terisi.'
                                        : 'Scan barcode Location dengan scanner Honeywell EDA52 atau kamera agar Area Kerja otomatis terisi dan daftar Part terbuka.'}
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    hapticTap();
                                    setCameraScanOpen(true);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold shrink-0"
                            >
                                <QrCode className="w-3.5 h-3.5" />
                                Scan Kamera Location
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
                        const usedDefectKeys = new Set(
                            line.defects
                                .filter((d) => Boolean(d.ng_type_id))
                                .map((d) => `${d.ng_type_id}:${d.subpart_id || '0'}`)
                        );
                        const lineSubparts = line.part_snapshot?.subparts || [];
                        const hasSelectedPart = Boolean(line.part_variant_id);
                        const groupedNgForPart = buildGroupedNgTypesForPart(
                            options.ng_types,
                            line.part_variant_id,
                            activeFormPlant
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
                                            {line.part_snapshot?.part_number || 'Langkah 1: Pilih / Scan Part Number'}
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
                                            for (const d of line.defects) {
                                                for (const dp of d.photos) URL.revokeObjectURL(dp.previewUrl);
                                            }
                                            setLines((prev) => prev.filter((_, i) => i !== lineIndex));
                                        }}
                                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40 transition-colors"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" /> Hapus Baris
                                    </button>
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                                    <div
                                        data-error-key={`line-${lineIndex}-part_variant_id`}
                                        className={`lg:col-span-2 ${errorHighlightClass(`line-${lineIndex}-part_variant_id`)}`}
                                    >
                                        <PartSelectorField
                                            areaId={workingAreaId}
                                            plant={activeFormPlant}
                                            qgateId={qgateId}
                                            selectedPart={line.part_snapshot}
                                            onRequestCameraScan={() => setCameraScanOpen(true)}
                                            externalScanMatch={
                                                pendingPartMatches && pendingPartMatches.lineIndex === lineIndex
                                                    ? pendingPartMatches
                                                    : null
                                            }
                                            errorMessage={getLineError(lineIndex, 'part_variant_id')}
                                            disabledReason={
                                                plantQgates.length > 0 && !qgateId
                                                    ? 'Scan barcode QGate di Bagian A terlebih dahulu'
                                                    : undefined
                                            }
                                            onSelect={(part) =>
                                                updateLine(lineIndex, (prev) => ({
                                                    ...prev,
                                                    part_variant_id: part.id,
                                                    replacement: undefined,
                                                    part_snapshot: part,
                                                    subpart_id: '',
                                                    defects: prev.defects.map((d) => ({
                                                        ...d,
                                                        subpart_id:
                                                            part.subparts && part.subparts.length === 1
                                                                ? String(part.subparts[0].id)
                                                                : '',
                                                    })),
                                                }))
                                            }
                                            onClear={() =>
                                                updateLine(lineIndex, (prev) => {
                                                    for (const d of prev.defects) {
                                                        for (const dp of d.photos) URL.revokeObjectURL(dp.previewUrl);
                                                    }
                                                    return {
                                                        ...prev,
                                                        part_variant_id: null,
                                                        replacement: undefined,
                                                        part_snapshot: null,
                                                        subpart_id: '',
                                                        total_ok: '0',
                                                        total_ng: '0',
                                                        total_instant_repair: '0',
                                                        defects: [],
                                                    };
                                                })
                                            }
                                        />
                                    </div>

                                    <div
                                        data-error-key={`line-${lineIndex}-method_id`}
                                        className={`space-y-1.5 ${errorHighlightClass(`line-${lineIndex}-method_id`)}`}
                                    >
                                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                            Cara Pemeriksaan <span className="text-rose-500">*</span>
                                        </label>
                                        <select
                                            value={line.method_id}
                                            disabled={!hasSelectedPart}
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
                                            className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-55 disabled:cursor-not-allowed ${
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

                                {!hasSelectedPart && (
                                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-3.5 py-2.5 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                                        <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                        <span>
                                            Pilih atau scan <strong>Part Number</strong> di atas terlebih dahulu agar kolom <strong>Total OK, Total NG, dan Detail NG</strong> terbuka.
                                        </span>
                                    </div>
                                )}

                                {isSme ? (
                                    <div className="space-y-3">
                                        <div className="rounded-xl border border-amber-500/30 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                                            <Camera className="w-4 h-4 shrink-0" />
                                            <span>
                                                <strong>Mode SME Check:</strong> Tidak perlu mengisi Qty OK/NG. Cukup unggah <strong>1 hingga 3 foto</strong> hasil pemeriksaan (maks. 1 MB per foto).
                                            </span>
                                        </div>

                                        {/* Upload Foto Khusus SME Check */}
                                        <div
                                            data-error-key={`line-${lineIndex}-photos`}
                                            className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-3 ${errorHighlightClass(`line-${lineIndex}-photos`)}`}
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div>
                                                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                                        <Camera className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                                                        Foto Pemeriksaan SME Check ({line.photos.length}/{MAX_INSPECTION_PHOTOS_PER_LINE}) *Wajib
                                                    </p>
                                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                        Maksimal 3 foto, 1 MB per foto (otomatis dikompres dari kamera Android/EDA52).
                                                    </p>
                                                </div>
                                                {hasSelectedPart && line.photos.length < MAX_INSPECTION_PHOTOS_PER_LINE && (
                                                    <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 px-3 py-1.5 text-xs font-semibold text-white transition">
                                                        <ImagePlus className="w-3.5 h-3.5" />
                                                        <span>Ambil / Pilih Foto</span>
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
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div
                                            data-error-key={`line-${lineIndex}-total_ok`}
                                            className={`space-y-1.5 ${errorHighlightClass(`line-${lineIndex}-total_ok`)}`}
                                        >
                                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                                Total OK <span className="text-rose-500">*</span>
                                            </label>
                                            <input
                                                type="number"
                                                min={0}
                                                step={1}
                                                disabled={!hasSelectedPart}
                                                value={line.total_ok}
                                                onChange={(e) =>
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        total_ok: e.target.value,
                                                    }))
                                                }
                                                className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-55 disabled:cursor-not-allowed ${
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

                                        <div
                                            data-error-key={`line-${lineIndex}-total_ng`}
                                            className={`space-y-1.5 ${errorHighlightClass(`line-${lineIndex}-total_ng`)}`}
                                        >
                                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                                Total NG <span className="text-rose-500">*</span>
                                            </label>
                                            <input
                                                type="number"
                                                min={0}
                                                step={1}
                                                disabled={!hasSelectedPart}
                                                value={line.total_ng}
                                                onChange={(e) => {
                                                    const nextVal = e.target.value;
                                                    updateLine(lineIndex, (prev) =>
                                                        applyLineNgChange(prev, nextVal)
                                                    );
                                                }}
                                                className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-55 disabled:cursor-not-allowed ${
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
                                    </div>
                                )}

                                {/* Traceability Opsional (Lot / Kanban / DO) & Penanda First-Pass / Recheck (Q-Gate Chain) */}
                                {!isSme && hasSelectedPart && (
                                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-3 py-2.5">
                                        <div className="sm:col-span-3">
                                            <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                                                Status Pass (RTY)
                                            </label>
                                            <select
                                                value={line.is_first_pass === false ? 'recheck' : 'first'}
                                                onChange={(e) =>
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        is_first_pass: e.target.value !== 'recheck',
                                                    }))
                                                }
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                                            >
                                                <option value="first">First-Pass (Cek Awal)</option>
                                                <option value="recheck">Re-Check / Rework</option>
                                            </select>
                                        </div>
                                        <div className="sm:col-span-3">
                                            <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                                                No. Lot (Opsional)
                                            </label>
                                            <input
                                                type="text"
                                                maxLength={80}
                                                value={line.lot_no || ''}
                                                onChange={(e) =>
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        lot_no: e.target.value,
                                                    }))
                                                }
                                                placeholder="Scan / ketik Lot..."
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                                            />
                                        </div>
                                        <div className="sm:col-span-3">
                                            <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                                                Kanban ID (Opsional)
                                            </label>
                                            <input
                                                type="text"
                                                maxLength={80}
                                                value={line.kanban_id || ''}
                                                onChange={(e) =>
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        kanban_id: e.target.value,
                                                    }))
                                                }
                                                placeholder="Kanban..."
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                                            />
                                        </div>
                                        <div className="sm:col-span-3">
                                            <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                                                No. DO / SJ (Opsional)
                                            </label>
                                            <input
                                                type="text"
                                                maxLength={80}
                                                value={line.do_number || ''}
                                                onChange={(e) =>
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        do_number: e.target.value,
                                                    }))
                                                }
                                                placeholder="Delivery Order..."
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                                            />
                                        </div>
                                    </div>
                                )}

                                {/* Detail NG Block — setiap Detail NG punya Spesifik Part NG & 3 Foto sendiri */}
                                {!isSme && hasSelectedPart && (ngNum > 0 || (line.total_ng.trim() === '' && line.defects.length > 0)) && (
                                    <div
                                        data-error-key={`line-${lineIndex}-defects`}
                                        className={`rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-900/50 p-4 space-y-3 ${errorHighlightClass(`line-${lineIndex}-defects`)}`}
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                                    Detail Jenis NG, Spesifik Part NG &amp; Foto Bukti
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
                                                        <>Total Repair OK ({sumDefRepair}) belum sinkron dengan {repairNum}</>
                                                    )}
                                                </span>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    hapticTap();
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        defects: [
                                                            ...prev.defects,
                                                            createBlankDefect(
                                                                String(Math.max(1, ngNum - sumDefNg)),
                                                                '0',
                                                                lineSubparts.length === 1 ? String(lineSubparts[0].id) : ''
                                                            ),
                                                        ],
                                                    }));
                                                }}
                                                className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-900/30 transition-colors"
                                            >
                                                <Plus className="w-3.5 h-3.5" /> Tambah Jenis NG
                                            </button>
                                        </div>

                                        {lineNgError && (
                                            <p className="text-xs text-rose-600 dark:text-rose-400">
                                                {lineNgError}
                                            </p>
                                        )}

                                        <div className="space-y-3">
                                            {line.defects.map((def, dIdx) => {
                                                const defPhotoError = getLineError(lineIndex, 'photos', dIdx);
                                                return (
                                                    <div
                                                        key={def.localKey}
                                                        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 space-y-3"
                                                    >
                                                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                                                            <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                                                Detail NG #{dIdx + 1}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                disabled={line.defects.length <= 1}
                                                                onClick={() => {
                                                                    for (const dp of def.photos) URL.revokeObjectURL(dp.previewUrl);
                                                                    updateLine(lineIndex, (prev) => {
                                                                        const remaining = prev.defects.filter((_, j) => j !== dIdx);
                                                                        const sumRepair = remaining.reduce(
                                                                            (s, d) => s + toIntOrZero(d.repair_ok_qty),
                                                                            0
                                                                        );
                                                                        return {
                                                                            ...prev,
                                                                            total_instant_repair: String(sumRepair),
                                                                            defects: remaining,
                                                                        };
                                                                    });
                                                                }}
                                                                title="Hapus detail NG"
                                                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-30 transition-colors"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" /> Hapus
                                                            </button>
                                                        </div>

                                                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start">
                                                            <div
                                                                data-error-key={`line-${lineIndex}-defect-${dIdx}-ng_type_id`}
                                                                className={`md:col-span-4 space-y-1 ${errorHighlightClass(`line-${lineIndex}-defect-${dIdx}-ng_type_id`)}`}
                                                            >
                                                                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                                    Jenis NG <span className="text-rose-500">*</span>
                                                                </label>
                                                                <select
                                                                    value={def.ng_type_id}
                                                                    onChange={(e) => {
                                                                        const nextNgId = e.target.value;
                                                                        const defaultOrigin =
                                                                            nextNgId && options?.ng_origin_defaults?.[nextNgId]
                                                                                ? String(options.ng_origin_defaults[nextNgId])
                                                                                : '';
                                                                        updateLine(lineIndex, (prev) => ({
                                                                            ...prev,
                                                                            defects: prev.defects.map((item, j) =>
                                                                                j === dIdx
                                                                                    ? {
                                                                                          ...item,
                                                                                          ng_type_id: nextNgId,
                                                                                          origin_area_id:
                                                                                              defaultOrigin || item.origin_area_id || '',
                                                                                      }
                                                                                    : item
                                                                            ),
                                                                        }));
                                                                    }}
                                                                    className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                                                        getLineError(lineIndex, 'ng_type_id', dIdx)
                                                                            ? 'border-rose-500'
                                                                            : 'border-slate-300 dark:border-slate-700'
                                                                    }`}
                                                                >
                                                                    <option value="">-- Pilih Jenis NG --</option>
                                                                    {groupedNgForPart.map(([group, ngList]) => (
                                                                        <optgroup key={group} label={group}>
                                                                            {ngList.map((ng) => {
                                                                                const key = `${ng.id}:${def.subpart_id || '0'}`;
                                                                                const isSameCurrent = def.ng_type_id === String(ng.id);
                                                                                return (
                                                                                    <option
                                                                                        key={ng.id}
                                                                                        value={ng.id}
                                                                                        disabled={usedDefectKeys.has(key) && !isSameCurrent}
                                                                                    >
                                                                                        {ng.name}
                                                                                    </option>
                                                                                );
                                                                            })}
                                                                        </optgroup>
                                                                    ))}
                                                                </select>
                                                                {getLineError(lineIndex, 'ng_type_id', dIdx) && (
                                                                    <p className="text-[11px] text-rose-500">
                                                                        {getLineError(lineIndex, 'ng_type_id', dIdx)}
                                                                    </p>
                                                                )}
                                                            </div>

                                                            <div className="md:col-span-3 space-y-1">
                                                                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                                    Spesifik Part NG {lineSubparts.length > 0 ? `(${lineSubparts.length})` : ''}
                                                                </label>
                                                                <select
                                                                    disabled={lineSubparts.length === 0}
                                                                    value={def.subpart_id}
                                                                    onChange={(e) => {
                                                                        const nextSubpartId = e.target.value;
                                                                        updateLine(lineIndex, (prev) => ({
                                                                            ...prev,
                                                                            defects: prev.defects.map((item, j) =>
                                                                                j === dIdx
                                                                                    ? {
                                                                                          ...item,
                                                                                          subpart_id: nextSubpartId,
                                                                                          ...(item.replacement_needed &&
                                                                                          item.replacement_target === 'subpart' &&
                                                                                          !nextSubpartId &&
                                                                                          !item.specified_ng_part.trim()
                                                                                              ? { replacement_target: 'part' as const }
                                                                                              : {}),
                                                                                      }
                                                                                    : item
                                                                            ),
                                                                        }));
                                                                    }}
                                                                    className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-60 disabled:cursor-not-allowed ${
                                                                        getLineError(lineIndex, 'subpart_id', dIdx)
                                                                            ? 'border-rose-500'
                                                                            : 'border-slate-300 dark:border-slate-700'
                                                                    }`}
                                                                >
                                                                    <option value="">
                                                                        {lineSubparts.length > 0
                                                                            ? '-- Pilih Spesifik Part NG --'
                                                                            : 'Tidak ada master spesifik'}
                                                                    </option>
                                                                    {lineSubparts.map((sp) => (
                                                                        <option key={sp.id} value={sp.id}>
                                                                            {sp.name}
                                                                        </option>
                                                                    ))}
                                                                </select>
                                                            </div>

                                                            <div
                                                                data-error-key={`line-${lineIndex}-defect-${dIdx}-ng_qty`}
                                                                className={`md:col-span-1 space-y-1 ${errorHighlightClass(`line-${lineIndex}-defect-${dIdx}-ng_qty`)}`}
                                                            >
                                                                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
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
                                                                                j === dIdx ? { ...item, ng_qty: e.target.value } : item
                                                                            ),
                                                                        }))
                                                                    }
                                                                    className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                                                        getLineError(lineIndex, 'ng_qty', dIdx)
                                                                            ? 'border-rose-500'
                                                                            : 'border-slate-300 dark:border-slate-700'
                                                                    }`}
                                                                />
                                                            </div>

                                                            <div
                                                                data-error-key={`line-${lineIndex}-defect-${dIdx}-repair_ok_qty`}
                                                                className={`md:col-span-2 space-y-1 ${errorHighlightClass(`line-${lineIndex}-defect-${dIdx}-repair_ok_qty`)}`}
                                                            >
                                                                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                                    Repair OK
                                                                </label>
                                                                <input
                                                                    type="number"
                                                                    min={0}
                                                                    step={1}
                                                                    value={def.repair_ok_qty}
                                                                    onChange={(e) =>
                                                                        updateLine(lineIndex, (prev) =>
                                                                            applyDefectRepairChange(prev, dIdx, e.target.value)
                                                                        )
                                                                    }
                                                                    className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                                                        getLineError(lineIndex, 'repair_ok_qty', dIdx)
                                                                            ? 'border-rose-500'
                                                                            : 'border-slate-300 dark:border-slate-700'
                                                                    }`}
                                                                />
                                                            </div>

                                                            <div className="md:col-span-2 space-y-1">
                                                                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                                    Remark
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
                                                                                    ? { ...item, specified_ng_part: e.target.value }
                                                                                    : item
                                                                            ),
                                                                        }))
                                                                    }
                                                                    placeholder="Contoh: sudut kanan"
                                                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                                                                />
                                                            </div>
                                                        </div>

                                                        {/* Q-Gate Chain Dual Dimension: Area Asal NG (Auto-suggest) & Disposisi */}
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-3 py-2">
                                                            <div className="space-y-1">
                                                                <label className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                                    <span>Area Asal NG (Origin Area)</span>
                                                                    {def.ng_type_id && options?.ng_origin_defaults?.[def.ng_type_id] && (
                                                                        <span className="text-[10px] font-normal text-teal-600 dark:text-teal-400">
                                                                            Auto-suggest aktif
                                                                        </span>
                                                                    )}
                                                                </label>
                                                                <select
                                                                    value={def.origin_area_id || ''}
                                                                    onChange={(e) =>
                                                                        updateLine(lineIndex, (prev) => ({
                                                                            ...prev,
                                                                            defects: prev.defects.map((item, j) =>
                                                                                j === dIdx
                                                                                    ? { ...item, origin_area_id: e.target.value }
                                                                                    : item
                                                                            ),
                                                                        }))
                                                                    }
                                                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                                                                >
                                                                    <option value="">-- Otomatis / Area Temuan --</option>
                                                                    {(options?.origin_areas || options?.working_areas || []).map((oa) => (
                                                                        <option key={oa.id} value={String(oa.id)}>
                                                                            {oa.name}
                                                                        </option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                            <div className="space-y-1">
                                                                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                                    Disposisi NG (Rework / Scrap)
                                                                </label>
                                                                <select
                                                                    value={def.disposition || 'UNSPECIFIED'}
                                                                    onChange={(e) =>
                                                                        updateLine(lineIndex, (prev) => ({
                                                                            ...prev,
                                                                            defects: prev.defects.map((item, j) =>
                                                                                j === dIdx
                                                                                    ? {
                                                                                          ...item,
                                                                                          disposition: e.target.value as NonNullable<FormDefectDraft['disposition']>,
                                                                                      }
                                                                                    : item
                                                                            ),
                                                                        }))
                                                                    }
                                                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                                                                >
                                                                    <option value="UNSPECIFIED">-- Otomatis --</option>
                                                                    <option value="REWORK">Rework / Repair OK</option>
                                                                    <option value="SCRAP">Scrap (Buang)</option>
                                                                    <option value="SORTING">Sorting / Karantina</option>
                                                                    <option value="CONCESSION">Concession / Special Accept</option>
                                                                </select>
                                                            </div>
                                                        </div>

                                                        {/* Checklist Permintaan Part Pengganti langsung di Detail NG (Part Utama vs Spesifik Part NG) */}
                                                        {canReplace && (() => {
                                                            const selectedSpObj = def.subpart_id
                                                                ? lineSubparts.find((sp) => String(sp.id) === def.subpart_id)
                                                                : undefined;
                                                            const selectedSpLabel =
                                                                selectedSpObj?.name || def.specified_ng_part.trim();
                                                            const isPartChecked =
                                                                Boolean(def.replacement_needed) &&
                                                                (def.replacement_target || 'part') === 'part';
                                                            const isSubpartChecked =
                                                                Boolean(def.replacement_needed) &&
                                                                def.replacement_target === 'subpart';
                                                            const toggleTarget = (target: 'part' | 'subpart') => {
                                                                updateLine(lineIndex, (prev) => ({
                                                                    ...prev,
                                                                    defects: prev.defects.map((item, j) => {
                                                                        if (j !== dIdx) return item;
                                                                        const alreadySame =
                                                                            Boolean(item.replacement_needed) &&
                                                                            (item.replacement_target || 'part') === target;
                                                                        if (alreadySame) {
                                                                            return {
                                                                                ...item,
                                                                                replacement_needed: false,
                                                                                replacement_target: undefined,
                                                                                replacement_qty: '',
                                                                            };
                                                                        }
                                                                        return {
                                                                            ...item,
                                                                            replacement_needed: true,
                                                                            replacement_target: target,
                                                                            replacement_qty:
                                                                                item.replacement_qty &&
                                                                                /^\d+$/.test(item.replacement_qty) &&
                                                                                Number(item.replacement_qty) > 0
                                                                                    ? item.replacement_qty
                                                                                    : item.ng_qty || '1',
                                                                        };
                                                                    }),
                                                                }));
                                                            };
                                                            return (
                                                                <div
                                                                    className={`rounded-xl border px-3 py-2.5 space-y-2 transition ${
                                                                        def.replacement_needed
                                                                            ? 'border-amber-400/80 dark:border-amber-500/50 bg-amber-50/75 dark:bg-amber-950/25'
                                                                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40'
                                                                    }`}
                                                                >
                                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                                                            Permintaan Part Pengganti (Opsional)
                                                                        </span>
                                                                        {def.replacement_needed && (
                                                                            <span className="text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                                                                Notif otomatis ke SPV, Admin QC &amp; Super Admin
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="flex flex-wrap items-center gap-2.5">
                                                                        <label
                                                                            className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer select-none transition ${
                                                                                isPartChecked
                                                                                    ? 'border-amber-500 bg-amber-100/90 dark:bg-amber-900/50 text-amber-950 dark:text-amber-100'
                                                                                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-400'
                                                                            }`}
                                                                        >
                                                                            <input
                                                                                type="checkbox"
                                                                                checked={isPartChecked}
                                                                                onChange={() => toggleTarget('part')}
                                                                                className="rounded border-slate-400 text-amber-600 focus:ring-amber-500"
                                                                            />
                                                                            <span>Ganti Part Utama</span>
                                                                        </label>

                                                                        <label
                                                                            className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold select-none transition ${
                                                                                !selectedSpLabel
                                                                                    ? 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/50 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                                                                                    : isSubpartChecked
                                                                                      ? 'border-teal-500 bg-teal-100/90 dark:bg-teal-900/50 text-teal-950 dark:text-teal-100 cursor-pointer'
                                                                                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-teal-400 cursor-pointer'
                                                                            }`}
                                                                            title={
                                                                                selectedSpLabel
                                                                                    ? `Minta pengganti khusus Spesifik Part NG: ${selectedSpLabel}`
                                                                                    : 'Pilih Spesifik Part NG terlebih dahulu di kolom atas'
                                                                            }
                                                                        >
                                                                            <input
                                                                                type="checkbox"
                                                                                disabled={!selectedSpLabel}
                                                                                checked={isSubpartChecked}
                                                                                onChange={() => toggleTarget('subpart')}
                                                                                className="rounded border-slate-400 text-teal-600 focus:ring-teal-500 disabled:opacity-40"
                                                                            />
                                                                            <span>
                                                                                Ganti Spesifik Part NG
                                                                                {selectedSpLabel ? ` (${selectedSpLabel})` : ''}
                                                                            </span>
                                                                        </label>

                                                                        <div className="inline-flex items-center gap-1.5 sm:ml-auto">
                                                                            <label
                                                                                htmlFor={`def-rep-qty-${lineIndex}-${dIdx}`}
                                                                                className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                                                                            >
                                                                                Qty Pengganti:
                                                                            </label>
                                                                            <input
                                                                                id={`def-rep-qty-${lineIndex}-${dIdx}`}
                                                                                type="number"
                                                                                min={1}
                                                                                step={1}
                                                                                placeholder={def.ng_qty || '1'}
                                                                                value={def.replacement_needed ? def.replacement_qty || '' : ''}
                                                                                onChange={(e) => {
                                                                                    const val = e.target.value;
                                                                                    const positive = /^\d+$/.test(val.trim()) && Number(val.trim()) > 0;
                                                                                    updateLine(lineIndex, (prev) => ({
                                                                                        ...prev,
                                                                                        defects: prev.defects.map((item, j) => {
                                                                                            if (j !== dIdx) return item;
                                                                                            if (positive && !item.replacement_needed) {
                                                                                                return {
                                                                                                    ...item,
                                                                                                    replacement_needed: true,
                                                                                                    replacement_target: selectedSpLabel ? 'subpart' : 'part',
                                                                                                    replacement_qty: val,
                                                                                                };
                                                                                            }
                                                                                            return { ...item, replacement_qty: val };
                                                                                        }),
                                                                                    }));
                                                                                }}
                                                                                className={`w-20 rounded-lg border px-2 py-1 text-xs font-mono font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                                                                                    def.replacement_needed
                                                                                        ? 'border-amber-400 dark:border-amber-500/60 bg-white dark:bg-slate-900'
                                                                                        : 'border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 opacity-75'
                                                                                }`}
                                                                            />
                                                                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                                                                pcs
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                    {!selectedSpLabel && lineSubparts.length > 0 && (
                                                                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                                                            Pilih kolom Spesifik Part NG di atas untuk mengaktifkan centang <strong>Ganti Spesifik Part NG</strong>.
                                                                        </p>
                                                                    )}
                                                                </div>
                                                            );
                                                        })()}

                                                        {/* Foto Bukti Khusus Detail NG Ini (maks 3 foto, 1 MB/foto) */}
                                                        <div
                                                            data-error-key={`line-${lineIndex}-defect-${dIdx}-photos`}
                                                            className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 space-y-2.5 ${errorHighlightClass(`line-${lineIndex}-defect-${dIdx}-photos`)}`}
                                                        >
                                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                                                    <Camera className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                                                                    Foto Detail NG #{dIdx + 1} ({def.photos.length}/{MAX_INSPECTION_PHOTOS_PER_LINE} foto · maks. 1 MB/foto)
                                                                </p>
                                                                {def.photos.length < MAX_INSPECTION_PHOTOS_PER_LINE && (
                                                                    <div className="flex items-center gap-1.5">
                                                                        <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 px-2.5 py-1 text-[11px] font-semibold text-white transition">
                                                                            <Camera className="w-3 h-3" />
                                                                            <span>Kamera</span>
                                                                            <input
                                                                                type="file"
                                                                                accept="image/*"
                                                                                capture="environment"
                                                                                multiple
                                                                                className="sr-only"
                                                                                onChange={(e) => {
                                                                                    void handleDefectPhotosSelected(lineIndex, dIdx, e.target.files);
                                                                                    e.target.value = '';
                                                                                }}
                                                                            />
                                                                        </label>
                                                                        <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition">
                                                                            <ImagePlus className="w-3 h-3" />
                                                                            <span>Galeri</span>
                                                                            <input
                                                                                type="file"
                                                                                accept="image/*"
                                                                                multiple
                                                                                className="sr-only"
                                                                                onChange={(e) => {
                                                                                    void handleDefectPhotosSelected(lineIndex, dIdx, e.target.files);
                                                                                    e.target.value = '';
                                                                                }}
                                                                            />
                                                                        </label>
                                                                    </div>
                                                                )}
                                                            </div>
                                                            {defPhotoError && (
                                                                <p className="text-[11px] text-rose-500">{defPhotoError}</p>
                                                            )}
                                                            {def.photos.length > 0 && (
                                                                <div className="grid grid-cols-3 gap-2">
                                                                    {def.photos.map((photo) => (
                                                                        <div
                                                                            key={photo.localKey}
                                                                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden"
                                                                        >
                                                                            <img
                                                                                src={photo.previewUrl}
                                                                                alt={photo.file.name}
                                                                                className="w-full h-20 object-cover"
                                                                            />
                                                                            <div className="px-2 py-1 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                                                                                <span className="truncate font-mono">{formatPhotoSizeKb(photo.sizeBytes)}</span>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => {
                                                                                        URL.revokeObjectURL(photo.previewUrl);
                                                                                        updateLine(lineIndex, (prev) => ({
                                                                                            ...prev,
                                                                                            defects: prev.defects.map((item, j) =>
                                                                                                j === dIdx
                                                                                                    ? {
                                                                                                          ...item,
                                                                                                          photos: item.photos.filter(
                                                                                                              (p) => p.localKey !== photo.localKey
                                                                                                          ),
                                                                                                      }
                                                                                                    : item
                                                                                            ),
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
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </section>

                {(submitError || fieldErrors.length > 0) && (
                    <div
                        id="bottom-error-summary"
                        role="alert"
                        className="rounded-2xl border-2 border-rose-500/60 bg-rose-50 dark:bg-rose-950/45 p-4 space-y-2 text-xs sm:text-sm text-rose-900 dark:text-rose-100 shadow-sm"
                    >
                        <div className="flex items-start gap-2 font-bold text-rose-700 dark:text-rose-300">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>
                                {fieldErrors.length > 1
                                    ? `Ada ${fieldErrors.length} bagian yang perlu dilengkapi sebelum mengirim:`
                                    : submitError || fieldErrors[0]?.message}
                            </span>
                        </div>
                        {fieldErrors.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                                {fieldErrors.map((fe, idx) => (
                                    <button
                                        key={`${getFieldErrorDomKey(fe)}-${idx}`}
                                        type="button"
                                        onClick={() => scrollToErrorEntry(fe)}
                                        className="text-left rounded-lg border border-rose-300 dark:border-rose-700 bg-white/90 dark:bg-slate-900/80 hover:bg-rose-100 dark:hover:bg-rose-900/60 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-200 transition"
                                    >
                                        Lihat: {fe.message}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* Action Bar: inline card on mobile/APK (zero overlap with Bottom Dock!), sticky glass bar on desktop */}
                <div className="md:sticky md:bottom-3 z-20 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0f172a]/95 backdrop-blur-md shadow-lg px-4 sm:px-5 py-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
                                className="neu-btn flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 sm:py-2 text-xs font-bold text-slate-800 dark:text-slate-100"
                            >
                                <Save className="w-3.5 h-3.5" />
                                Draft
                            </button>
                            <button
                                type="submit"
                                disabled={submitting || options.working_areas.length === 0 || Boolean(gpsMismatchLock)}
                                className="neu-btn-primary flex-[2] sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl disabled:opacity-60 px-5 py-2.5 sm:py-2 text-xs sm:text-sm font-bold text-white"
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

            {/* Camera QR / Barcode Modal for Location -> Part Seamless Flow */}
            <QrBarcodeScannerModal
                isOpen={cameraScanOpen}
                title={
                    !qgateId || !workingAreaId
                        ? 'Langkah 1: Scan Location / Area Kerja'
                        : 'Langkah 2: Langsung Scan Barcode Part'
                }
                subtitle={
                    !qgateId || !workingAreaId
                        ? 'Scan Location dahulu; setelah terisi, kamera tetap siap agar langsung scan barcode Part tanpa klik ulang.'
                        : 'Arahkan kamera ke barcode Part (otomatis mengisi Part dan menutup setelah berhasil).'
                }
                continuous={true}
                statusMessage={areaBarcodeNotice}
                onScan={(code) => void resolveSmartScan(code)}
                onClose={() => setCameraScanOpen(false)}
            />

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
                                <span className="text-slate-500 dark:text-slate-400">Location</span>
                                <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {receipt.qgate_name || receipt.inspection_type_name || '—'}
                                </p>
                            </div>
                            <div>
                                <span className="text-slate-500 dark:text-slate-400">Area Kerja</span>
                                <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {receipt.working_area_name} {receipt.plant ? `(${receipt.plant})` : ''}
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
                                    focusHardwareScannerAfterLocation();
                                }}
                                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors"
                            >
                                <Copy className="w-4 h-4" />
                                Input Batch Baru (Location Tetap)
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
