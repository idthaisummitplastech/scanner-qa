import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertCircle,
    ArrowLeft,
    ArrowRight,
    CheckCircle2,
    GitBranch,
    GripVertical,
    Layers,
    Link2,
    Loader2,
    Plus,
    RefreshCw,
    Save,
    Search,
    Sparkles,
    Trash2,
    X,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { toFriendlyErrorMessage } from '../utils/friendlyError';
import { hapticSuccess, hapticTap } from '../utils/haptics';

type PlantCode = 'KIIC' | 'GIIC';

interface FlowStageQGate {
    id: number;
    code: string;
    name: string;
}

interface FlowStageItem {
    id?: number;
    stage_order: number;
    stage_label: string;
    working_area_id: number;
    working_area_code: string;
    working_area_name: string;
    area_type: 'internal' | 'external';
    qgates?: FlowStageQGate[];
}

interface FlowTemplateItem {
    id: number;
    plant: PlantCode;
    code: string;
    name: string;
    description: string;
    is_default: boolean;
    is_active: boolean;
    linked_parts_count: number;
    stages: FlowStageItem[];
    linked_parts?: Array<{
        id: number;
        part_number: string;
        material_description: string;
        model: string;
        customer: string;
    }>;
}

interface WorkingAreaLite {
    id: number;
    code: string;
    name: string;
    area_type: 'internal' | 'external';
    site_plant?: string;
}

interface NgOriginMappingRow {
    ng_type_id: number;
    ng_type_code: string;
    ng_type_name: string;
    ng_group: string;
    origin_area_id: number | null;
    origin_area_name: string | null;
}

interface PartOptionLite {
    id: number;
    part_number: string;
    material_description: string;
    model: string;
    customer: string;
    flow_template_id?: number | null;
}

interface StageBucket {
    stage_order: number;
    stage_label: string;
    areas: WorkingAreaLite[];
}

function groupStagesIntoBuckets(stages: FlowStageItem[]): StageBucket[] {
    const map = new Map<number, StageBucket>();
    for (const s of [...stages].sort((a, b) => a.stage_order - b.stage_order)) {
        const cur = map.get(s.stage_order) || {
            stage_order: s.stage_order,
            stage_label: s.stage_label || s.working_area_name,
            areas: [],
        };
        if (!cur.areas.some((a) => a.id === s.working_area_id)) {
            cur.areas.push({
                id: s.working_area_id,
                code: s.working_area_code,
                name: s.working_area_name,
                area_type: s.area_type,
            });
        }
        map.set(s.stage_order, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.stage_order - b.stage_order);
}

function normalizeBuckets(buckets: StageBucket[]): StageBucket[] {
    return buckets
        .filter((b) => b.areas.length > 0)
        .map((b, idx) => ({
            ...b,
            stage_order: idx + 1,
        }));
}

export const ProcessFlowBuilder: React.FC<{ plant: PlantCode }> = ({ plant }) => {
    const [subTab, setSubTab] = useState<'flows' | 'ng_defaults'>('flows');
    const [templates, setTemplates] = useState<FlowTemplateItem[]>([]);
    const [areas, setAreas] = useState<WorkingAreaLite[]>([]);
    const [capabilities, setCapabilities] = useState({
        can_create: true,
        can_edit: true,
        can_delete: true,
    });
    const [selectedId, setSelectedId] = useState<number | 'new' | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    // Form state for active template
    const [tplName, setTplName] = useState('');
    const [tplCode, setTplCode] = useState('');
    const [tplDesc, setTplDesc] = useState('');
    const [tplDefault, setTplDefault] = useState(false);
    const [buckets, setBuckets] = useState<StageBucket[]>([]);
    const [dragAreaId, setDragAreaId] = useState<number | null>(null);
    const [dragOverStage, setDragOverStage] = useState<number | 'new' | null>(null);

    // Bulk assign parts modal state
    const [assignOpen, setAssignOpen] = useState(false);
    const [partSearch, setPartSearch] = useState('');
    const [partModelFilter, setPartModelFilter] = useState('');
    const [partModels, setPartModels] = useState<string[]>([]);
    const [partList, setPartList] = useState<PartOptionLite[]>([]);
    const [selectedPartIds, setSelectedPartIds] = useState<number[]>([]);
    const [loadingParts, setLoadingParts] = useState(false);
    const [assigning, setAssigning] = useState(false);

    // NG Default Origin Area mapping state
    const [ngMappings, setNgMappings] = useState<NgOriginMappingRow[]>([]);
    const [ngDraft, setNgDraft] = useState<Record<number, number | null>>({});
    const [ngSearch, setNgSearch] = useState('');
    const [savingNg, setSavingNg] = useState(false);

    const hydrateEditor = useCallback((tpl: FlowTemplateItem | null) => {
        if (!tpl) {
            setTplName('');
            setTplCode('');
            setTplDesc('');
            setTplDefault(false);
            setBuckets([]);
            return;
        }
        setTplName(tpl.name);
        setTplCode(tpl.code);
        setTplDesc(tpl.description || '');
        setTplDefault(Boolean(tpl.is_default));
        setBuckets(groupStagesIntoBuckets(tpl.stages || []));
    }, []);

    const loadSeqRef = useRef(0);

    const loadAll = useCallback(
        async (preferredId?: number | null) => {
            const seq = ++loadSeqRef.current;
            setLoading(true);
            setError('');
            try {
                const [tplRes, areaRes, custAreaRes, ngRes] = await Promise.all([
                    apiRequest<{
                        items: FlowTemplateItem[];
                        capabilities?: { can_create: boolean; can_edit: boolean; can_delete: boolean };
                    }>(`/qgate-chain/flow-templates?plant=${plant}`),
                    apiRequest<{ items: WorkingAreaLite[] }>(`/qgate-chain/areas?plant=${plant}`),
                    apiRequest<{ items: WorkingAreaLite[] }>(`/qgate-chain/areas?plant=CUSTOMER`),
                    apiRequest<{ items: NgOriginMappingRow[] }>(`/qgate-chain/ng-origin-defaults?plant=${plant}`),
                ]);

                if (seq !== loadSeqRef.current) return;

                if (tplRes.capabilities) {
                    setCapabilities(tplRes.capabilities);
                }

                const tpls = Array.isArray(tplRes.items) ? tplRes.items : [];
                const mergedAreas = new Map<number, WorkingAreaLite>();
                for (const a of [...(areaRes.items || []), ...(custAreaRes.items || [])]) {
                    mergedAreas.set(a.id, a);
                }
                const areaArr = Array.from(mergedAreas.values());

                setTemplates(tpls);
                setAreas(areaArr);
                setNgMappings(ngRes.items || []);
                const nextDraft: Record<number, number | null> = {};
                for (const row of ngRes.items || []) {
                    nextDraft[row.ng_type_id] = row.origin_area_id ?? null;
                }
                setNgDraft(nextDraft);

                const targetId =
                    preferredId !== undefined
                        ? preferredId
                        : typeof selectedId === 'number'
                          ? selectedId
                          : null;

                if (tpls.length > 0) {
                    const chosen =
                        typeof targetId === 'number'
                            ? tpls.find((t) => t.id === targetId) || tpls[0]
                            : tpls[0];
                    setSelectedId(chosen.id);
                    hydrateEditor(chosen);
                } else {
                    setSelectedId('new');
                    hydrateEditor(null);
                }
            } catch (err) {
                if (seq !== loadSeqRef.current) return;
                setError(toFriendlyErrorMessage(err));
            } finally {
                if (seq === loadSeqRef.current) {
                    setLoading(false);
                }
            }
        },
        [plant, selectedId, hydrateEditor]
    );

    useEffect(() => {
        setAssignOpen(false);
        setNotice('');
        setError('');
        void loadAll(null);
    }, [plant]);

    const activeTemplate = useMemo(
        () => (typeof selectedId === 'number' ? templates.find((t) => t.id === selectedId) || null : null),
        [templates, selectedId]
    );

    const canMutateCurrent = selectedId === 'new' || !activeTemplate ? capabilities.can_create : capabilities.can_edit;

    const usedAreaIds = useMemo(() => {
        const set = new Set<number>();
        for (const b of buckets) {
            for (const a of b.areas) set.add(a.id);
        }
        return set;
    }, [buckets]);

    const availableAreas = useMemo(
        () => areas.filter((a) => !usedAreaIds.has(a.id)),
        [areas, usedAreaIds]
    );

    const areaQgatesMap = useMemo(() => {
        const map = new Map<number, FlowStageQGate[]>();
        for (const t of templates) {
            for (const s of t.stages || []) {
                if (s.qgates && s.qgates.length) {
                    map.set(s.working_area_id, s.qgates);
                }
            }
        }
        return map;
    }, [templates]);

    const moveAreaToStage = (areaId: number, targetStage: number | 'new') => {
        if (!canMutateCurrent) return;
        const areaObj = areas.find((a) => a.id === areaId);
        if (!areaObj) return;
        hapticTap();
        setBuckets((prev) => {
            const stripped = prev.map((b) => ({
                ...b,
                areas: b.areas.filter((a) => a.id !== areaId),
            }));
            if (targetStage === 'new') {
                return normalizeBuckets([
                    ...stripped,
                    {
                        stage_order: stripped.length + 1,
                        stage_label: areaObj.name,
                        areas: [areaObj],
                    },
                ]);
            }
            const idx = stripped.findIndex((b) => b.stage_order === targetStage);
            if (idx === -1) {
                return normalizeBuckets([
                    ...stripped,
                    { stage_order: stripped.length + 1, stage_label: areaObj.name, areas: [areaObj] },
                ]);
            }
            const next = [...stripped];
            next[idx] = { ...next[idx], areas: [...next[idx].areas, areaObj] };
            return normalizeBuckets(next);
        });
    };

    const removeAreaFromFlow = (areaId: number) => {
        if (!canMutateCurrent) return;
        hapticTap();
        setBuckets((prev) =>
            normalizeBuckets(prev.map((b) => ({ ...b, areas: b.areas.filter((a) => a.id !== areaId) })))
        );
    };

    const swapStage = (stageOrder: number, direction: -1 | 1) => {
        if (!canMutateCurrent) return;
        hapticTap();
        setBuckets((prev) => {
            const idx = prev.findIndex((b) => b.stage_order === stageOrder);
            const targetIdx = idx + direction;
            if (idx < 0 || targetIdx < 0 || targetIdx >= prev.length) return prev;
            const copy = [...prev];
            const tmp = copy[idx];
            copy[idx] = copy[targetIdx];
            copy[targetIdx] = tmp;
            return copy.map((b, i) => ({ ...b, stage_order: i + 1 }));
        });
    };

    const handleSaveTemplate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!canMutateCurrent) return;
        setError('');
        setNotice('');
        if (!tplName.trim()) {
            setError('Nama template alur wajib diisi.');
            return;
        }
        if (buckets.length === 0) {
            setError('Tambahkan minimal 1 Area Kerja ke dalam alur proses.');
            return;
        }

        const flatStages = buckets.flatMap((b) =>
            b.areas.map((a) => ({
                stage_order: b.stage_order,
                stage_label: b.stage_label.trim() || a.name,
                working_area_id: a.id,
            }))
        );

        setSaving(true);
        try {
            let savedId: number | null = activeTemplate?.id ?? null;
            if (selectedId === 'new' || !activeTemplate) {
                const res = await apiRequest<{ item: FlowTemplateItem }>('/qgate-chain/flow-templates', {
                    method: 'POST',
                    body: JSON.stringify({
                        plant,
                        code: tplCode.trim() || undefined,
                        name: tplName.trim(),
                        description: tplDesc.trim(),
                        is_default: tplDefault,
                        stages: flatStages,
                    }),
                });
                hapticSuccess();
                savedId = res.item.id;
                setSelectedId(res.item.id);
                setNotice(`Template alur "${res.item.name}" berhasil dibuat.`);
            } else {
                const res = await apiRequest<{ item: FlowTemplateItem }>(
                    `/qgate-chain/flow-templates/${activeTemplate.id}`,
                    {
                        method: 'PUT',
                        body: JSON.stringify({
                            plant,
                            name: tplName.trim(),
                            description: tplDesc.trim(),
                            is_default: tplDefault,
                            stages: flatStages,
                        }),
                    }
                );
                hapticSuccess();
                savedId = res.item.id;
                setNotice(`Template alur "${res.item.name}" berhasil disimpan.`);
            }
            await loadAll(savedId);
        } catch (err) {
            setError(toFriendlyErrorMessage(err));
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteTemplate = async () => {
        if (!activeTemplate || !capabilities.can_delete) return;
        if (!window.confirm(`Hapus template alur "${activeTemplate.name}"? Part terkait akan dilepas dari template ini.`)) {
            return;
        }
        setSaving(true);
        setError('');
        setNotice('');
        try {
            await apiRequest(`/qgate-chain/flow-templates/${activeTemplate.id}`, { method: 'DELETE' });
            setNotice(`Template "${activeTemplate.name}" berhasil dihapus.`);
            setSelectedId(null);
            await loadAll(null);
        } catch (err) {
            setError(toFriendlyErrorMessage(err));
        } finally {
            setSaving(false);
        }
    };

    const loadPartsForAssign = useCallback(
        async (searchText: string, modelFilter: string) => {
            setLoadingParts(true);
            try {
                const params = new URLSearchParams({ plant });
                if (searchText.trim()) params.set('q', searchText.trim());
                if (modelFilter.trim()) params.set('model', modelFilter.trim());
                const res = await apiRequest<{ items: PartOptionLite[]; models?: string[] }>(
                    `/qgate-chain/parts?${params.toString()}`
                );
                setPartList(res.items || []);
                if (res.models) setPartModels(res.models);
            } catch (err) {
                setError(toFriendlyErrorMessage(err));
            } finally {
                setLoadingParts(false);
            }
        },
        [plant]
    );

    const openAssignModal = async () => {
        if (!activeTemplate || !capabilities.can_edit) return;
        setAssignOpen(true);
        setPartSearch('');
        setPartModelFilter('');
        setSelectedPartIds((activeTemplate.linked_parts || []).map((p) => p.id));
        await loadPartsForAssign('', '');
    };

    useEffect(() => {
        if (!assignOpen) return;
        const t = window.setTimeout(() => void loadPartsForAssign(partSearch, partModelFilter), 220);
        return () => window.clearTimeout(t);
    }, [assignOpen, partSearch, partModelFilter, loadPartsForAssign]);

    const handleSavePartAssignment = async () => {
        if (!activeTemplate) return;
        setAssigning(true);
        setError('');
        try {
            const res = await apiRequest<{ updated_count: number }>(
                `/qgate-chain/flow-templates/${activeTemplate.id}/assign-parts`,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        mode: 'replace',
                        part_variant_ids: selectedPartIds,
                    }),
                }
            );
            hapticSuccess();
            setAssignOpen(false);
            setNotice(`${res.updated_count} Part Number berhasil ditautkan ke "${activeTemplate.name}".`);
            await loadAll();
        } catch (err) {
            setError(toFriendlyErrorMessage(err));
        } finally {
            setAssigning(false);
        }
    };

    const handleSaveNgDefaults = async () => {
        if (!capabilities.can_edit) return;
        setSavingNg(true);
        setError('');
        setNotice('');
        try {
            const mappings = Object.entries(ngDraft).map(([ngId, areaId]) => ({
                ng_type_id: Number(ngId),
                origin_area_id: areaId,
            }));
            await apiRequest('/qgate-chain/ng-origin-defaults', {
                method: 'PUT',
                body: JSON.stringify({ plant, mappings }),
            });
            hapticSuccess();
            setNotice(`Pemetaan default Area Asal Jenis NG untuk plant ${plant} berhasil disimpan.`);
            await loadAll();
        } catch (err) {
            setError(toFriendlyErrorMessage(err));
        } finally {
            setSavingNg(false);
        }
    };

    const filteredParts = useMemo(() => {
        const q = partSearch.trim().toLowerCase();
        if (!q) return partList;
        return partList.filter((p) =>
            `${p.part_number} ${p.material_description} ${p.model} ${p.customer}`.toLowerCase().includes(q)
        );
    }, [partList, partSearch]);

    const filteredNgRows = useMemo(() => {
        const q = ngSearch.trim().toLowerCase();
        if (!q) return ngMappings;
        return ngMappings.filter((n) =>
            `${n.ng_type_name} ${n.ng_group} ${n.ng_type_code}`.toLowerCase().includes(q)
        );
    }, [ngMappings, ngSearch]);

    if (loading) {
        return (
            <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500 dark:text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-teal-600 dark:text-teal-400" />
                Memuat Alur Q-Gate Chain ({plant})...
            </div>
        );
    }

    return (
        <div className="space-y-5">
            {/* Sub-header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setSubTab('flows')}
                        className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                            subTab === 'flows'
                                ? 'border-teal-600 bg-teal-600 text-white shadow-xs'
                                : 'border-slate-300 bg-white text-slate-700 hover:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                    >
                        <GitBranch className="h-4 w-4" />
                        Template Alur Q-Gate ({templates.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setSubTab('ng_defaults')}
                        className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                            subTab === 'ng_defaults'
                                ? 'border-teal-600 bg-teal-600 text-white shadow-xs'
                                : 'border-slate-300 bg-white text-slate-700 hover:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                    >
                        <Sparkles className="h-4 w-4" />
                        Default Area Asal per Jenis NG
                    </button>
                </div>

                <button
                    type="button"
                    onClick={() => void loadAll()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Segarkan
                </button>
            </div>

            {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="flex-1">{error}</span>
                    <button type="button" onClick={() => setError('')}>
                        <X className="h-4 w-4" />
                    </button>
                </div>
            )}
            {notice && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="flex-1">{notice}</span>
                    <button type="button" onClick={() => setNotice('')}>
                        <X className="h-4 w-4" />
                    </button>
                </div>
            )}

            {subTab === 'flows' ? (
                <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                    {/* Left: Template list */}
                    <div className="space-y-3 xl:col-span-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                Daftar Template Alur ({plant})
                            </h3>
                            {capabilities.can_create && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedId('new');
                                        hydrateEditor(null);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                    Template Baru
                                </button>
                            )}
                        </div>

                        <div className="space-y-2">
                            {templates.map((tpl) => {
                                const isSel = selectedId === tpl.id;
                                const stageCount = new Set((tpl.stages || []).map((s) => s.stage_order)).size;
                                return (
                                    <button
                                        key={tpl.id}
                                        type="button"
                                        onClick={() => {
                                            setSelectedId(tpl.id);
                                            hydrateEditor(tpl);
                                            setNotice('');
                                            setError('');
                                        }}
                                        className={`w-full rounded-xl border p-3.5 text-left transition ${
                                            isSel
                                                ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/35'
                                                : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-600'
                                        }`}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="font-semibold text-sm text-slate-900 dark:text-white">
                                                {tpl.name}
                                            </div>
                                            {tpl.is_default && (
                                                <span className="rounded-md bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-bold text-teal-700 dark:text-teal-300">
                                                    Default
                                                </span>
                                            )}
                                        </div>
                                        {tpl.description && (
                                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                                                {tpl.description}
                                            </p>
                                        )}
                                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                                            <span className="rounded bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                                {stageCount} tahap
                                            </span>
                                            <span className="rounded bg-teal-500/10 px-2 py-0.5 font-semibold text-teal-700 dark:text-teal-300">
                                                {tpl.linked_parts_count} Part terhubung
                                            </span>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Right: Drag-and-Drop Builder + Live Flow Diagram */}
                    <div className="space-y-4 xl:col-span-8">
                        {/* Live Auto-Layout Flow Diagram Preview */}
                        <div className="rounded-2xl border border-teal-200/80 bg-teal-50/40 p-4 dark:border-slate-800 dark:bg-slate-950/70">
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-300">
                                        Pratinjau Diagram Alur Q-Gate Chain
                                    </h3>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                        Urutan hulu ke hilir yang dipakai untuk menghitung RTY, True Origin Rate &amp; Escape Rate.
                                    </p>
                                </div>
                                {activeTemplate && capabilities.can_edit && (
                                    <button
                                        type="button"
                                        onClick={() => void openAssignModal()}
                                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/35 bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300"
                                    >
                                        <Link2 className="h-3.5 w-3.5" />
                                        Assign Part Number ({activeTemplate.linked_parts_count})
                                    </button>
                                )}
                            </div>

                            {buckets.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-slate-300 bg-white/70 py-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400">
                                    Seret (drag) atau klik Area Kerja di bawah untuk membentuk diagram rantai Q-Gate.
                                </div>
                            ) : (
                                <div className="flex items-stretch gap-2 overflow-x-auto pb-2">
                                    {buckets.map((bucket, idx) => (
                                        <React.Fragment key={bucket.stage_order}>
                                            <div className="min-w-[170px] shrink-0 rounded-xl border border-teal-500/35 bg-white p-3 shadow-xs dark:bg-slate-900">
                                                <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase text-teal-700 dark:text-teal-400">
                                                    <span>Tahap {bucket.stage_order}</span>
                                                    {bucket.areas.length > 1 && (
                                                        <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] text-indigo-700 dark:text-indigo-300">
                                                            Paralel ({bucket.areas.length})
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="mt-0.5 text-xs font-bold text-slate-900 dark:text-white truncate">
                                                    {bucket.stage_label || `Tahap ${bucket.stage_order}`}
                                                </div>
                                                <div className="mt-2 space-y-1.5">
                                                    {bucket.areas.map((a) => {
                                                        const qgs = areaQgatesMap.get(a.id) || [];
                                                        return (
                                                            <div
                                                                key={a.id}
                                                                className={`rounded-lg border px-2 py-1.5 text-[11px] ${
                                                                    a.area_type === 'external'
                                                                        ? 'border-amber-400/50 bg-amber-50 text-amber-900 dark:border-amber-500/35 dark:bg-amber-950/30 dark:text-amber-200'
                                                                        : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200'
                                                                }`}
                                                            >
                                                                <div className="font-semibold leading-tight">{a.name}</div>
                                                                {qgs.length > 0 && (
                                                                    <div className="mt-1 flex flex-wrap gap-1">
                                                                        {qgs.map((q) => (
                                                                            <span
                                                                                key={q.id}
                                                                                className="rounded bg-teal-500/15 px-1 py-0.5 text-[9px] font-semibold text-teal-800 dark:bg-slate-950/70 dark:text-teal-300"
                                                                            >
                                                                                {q.name}
                                                                            </span>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                            {idx < buckets.length - 1 && (
                                                <div className="flex shrink-0 items-center text-teal-600 dark:text-teal-400">
                                                    <ArrowRight className="h-5 w-5" />
                                                </div>
                                            )}
                                        </React.Fragment>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Editor Form + Drag-and-Drop Stage Pipeline */}
                        <form
                            onSubmit={handleSaveTemplate}
                            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/60"
                        >
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <label className="space-y-1 text-xs">
                                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                                        Nama Template Alur *
                                    </span>
                                    <input
                                        type="text"
                                        required
                                        disabled={!canMutateCurrent}
                                        value={tplName}
                                        onChange={(e) => setTplName(e.target.value)}
                                        placeholder="Contoh: Flow Part Painted Standar"
                                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                    />
                                </label>
                                <label className="space-y-1 text-xs">
                                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                                        Deskripsi Singkat
                                    </span>
                                    <input
                                        type="text"
                                        disabled={!canMutateCurrent}
                                        value={tplDesc}
                                        onChange={(e) => setTplDesc(e.target.value)}
                                        placeholder="Contoh: Injection -> Painting -> Assy -> Customer"
                                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                    />
                                </label>
                            </div>

                            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                                <input
                                    type="checkbox"
                                    disabled={!canMutateCurrent}
                                    className="accent-teal-600"
                                    checked={tplDefault}
                                    onChange={(e) => setTplDefault(e.target.checked)}
                                />
                                Jadikan Template Default untuk plant {plant}
                            </label>

                            {/* Drag-and-Drop Area Pool */}
                            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                    Area Kerja Tersedia (Seret ke Tahap di bawah atau klik tombol &ldquo;+ Tahap&rdquo;)
                                </div>
                                {availableAreas.length === 0 ? (
                                    <p className="text-xs text-slate-500">
                                        Semua Area Kerja aktif sudah masuk ke alur ini.
                                    </p>
                                ) : (
                                    <div className="flex flex-wrap gap-2">
                                        {availableAreas.map((a) => (
                                            <div
                                                key={a.id}
                                                draggable={canMutateCurrent}
                                                onDragStart={() => setDragAreaId(a.id)}
                                                onDragEnd={() => {
                                                    setDragAreaId(null);
                                                    setDragOverStage(null);
                                                }}
                                                className="inline-flex cursor-grab items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 shadow-2xs active:cursor-grabbing hover:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                            >
                                                <GripVertical className="h-3.5 w-3.5 text-slate-400" />
                                                <span>{a.name}</span>
                                                {canMutateCurrent && (
                                                    <button
                                                        type="button"
                                                        onClick={() => moveAreaToStage(a.id, 'new')}
                                                        title="Tambah sebagai tahap baru"
                                                        className="ml-1 rounded bg-teal-600/15 px-1.5 py-0.5 text-[10px] font-bold text-teal-700 hover:bg-teal-600 hover:text-white dark:text-teal-300"
                                                    >
                                                        + Tahap
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Sortable Stage Columns (Dropzones) */}
                            <div className="space-y-2.5">
                                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                    Susunan Tahap (Seret Area antar-tahap; taruh &gt;1 area di tahap yang sama untuk jalur paralel)
                                </div>

                                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                                    {buckets.map((bucket, idx) => (
                                        <div
                                            key={bucket.stage_order}
                                            onDragOver={(e) => {
                                                e.preventDefault();
                                                setDragOverStage(bucket.stage_order);
                                            }}
                                            onDragLeave={() => setDragOverStage(null)}
                                            onDrop={(e) => {
                                                e.preventDefault();
                                                if (dragAreaId !== null) {
                                                    moveAreaToStage(dragAreaId, bucket.stage_order);
                                                }
                                                setDragAreaId(null);
                                                setDragOverStage(null);
                                            }}
                                            className={`rounded-xl border p-3 transition ${
                                                dragOverStage === bucket.stage_order
                                                    ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/40'
                                                    : 'border-slate-200 bg-slate-50/80 dark:border-slate-700 dark:bg-slate-950/70'
                                            }`}
                                        >
                                            <div className="mb-2 flex items-center justify-between gap-1">
                                                <span className="rounded bg-teal-500/15 px-2 py-0.5 text-[10px] font-bold text-teal-800 dark:text-teal-300">
                                                    TAHAP {bucket.stage_order}
                                                </span>
                                                {canMutateCurrent && (
                                                    <div className="flex items-center gap-1">
                                                        <button
                                                            type="button"
                                                            disabled={idx === 0}
                                                            onClick={() => swapStage(bucket.stage_order, -1)}
                                                            title="Geser tahap ke kiri (lebih hulu)"
                                                            className="rounded border border-slate-300 bg-white p-1 text-slate-600 hover:border-teal-500 disabled:opacity-30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                                        >
                                                            <ArrowLeft className="h-3 w-3" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={idx === buckets.length - 1}
                                                            onClick={() => swapStage(bucket.stage_order, 1)}
                                                            title="Geser tahap ke kanan (lebih hilir)"
                                                            className="rounded border border-slate-300 bg-white p-1 text-slate-600 hover:border-teal-500 disabled:opacity-30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                                        >
                                                            <ArrowRight className="h-3 w-3" />
                                                        </button>
                                                    </div>
                                                )}
                                            </div>

                                            <input
                                                type="text"
                                                disabled={!canMutateCurrent}
                                                value={bucket.stage_label}
                                                onChange={(e) =>
                                                    setBuckets((prev) =>
                                                        prev.map((b) =>
                                                            b.stage_order === bucket.stage_order
                                                                ? { ...b, stage_label: e.target.value }
                                                                : b
                                                        )
                                                    )
                                                }
                                                placeholder="Label Tahap (mis. Injection)"
                                                className="mb-2 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-teal-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                            />

                                            <div className="space-y-1.5">
                                                {bucket.areas.map((a) => (
                                                    <div
                                                        key={a.id}
                                                        draggable={canMutateCurrent}
                                                        onDragStart={() => setDragAreaId(a.id)}
                                                        onDragEnd={() => {
                                                            setDragAreaId(null);
                                                            setDragOverStage(null);
                                                        }}
                                                        className="flex cursor-grab items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 active:cursor-grabbing dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                                    >
                                                        <div className="flex min-w-0 items-center gap-1.5">
                                                            <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                                            <span className="truncate">{a.name}</span>
                                                        </div>
                                                        {canMutateCurrent && (
                                                            <button
                                                                type="button"
                                                                onClick={() => removeAreaFromFlow(a.id)}
                                                                title="Keluarkan dari tahap"
                                                                className="rounded p-0.5 text-slate-400 hover:text-rose-500"
                                                            >
                                                                <X className="h-3.5 w-3.5" />
                                                            </button>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ))}

                                    {/* Dropzone to create new stage */}
                                    {canMutateCurrent && (
                                        <div
                                            onDragOver={(e) => {
                                                e.preventDefault();
                                                setDragOverStage('new');
                                            }}
                                            onDragLeave={() => setDragOverStage(null)}
                                            onDrop={(e) => {
                                                e.preventDefault();
                                                if (dragAreaId !== null) {
                                                    moveAreaToStage(dragAreaId, 'new');
                                                }
                                                setDragAreaId(null);
                                                setDragOverStage(null);
                                            }}
                                            className={`flex min-h-[110px] flex-col items-center justify-center rounded-xl border-2 border-dashed p-3 text-center text-xs transition ${
                                                dragOverStage === 'new'
                                                    ? 'border-teal-500 bg-teal-50 text-teal-700 dark:bg-teal-950/30 dark:text-teal-300'
                                                    : 'border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                                            }`}
                                        >
                                            <Layers className="mb-1 h-4 w-4" />
                                            <span>Lepas Area di sini untuk Tahap Baru (#{buckets.length + 1})</span>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {(canMutateCurrent || (activeTemplate && capabilities.can_delete)) && (
                                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                                    {activeTemplate && capabilities.can_delete ? (
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={() => void handleDeleteTemplate()}
                                            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                            Hapus Template
                                        </button>
                                    ) : (
                                        <span />
                                    )}
                                    {canMutateCurrent && (
                                        <button
                                            type="submit"
                                            disabled={saving}
                                            className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                                        >
                                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                            Simpan Template Alur
                                        </button>
                                    )}
                                </div>
                            )}
                        </form>
                    </div>
                </div>
            ) : (
                /* Sub-tab: NG Type Default Origin Area Mapping */
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/60">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                Pemetaan Default Area Asal per Jenis NG ({plant})
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Saat operator memilih Jenis NG di Form Input Inspeksi, kolom Area Asal (Origin Area) akan otomatis terisi sesuai pemetaan ini (tetap bisa diubah manual).
                            </p>
                        </div>
                        {capabilities.can_edit && (
                            <button
                                type="button"
                                disabled={savingNg}
                                onClick={() => void handleSaveNgDefaults()}
                                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                            >
                                {savingNg ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                Simpan Pemetaan Default
                            </button>
                        )}
                    </div>

                    <div className="relative max-w-sm">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={ngSearch}
                            onChange={(e) => setNgSearch(e.target.value)}
                            placeholder="Cari Jenis NG atau Grup..."
                            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                    </div>

                    <div className="max-h-[460px] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-left text-xs">
                            <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                                <tr>
                                    <th className="px-3 py-2.5">Jenis NG</th>
                                    <th className="px-3 py-2.5">Grup</th>
                                    <th className="px-3 py-2.5">Default Area Asal ({plant})</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {filteredNgRows.map((row) => (
                                    <tr key={row.ng_type_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">
                                            {row.ng_type_name}
                                        </td>
                                        <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                                            {row.ng_group}
                                        </td>
                                        <td className="px-3 py-2">
                                            <select
                                                disabled={!capabilities.can_edit}
                                                value={ngDraft[row.ng_type_id] ?? ''}
                                                onChange={(e) =>
                                                    setNgDraft((prev) => ({
                                                        ...prev,
                                                        [row.ng_type_id]: e.target.value ? Number(e.target.value) : null,
                                                    }))
                                                }
                                                className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                            >
                                                <option value="">-- Tidak di-set (Pilih manual) --</option>
                                                {areas.map((a) => (
                                                    <option key={a.id} value={a.id}>
                                                        {a.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Modal: Bulk Assign Part Number to Flow Template */}
            {assignOpen && activeTemplate && (
                <div
                    role="dialog"
                    aria-modal="true"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
                >
                    <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
                        <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                            <div>
                                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                    Tautkan Part Number ke &ldquo;{activeTemplate.name}&rdquo;
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {selectedPartIds.length} part dipilih. Part yang dipilih akan memakai routing template ini.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setAssignOpen(false)}
                                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        <div className="my-3 flex flex-wrap items-center gap-2">
                            <div className="relative flex-1 min-w-[180px]">
                                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={partSearch}
                                    onChange={(e) => setPartSearch(e.target.value)}
                                    placeholder="Cari Part Number, Nama Part, Model, Customer..."
                                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                />
                            </div>
                            <select
                                aria-label="Filter Model Part"
                                value={partModelFilter}
                                onChange={(e) => setPartModelFilter(e.target.value)}
                                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                            >
                                <option value="">Semua Model</option>
                                {partModels.map((m) => (
                                    <option key={m} value={m}>
                                        {m}
                                    </option>
                                ))}
                            </select>
                            <button
                                type="button"
                                onClick={() =>
                                    setSelectedPartIds(
                                        Array.from(new Set([...selectedPartIds, ...filteredParts.map((p) => p.id)]))
                                    )
                                }
                                className="rounded-xl border border-teal-500/40 px-3 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-950/40"
                            >
                                Pilih Tampil ({filteredParts.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setSelectedPartIds([])}
                                className="rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                            >
                                Kosongkan
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
                            {loadingParts ? (
                                <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    Memuat daftar Part Master...
                                </div>
                            ) : (
                                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {filteredParts.map((p) => {
                                        const checked = selectedPartIds.includes(p.id);
                                        return (
                                            <label
                                                key={p.id}
                                                className="flex cursor-pointer items-center gap-3 px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                            >
                                                <input
                                                    type="checkbox"
                                                    className="accent-teal-600"
                                                    checked={checked}
                                                    onChange={() =>
                                                        setSelectedPartIds((prev) =>
                                                            checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                                                        )
                                                    }
                                                />
                                                <div className="min-w-0 flex-1">
                                                    <div className="font-mono font-bold text-slate-900 dark:text-white">
                                                        {p.part_number}
                                                    </div>
                                                    <div className="truncate text-slate-500 dark:text-slate-400">
                                                        {[p.material_description, p.model, p.customer].filter(Boolean).join(' • ') || '-'}
                                                    </div>
                                                </div>
                                            </label>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <div className="mt-4 flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                            <button
                                type="button"
                                onClick={() => setAssignOpen(false)}
                                className="rounded-xl border border-slate-300 px-4 py-2 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                            >
                                Batal
                            </button>
                            <button
                                type="button"
                                disabled={assigning}
                                onClick={() => void handleSavePartAssignment()}
                                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                            >
                                {assigning && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                Simpan Penautan ({selectedPartIds.length} Part)
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
