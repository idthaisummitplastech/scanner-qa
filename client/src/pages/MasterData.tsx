import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    Database,
    Plus,
    Edit,
    RefreshCw,
    ChevronLeft,
    ChevronRight,
    FileSpreadsheet,
    Link2,
    Package,
    AlertTriangle,
    MapPin,
    Sliders,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { MasterImportModal } from '../components/MasterImportModal';

type TabKey = 'parts' | 'ng_types' | 'areas' | 'references';

interface WorkingArea {
    id: number;
    code: string;
    name: string;
    area_type: 'internal' | 'external';
    plant: string;
    source_check_areas: string[];
    part_scope_mode: 'mapped' | 'all_active';
    is_active: boolean;
    sort_order: number;
    linked_parts_count?: number;
}

interface ShiftItem {
    id: number;
    code: string;
    name: string;
    start_time?: string | null;
    end_time?: string | null;
    is_active: boolean;
    sort_order: number;
}

interface InspectionTypeItem {
    id: number;
    code: string;
    name: string;
    category: 'initial' | 'recheck';
    is_active: boolean;
    sort_order: number;
}

interface MethodItem {
    id: number;
    code: string;
    name: string;
    is_active: boolean;
    sort_order: number;
}

interface NgTypeItem {
    id: number;
    code: string;
    name: string;
    ng_group: string;
    is_active: boolean;
    sort_order: number;
}

interface PartItem {
    id: number;
    part_number: string;
    check_area_code: string;
    material_description: string;
    model: string;
    product_type: string;
    manufactured_by: string;
    customer: string;
    delivery_by: string;
    supplier_name: string;
    supplier_nick_name: string;
    unique_code: string;
    is_active: boolean;
    sort_order: number;
    working_areas?: { id: number; name: string; code: string }[];
    working_area_ids?: number[];
    barcode_aliases?: string[];
}

const inputClass =
    'w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-teal-500';
const buttonClass =
    'inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-700 text-sm hover:border-teal-500 disabled:opacity-40 disabled:cursor-not-allowed';

export const MasterData: React.FC = () => {
    const [tab, setTab] = useState<TabKey>('parts');
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [importTarget, setImportTarget] = useState<'parts' | 'ng_types' | null>(null);

    // Reference lists
    const [areas, setAreas] = useState<WorkingArea[]>([]);
    const [shifts, setShifts] = useState<ShiftItem[]>([]);
    const [types, setTypes] = useState<InspectionTypeItem[]>([]);
    const [methods, setMethods] = useState<MethodItem[]>([]);

    // Parts state
    const [parts, setParts] = useState<PartItem[]>([]);
    const [partTotal, setPartTotal] = useState(0);
    const [partPage, setPartPage] = useState(1);
    const [partSearch, setPartSearch] = useState('');
    const [partCheckArea, setPartCheckArea] = useState('');
    const [partAreaFilter, setPartAreaFilter] = useState('');
    const [partActiveFilter, setPartActiveFilter] = useState('');
    const [checkAreas, setCheckAreas] = useState<string[]>([]);

    // NG Types state
    const [ngTypes, setNgTypes] = useState<NgTypeItem[]>([]);
    const [ngTotal, setNgTotal] = useState(0);
    const [ngPage, setNgPage] = useState(1);
    const [ngSearch, setNgSearch] = useState('');
    const [ngGroupFilter, setNgGroupFilter] = useState('');
    const [ngGroups, setNgGroups] = useState<string[]>([]);

    // Modals state
    const [partModal, setPartModal] = useState<{
        id: number;
        part_number: string;
        check_area_code: string;
        material_description: string;
        model: string;
        product_type: string;
        manufactured_by: string;
        customer: string;
        delivery_by: string;
        supplier_name: string;
        supplier_nick_name: string;
        unique_code: string;
        barcode_aliases_text: string;
        working_area_ids: number[];
        is_active: boolean;
    } | null>(null);

    const [ngModal, setNgModal] = useState<{
        id: number;
        code: string;
        name: string;
        ng_group: string;
        sort_order: number;
        is_active: boolean;
    } | null>(null);

    const [areaModal, setAreaModal] = useState<{
        id: number;
        code: string;
        name: string;
        area_type: 'internal' | 'external';
        plant: string;
        check_areas_text: string;
        part_scope_mode: 'mapped' | 'all_active';
        sort_order: number;
        is_active: boolean;
    } | null>(null);

    const [syncModal, setSyncModal] = useState<{
        area: WorkingArea;
        mode: 'check_area' | 'supplier' | 'customer';
        keyword: string;
    } | null>(null);

    const [refModal, setRefModal] = useState<{
        kind: 'shifts' | 'inspection-types' | 'methods';
        id: number;
        code: string;
        name: string;
        start_time: string;
        end_time: string;
        category: 'initial' | 'recheck';
        sort_order: number;
        is_active: boolean;
    } | null>(null);

    const partModalRef = useRef<HTMLDivElement>(null);
    const ngModalRef = useRef<HTMLDivElement>(null);
    const areaModalRef = useRef<HTMLDivElement>(null);
    const syncModalRef = useRef<HTMLDivElement>(null);
    const refModalRef = useRef<HTMLDivElement>(null);

    useDialogFocus(partModalRef, () => setPartModal(null), saving, Boolean(partModal));
    useDialogFocus(ngModalRef, () => setNgModal(null), saving, Boolean(ngModal));
    useDialogFocus(areaModalRef, () => setAreaModal(null), saving, Boolean(areaModal));
    useDialogFocus(syncModalRef, () => setSyncModal(null), saving, Boolean(syncModal));
    useDialogFocus(refModalRef, () => setRefModal(null), saving, Boolean(refModal));

    const anyModalOpen = Boolean(partModal || ngModal || areaModal || syncModal || refModal);
    useEffect(() => {
        if (anyModalOpen) setError('');
    }, [anyModalOpen]);

    const loadAreasAndRefs = useCallback(async () => {
        const [aRes, sRes, tRes, mRes] = await Promise.all([
            apiRequest<{ items: WorkingArea[] }>('/master/areas'),
            apiRequest<{ items: ShiftItem[] }>('/master/shifts'),
            apiRequest<{ items: InspectionTypeItem[] }>('/master/inspection-types'),
            apiRequest<{ items: MethodItem[] }>('/master/methods'),
        ]);
        setAreas(aRes.items);
        setShifts(sRes.items);
        setTypes(tRes.items);
        setMethods(mRes.items);
    }, []);

    const loadParts = useCallback(async () => {
        const qs = new URLSearchParams({ page: String(partPage) });
        if (partSearch.trim()) qs.set('search', partSearch.trim());
        if (partCheckArea) qs.set('check_area', partCheckArea);
        if (partAreaFilter) qs.set('working_area_id', partAreaFilter);
        if (partActiveFilter) qs.set('active', partActiveFilter);
        const res = await apiRequest<{ items: PartItem[]; check_areas: string[]; total: number }>(
            `/master/parts?${qs.toString()}`
        );
        setParts(res.items);
        setPartTotal(res.total);
        setCheckAreas(res.check_areas);
    }, [partPage, partSearch, partCheckArea, partAreaFilter, partActiveFilter]);

    const loadNgTypes = useCallback(async () => {
        const qs = new URLSearchParams({ page: String(ngPage) });
        if (ngSearch.trim()) qs.set('search', ngSearch.trim());
        if (ngGroupFilter) qs.set('group', ngGroupFilter);
        const res = await apiRequest<{ items: NgTypeItem[]; groups: string[]; total: number }>(
            `/master/ng-types?${qs.toString()}`
        );
        setNgTypes(res.items);
        setNgTotal(res.total);
        setNgGroups(res.groups);
    }, [ngPage, ngSearch, ngGroupFilter]);

    const refreshActive = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            await loadAreasAndRefs();
            if (tab === 'parts') await loadParts();
            if (tab === 'ng_types') await loadNgTypes();
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setLoading(false);
        }
    }, [tab, loadAreasAndRefs, loadParts, loadNgTypes]);

    useEffect(() => {
        void refreshActive();
    }, [refreshActive]);

    const openEditPart = async (id: number) => {
        setError('');
        try {
            const res = await apiRequest<{ item: PartItem }>(`/master/parts/${id}`);
            const p = res.item;
            setPartModal({
                id: p.id,
                part_number: p.part_number,
                check_area_code: p.check_area_code,
                material_description: p.material_description || '',
                model: p.model || '',
                product_type: p.product_type || '',
                manufactured_by: p.manufactured_by || '',
                customer: p.customer || '',
                delivery_by: p.delivery_by || '',
                supplier_name: p.supplier_name || '',
                supplier_nick_name: p.supplier_nick_name || '',
                unique_code: p.unique_code || '',
                barcode_aliases_text: (p.barcode_aliases || []).join(', '),
                working_area_ids: p.working_area_ids || [],
                is_active: p.is_active,
            });
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : String(e));
        }
    };

    const savePart = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!partModal || saving) return;
        setSaving(true);
        setError('');
        setNotice('');
        try {
            const payload = {
                part_number: partModal.part_number,
                check_area_code: partModal.check_area_code,
                material_description: partModal.material_description,
                model: partModal.model,
                product_type: partModal.product_type,
                manufactured_by: partModal.manufactured_by,
                customer: partModal.customer,
                delivery_by: partModal.delivery_by,
                supplier_name: partModal.supplier_name,
                supplier_nick_name: partModal.supplier_nick_name,
                unique_code: partModal.unique_code || undefined,
                barcode_aliases: partModal.barcode_aliases_text
                    .split(/[;,]/)
                    .map((s) => s.trim())
                    .filter(Boolean),
                working_area_ids: partModal.working_area_ids,
                is_active: partModal.is_active,
            };
            await apiRequest(`/master/parts${partModal.id ? `/${partModal.id}` : ''}`, {
                method: partModal.id ? 'PUT' : 'POST',
                body: JSON.stringify(payload),
            });
            setNotice(partModal.id ? 'Part master diperbarui.' : 'Part master ditambahkan.');
            setPartModal(null);
            await refreshActive();
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setSaving(false);
        }
    };

    const saveNgType = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!ngModal || saving) return;
        setSaving(true);
        setError('');
        setNotice('');
        try {
            await apiRequest(`/master/ng-types${ngModal.id ? `/${ngModal.id}` : ''}`, {
                method: ngModal.id ? 'PUT' : 'POST',
                body: JSON.stringify(ngModal),
            });
            setNotice(ngModal.id ? 'Jenis NG diperbarui.' : 'Jenis NG ditambahkan.');
            setNgModal(null);
            await loadNgTypes();
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setSaving(false);
        }
    };

    const saveArea = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!areaModal || saving) return;
        setSaving(true);
        setError('');
        setNotice('');
        try {
            const payload = {
                code: areaModal.code,
                name: areaModal.name,
                area_type: areaModal.area_type,
                plant: areaModal.plant,
                source_check_areas: areaModal.check_areas_text
                    .split(/[;,]/)
                    .map((s) => s.trim().toUpperCase())
                    .filter(Boolean),
                part_scope_mode: areaModal.part_scope_mode,
                sort_order: areaModal.sort_order,
                is_active: areaModal.is_active,
            };
            await apiRequest(`/master/areas${areaModal.id ? `/${areaModal.id}` : ''}`, {
                method: areaModal.id ? 'PUT' : 'POST',
                body: JSON.stringify(payload),
            });
            setNotice('Area kerja disimpan.');
            setAreaModal(null);
            await refreshActive();
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setSaving(false);
        }
    };

    const runSyncAreaParts = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!syncModal || saving) return;
        setSaving(true);
        setError('');
        setNotice('');
        try {
            const res = await apiRequest<{ message: string }>(`/master/areas/${syncModal.area.id}/sync-parts`, {
                method: 'POST',
                body: JSON.stringify({ mode: syncModal.mode, keyword: syncModal.keyword }),
            });
            setNotice(res.message);
            setSyncModal(null);
            await refreshActive();
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setSaving(false);
        }
    };

    const saveRef = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!refModal || saving) return;
        setSaving(true);
        setError('');
        setNotice('');
        try {
            await apiRequest(`/master/${refModal.kind}${refModal.id ? `/${refModal.id}` : ''}`, {
                method: refModal.id ? 'PUT' : 'POST',
                body: JSON.stringify(refModal),
            });
            setNotice('Data referensi berhasil disimpan.');
            setRefModal(null);
            await loadAreasAndRefs();
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="p-4 md:p-7 max-w-[1440px] mx-auto space-y-6">
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex gap-3">
                    <div className="rounded-2xl p-3 bg-teal-500/10 text-teal-400 border border-teal-500/20">
                        <Database />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-white">Data Master Inspeksi</h1>
                        <p className="text-sm text-slate-400 mt-1">
                            Kelola daftar part, jenis NG, area kerja &amp; mapping Excel, shift, jenis, dan metode pemeriksaan.
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        className={buttonClass}
                        onClick={() => setImportTarget(tab === 'ng_types' ? 'ng_types' : 'parts')}
                    >
                        <FileSpreadsheet size={16} className="text-teal-400" />
                        Impor Excel Master
                    </button>
                    <button type="button" className={buttonClass} onClick={() => void refreshActive()}>
                        <RefreshCw size={16} className={loading ? 'animate-spin text-teal-400' : ''} />
                    </button>
                </div>
            </header>

            {error && (
                <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/30 p-4 text-rose-300 text-sm">
                    {error}
                </div>
            )}
            {notice && (
                <div role="status" className="rounded-xl border border-teal-700 bg-teal-950/30 p-4 text-teal-300 text-sm">
                    {notice}
                </div>
            )}

            {/* Tabs */}
            <nav aria-label="Kategori data master" className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
                {([
                    ['parts', 'Part Master', Package],
                    ['ng_types', 'Jenis NG', AlertTriangle],
                    ['areas', 'Area Kerja & Mapping', MapPin],
                    ['references', 'Shift, Jenis & Metode', Sliders],
                ] as const).map(([key, label, Icon]) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => setTab(key)}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition border ${
                            tab === key
                                ? 'bg-teal-600 text-white border-teal-500 shadow-lg shadow-teal-900/30'
                                : 'bg-slate-900/60 text-slate-300 border-slate-800 hover:border-teal-500/50'
                        }`}
                    >
                        <Icon size={15} />
                        {label}
                    </button>
                ))}
            </nav>

            {/* Tab 1: Part Master */}
            {tab === 'parts' && (
                <section className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 md:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap gap-2 flex-1 min-w-[260px]">
                            <input
                                aria-label="Cari part master"
                                placeholder="Cari Part Number, deskripsi, model, atau customer..."
                                className={`${inputClass} max-w-xs`}
                                value={partSearch}
                                onChange={(e) => {
                                    setPartPage(1);
                                    setPartSearch(e.target.value);
                                }}
                            />
                            <select
                                aria-label="Filter Check Area"
                                className={`${inputClass} w-auto min-w-[140px]`}
                                value={partCheckArea}
                                onChange={(e) => {
                                    setPartPage(1);
                                    setPartCheckArea(e.target.value);
                                }}
                            >
                                <option value="">Semua Check Area</option>
                                {checkAreas.map((ca) => (
                                    <option key={ca} value={ca}>
                                        {ca}
                                    </option>
                                ))}
                            </select>
                            <select
                                aria-label="Filter Area Kerja"
                                className={`${inputClass} w-auto min-w-[180px]`}
                                value={partAreaFilter}
                                onChange={(e) => {
                                    setPartPage(1);
                                    setPartAreaFilter(e.target.value);
                                }}
                            >
                                <option value="">Semua Area Kerja</option>
                                {areas.map((a) => (
                                    <option key={a.id} value={String(a.id)}>
                                        {a.name}
                                    </option>
                                ))}
                            </select>
                            <select
                                aria-label="Filter Status Part"
                                className={`${inputClass} w-auto min-w-[130px]`}
                                value={partActiveFilter}
                                onChange={(e) => {
                                    setPartPage(1);
                                    setPartActiveFilter(e.target.value);
                                }}
                            >
                                <option value="">Semua Status</option>
                                <option value="true">Aktif</option>
                                <option value="false">Nonaktif</option>
                            </select>
                        </div>
                        <button
                            type="button"
                            className={`${buttonClass} bg-teal-600 text-white border-teal-500`}
                            onClick={() =>
                                setPartModal({
                                    id: 0,
                                    part_number: '',
                                    check_area_code: 'AS1',
                                    material_description: '',
                                    model: '',
                                    product_type: 'Finished Goods',
                                    manufactured_by: 'KIIC',
                                    customer: '',
                                    delivery_by: '',
                                    supplier_name: '',
                                    supplier_nick_name: '',
                                    unique_code: '',
                                    barcode_aliases_text: '',
                                    working_area_ids: [],
                                    is_active: true,
                                })
                            }
                        >
                            <Plus size={16} /> Tambah Part
                        </button>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="text-slate-400 text-xs uppercase">
                                <tr>
                                    <th className="pb-3 pr-4">Part Number</th>
                                    <th className="pb-3 pr-4">Check Area</th>
                                    <th className="pb-3 pr-4">Deskripsi &amp; Model</th>
                                    <th className="pb-3 pr-4">Customer / Supplier</th>
                                    <th className="pb-3 pr-4">Area Terkait</th>
                                    <th className="pb-3 pr-4">Status</th>
                                    <th className="pb-3">Tindakan</th>
                                </tr>
                            </thead>
                            <tbody>
                                {parts.map((p) => (
                                    <tr key={p.id} className="border-t border-slate-800">
                                        <td className="py-3 pr-4 font-mono font-semibold text-white">
                                            {p.part_number}
                                            {p.barcode_aliases && p.barcode_aliases.length > 0 && (
                                                <span className="block text-[11px] text-teal-400 font-normal">
                                                    Barcode: {p.barcode_aliases.join(', ')}
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3 pr-4 font-mono text-xs">{p.check_area_code}</td>
                                        <td className="py-3 pr-4">
                                            <div className="text-white">{p.material_description || '—'}</div>
                                            <div className="text-xs text-slate-400">
                                                {p.model || '—'} {p.product_type ? `• ${p.product_type}` : ''}
                                            </div>
                                        </td>
                                        <td className="py-3 pr-4 text-xs">
                                            <div className="text-slate-200">{p.customer || '—'}</div>
                                            <div className="text-slate-400">{p.manufactured_by || p.supplier_name || '—'}</div>
                                        </td>
                                        <td className="py-3 pr-4 text-xs text-slate-300">
                                            {p.working_areas && p.working_areas.length
                                                ? p.working_areas.map((a) => a.name).join(', ')
                                                : '—'}
                                        </td>
                                        <td className="py-3 pr-4 text-xs">
                                            <span className={p.is_active ? 'text-teal-300' : 'text-amber-400'}>
                                                {p.is_active ? 'Aktif' : 'Nonaktif'}
                                            </span>
                                        </td>
                                        <td className="py-3">
                                            <button
                                                type="button"
                                                title="Edit part"
                                                className={buttonClass}
                                                onClick={() => void openEditPart(p.id)}
                                            >
                                                <Edit size={14} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        {!loading && !parts.length && (
                            <p className="py-8 text-center text-slate-400 text-sm">
                                Belum ada data part yang cocok. Gunakan Tambah Part atau Impor Excel Master.
                            </p>
                        )}
                    </div>

                    <div className="flex justify-between items-center text-sm text-slate-400">
                        <span>
                            {partTotal} part &bull; Halaman {partPage}
                        </span>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                aria-label="Halaman part sebelumnya"
                                className={buttonClass}
                                disabled={partPage === 1 || loading}
                                onClick={() => setPartPage(partPage - 1)}
                            >
                                <ChevronLeft size={16} />
                            </button>
                            <button
                                type="button"
                                aria-label="Halaman part berikutnya"
                                className={buttonClass}
                                disabled={partPage * 20 >= partTotal || loading}
                                onClick={() => setPartPage(partPage + 1)}
                            >
                                <ChevronRight size={16} />
                            </button>
                        </div>
                    </div>
                </section>
            )}

            {/* Tab 2: NG Types */}
            {tab === 'ng_types' && (
                <section className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 md:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap gap-2 flex-1">
                            <input
                                aria-label="Cari jenis NG"
                                placeholder="Cari nama atau kode jenis NG..."
                                className={`${inputClass} max-w-xs`}
                                value={ngSearch}
                                onChange={(e) => {
                                    setNgPage(1);
                                    setNgSearch(e.target.value);
                                }}
                            />
                            <select
                                aria-label="Filter grup NG"
                                className={`${inputClass} w-auto min-w-[160px]`}
                                value={ngGroupFilter}
                                onChange={(e) => {
                                    setNgPage(1);
                                    setNgGroupFilter(e.target.value);
                                }}
                            >
                                <option value="">Semua Grup NG</option>
                                {ngGroups.map((g) => (
                                    <option key={g} value={g}>
                                        {g}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <button
                            type="button"
                            className={`${buttonClass} bg-teal-600 text-white border-teal-500`}
                            onClick={() =>
                                setNgModal({
                                    id: 0,
                                    code: '',
                                    name: '',
                                    ng_group: 'Appearance',
                                    sort_order: 0,
                                    is_active: true,
                                })
                            }
                        >
                            <Plus size={16} /> Tambah Jenis NG
                        </button>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="text-slate-400 text-xs uppercase">
                                <tr>
                                    <th className="pb-3 pr-4">Nama Jenis NG</th>
                                    <th className="pb-3 pr-4">Kode</th>
                                    <th className="pb-3 pr-4">Grup NG</th>
                                    <th className="pb-3 pr-4">Status</th>
                                    <th className="pb-3">Tindakan</th>
                                </tr>
                            </thead>
                            <tbody>
                                {ngTypes.map((ng) => (
                                    <tr key={ng.id} className="border-t border-slate-800">
                                        <td className="py-3 pr-4 font-semibold text-white">{ng.name}</td>
                                        <td className="py-3 pr-4 font-mono text-xs">{ng.code}</td>
                                        <td className="py-3 pr-4 text-slate-300">{ng.ng_group}</td>
                                        <td className="py-3 pr-4 text-xs">
                                            <span className={ng.is_active ? 'text-teal-300' : 'text-amber-400'}>
                                                {ng.is_active ? 'Aktif' : 'Nonaktif'}
                                            </span>
                                        </td>
                                        <td className="py-3">
                                            <button
                                                type="button"
                                                title="Edit jenis NG"
                                                className={buttonClass}
                                                onClick={() => setNgModal({ ...ng })}
                                            >
                                                <Edit size={14} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <div className="flex justify-between items-center text-sm text-slate-400">
                        <span>
                            {ngTotal} jenis NG &bull; Halaman {ngPage}
                        </span>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                aria-label="Halaman NG sebelumnya"
                                className={buttonClass}
                                disabled={ngPage === 1 || loading}
                                onClick={() => setNgPage(ngPage - 1)}
                            >
                                <ChevronLeft size={16} />
                            </button>
                            <button
                                type="button"
                                aria-label="Halaman NG berikutnya"
                                className={buttonClass}
                                disabled={ngPage * 20 >= ngTotal || loading}
                                onClick={() => setNgPage(ngPage + 1)}
                            >
                                <ChevronRight size={16} />
                            </button>
                        </div>
                    </div>
                </section>
            )}

            {/* Tab 3: Working Areas & Mapping */}
            {tab === 'areas' && (
                <section className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 md:p-5 space-y-4">
                    <div className="flex flex-wrap justify-between items-center gap-3">
                        <p className="text-xs text-slate-400">
                            Area kerja terhubung dengan batasan scope pada Manajemen Role serta penyaringan daftar part di Form Inspeksi.
                        </p>
                        <button
                            type="button"
                            className={`${buttonClass} bg-teal-600 text-white border-teal-500`}
                            onClick={() =>
                                setAreaModal({
                                    id: 0,
                                    code: '',
                                    name: '',
                                    area_type: 'internal',
                                    plant: 'KIIC',
                                    check_areas_text: '',
                                    part_scope_mode: 'mapped',
                                    sort_order: areas.length + 1,
                                    is_active: true,
                                })
                            }
                        >
                            <Plus size={16} /> Tambah Area Kerja
                        </button>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="text-slate-400 text-xs uppercase">
                                <tr>
                                    <th className="pb-3 pr-4">Nama Area Kerja</th>
                                    <th className="pb-3 pr-4">Kode &amp; Plant</th>
                                    <th className="pb-3 pr-4">Check Area Excel</th>
                                    <th className="pb-3 pr-4">Mode Part</th>
                                    <th className="pb-3 pr-4">Part Tertaut</th>
                                    <th className="pb-3 pr-4">Status</th>
                                    <th className="pb-3">Tindakan</th>
                                </tr>
                            </thead>
                            <tbody>
                                {areas.map((a) => (
                                    <tr key={a.id} className="border-t border-slate-800">
                                        <td className="py-3 pr-4 font-semibold text-white">
                                            {a.name}
                                            <span className="block text-[11px] text-slate-400 font-normal">
                                                {a.area_type === 'internal' ? 'Internal' : 'Eksternal / Supplier'}
                                            </span>
                                        </td>
                                        <td className="py-3 pr-4 font-mono text-xs">
                                            {a.code} ({a.plant})
                                        </td>
                                        <td className="py-3 pr-4 font-mono text-xs">
                                            {a.source_check_areas.length ? a.source_check_areas.join(', ') : '—'}
                                        </td>
                                        <td className="py-3 pr-4 text-xs">
                                            {a.part_scope_mode === 'all_active' ? 'Semua Part Aktif' : 'Sesuai Tautan'}
                                        </td>
                                        <td className="py-3 pr-4">{a.linked_parts_count || 0}</td>
                                        <td className="py-3 pr-4 text-xs">
                                            <span className={a.is_active ? 'text-teal-300' : 'text-amber-400'}>
                                                {a.is_active ? 'Aktif' : 'Nonaktif'}
                                            </span>
                                        </td>
                                        <td className="py-3">
                                            <div className="flex gap-2">
                                                <button
                                                    type="button"
                                                    title="Edit area kerja"
                                                    className={buttonClass}
                                                    onClick={() =>
                                                        setAreaModal({
                                                            id: a.id,
                                                            code: a.code,
                                                            name: a.name,
                                                            area_type: a.area_type,
                                                            plant: a.plant,
                                                            check_areas_text: a.source_check_areas.join(', '),
                                                            part_scope_mode: a.part_scope_mode,
                                                            sort_order: a.sort_order,
                                                            is_active: a.is_active,
                                                        })
                                                    }
                                                >
                                                    <Edit size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    title="Tautkan part otomatis ke area"
                                                    className={buttonClass}
                                                    onClick={() =>
                                                        setSyncModal({
                                                            area: a,
                                                            mode: a.source_check_areas.length ? 'check_area' : 'supplier',
                                                            keyword: a.name.replace(/^PT\.\s*/i, ''),
                                                        })
                                                    }
                                                >
                                                    <Link2 size={14} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}

            {/* Tab 4: Shifts, Inspection Types & Methods */}
            {tab === 'references' && (
                <div className="grid lg:grid-cols-3 gap-5">
                    <section className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 space-y-3">
                        <div className="flex justify-between items-center">
                            <h2 className="font-bold text-white">Shift Kerja</h2>
                            <button
                                type="button"
                                className={`${buttonClass} text-xs`}
                                onClick={() =>
                                    setRefModal({
                                        kind: 'shifts',
                                        id: 0,
                                        code: '',
                                        name: '',
                                        start_time: '07:30',
                                        end_time: '16:30',
                                        category: 'initial',
                                        sort_order: shifts.length + 1,
                                        is_active: true,
                                    })
                                }
                            >
                                <Plus size={14} /> Tambah
                            </button>
                        </div>
                        <div className="space-y-2">
                            {shifts.map((s) => (
                                <div key={s.id} className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 flex justify-between items-center">
                                    <div>
                                        <p className="text-sm font-semibold text-white">{s.name}</p>
                                        <p className="text-xs text-slate-400 font-mono">
                                            {s.code} &bull; {s.start_time || '-'}–{s.end_time || '-'} &bull;{' '}
                                            <span className={s.is_active ? 'text-teal-400' : 'text-amber-400'}>
                                                {s.is_active ? 'Aktif' : 'Nonaktif'}
                                            </span>
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        className={buttonClass}
                                        onClick={() =>
                                            setRefModal({
                                                kind: 'shifts',
                                                id: s.id,
                                                code: s.code,
                                                name: s.name,
                                                start_time: s.start_time || '',
                                                end_time: s.end_time || '',
                                                category: 'initial',
                                                sort_order: s.sort_order,
                                                is_active: s.is_active,
                                            })
                                        }
                                    >
                                        <Edit size={14} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </section>

                    <section className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 space-y-3">
                        <div className="flex justify-between items-center">
                            <h2 className="font-bold text-white">Jenis Inspeksi</h2>
                            <button
                                type="button"
                                className={`${buttonClass} text-xs`}
                                onClick={() =>
                                    setRefModal({
                                        kind: 'inspection-types',
                                        id: 0,
                                        code: '',
                                        name: '',
                                        start_time: '',
                                        end_time: '',
                                        category: 'initial',
                                        sort_order: types.length + 1,
                                        is_active: true,
                                    })
                                }
                            >
                                <Plus size={14} /> Tambah
                            </button>
                        </div>
                        <div className="space-y-2">
                            {types.map((t) => (
                                <div key={t.id} className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 flex justify-between items-center">
                                    <div>
                                        <p className="text-sm font-semibold text-white">{t.name}</p>
                                        <p className="text-xs text-slate-400 font-mono">
                                            {t.code} &bull; {t.category} &bull;{' '}
                                            <span className={t.is_active ? 'text-teal-400' : 'text-amber-400'}>
                                                {t.is_active ? 'Aktif' : 'Nonaktif'}
                                            </span>
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        className={buttonClass}
                                        onClick={() =>
                                            setRefModal({
                                                kind: 'inspection-types',
                                                id: t.id,
                                                code: t.code,
                                                name: t.name,
                                                start_time: '',
                                                end_time: '',
                                                category: t.category,
                                                sort_order: t.sort_order,
                                                is_active: t.is_active,
                                            })
                                        }
                                    >
                                        <Edit size={14} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </section>

                    <section className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 space-y-3">
                        <div className="flex justify-between items-center">
                            <h2 className="font-bold text-white">Metode Pemeriksaan</h2>
                            <button
                                type="button"
                                className={`${buttonClass} text-xs`}
                                onClick={() =>
                                    setRefModal({
                                        kind: 'methods',
                                        id: 0,
                                        code: '',
                                        name: '',
                                        start_time: '',
                                        end_time: '',
                                        category: 'initial',
                                        sort_order: methods.length + 1,
                                        is_active: true,
                                    })
                                }
                            >
                                <Plus size={14} /> Tambah
                            </button>
                        </div>
                        <div className="space-y-2">
                            {methods.map((m) => (
                                <div key={m.id} className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 flex justify-between items-center">
                                    <div>
                                        <p className="text-sm font-semibold text-white">{m.name}</p>
                                        <p className="text-xs text-slate-400 font-mono">
                                            {m.code} &bull;{' '}
                                            <span className={m.is_active ? 'text-teal-400' : 'text-amber-400'}>
                                                {m.is_active ? 'Aktif' : 'Nonaktif'}
                                            </span>
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        className={buttonClass}
                                        onClick={() =>
                                            setRefModal({
                                                kind: 'methods',
                                                id: m.id,
                                                code: m.code,
                                                name: m.name,
                                                start_time: '',
                                                end_time: '',
                                                category: 'initial',
                                                sort_order: m.sort_order,
                                                is_active: m.is_active,
                                            })
                                        }
                                    >
                                        <Edit size={14} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </section>
                </div>
            )}

            {/* Modal Add/Edit Part */}
            {partModal && (
                <div ref={partModalRef} tabIndex={-1} role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/80 p-4 flex items-start justify-center overflow-y-auto">
                    <form onSubmit={savePart} className="w-full max-w-2xl rounded-2xl bg-[#0f172a] border border-slate-700 p-6 space-y-4 my-4">
                        <h2 className="text-lg font-bold text-white">{partModal.id ? 'Edit Part Master' : 'Tambah Part Master'}</h2>
                        {error && (
                            <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/30 p-3 text-rose-300 text-xs">
                                {error}
                            </div>
                        )}
                        <div className="grid sm:grid-cols-2 gap-3">
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Part Number *</span>
                                <input className={inputClass} required value={partModal.part_number} onChange={(e) => setPartModal({ ...partModal, part_number: e.target.value })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Check Area Code *</span>
                                <input className={inputClass} required value={partModal.check_area_code} onChange={(e) => setPartModal({ ...partModal, check_area_code: e.target.value.toUpperCase() })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300 sm:col-span-2">
                                <span>Material Description (Part Name)</span>
                                <input className={inputClass} value={partModal.material_description} onChange={(e) => setPartModal({ ...partModal, material_description: e.target.value })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Model</span>
                                <input className={inputClass} value={partModal.model} onChange={(e) => setPartModal({ ...partModal, model: e.target.value })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Product Type / Status Part</span>
                                <input className={inputClass} value={partModal.product_type} onChange={(e) => setPartModal({ ...partModal, product_type: e.target.value })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Manufactured By</span>
                                <input className={inputClass} value={partModal.manufactured_by} onChange={(e) => setPartModal({ ...partModal, manufactured_by: e.target.value })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Customer</span>
                                <input className={inputClass} value={partModal.customer} onChange={(e) => setPartModal({ ...partModal, customer: e.target.value })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Supplier Name</span>
                                <input className={inputClass} value={partModal.supplier_name} onChange={(e) => setPartModal({ ...partModal, supplier_name: e.target.value })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Delivery By</span>
                                <input className={inputClass} value={partModal.delivery_by} onChange={(e) => setPartModal({ ...partModal, delivery_by: e.target.value })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300 sm:col-span-2">
                                <span>Unique Code (opsional, diisi otomatis jika kosong)</span>
                                <input className={inputClass} value={partModal.unique_code} onChange={(e) => setPartModal({ ...partModal, unique_code: e.target.value })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300 sm:col-span-2">
                                <span>Alias Barcode Scanner (pisahkan dengan koma)</span>
                                <input className={inputClass} value={partModal.barcode_aliases_text} onChange={(e) => setPartModal({ ...partModal, barcode_aliases_text: e.target.value })} />
                            </label>
                        </div>
                        <div className="space-y-2">
                            <p className="text-xs font-semibold text-slate-300">Tampilkan Part di Area Kerja:</p>
                            <div className="grid sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto p-3 rounded-xl bg-slate-900 border border-slate-800">
                                {areas.map((a) => (
                                    <label key={a.id} className="flex items-center gap-2 text-xs text-slate-200">
                                        <input
                                            type="checkbox"
                                            className="accent-teal-500"
                                            checked={partModal.working_area_ids.includes(a.id)}
                                            onChange={() =>
                                                setPartModal({
                                                    ...partModal,
                                                    working_area_ids: partModal.working_area_ids.includes(a.id)
                                                        ? partModal.working_area_ids.filter((id) => id !== a.id)
                                                        : [...partModal.working_area_ids, a.id],
                                                })
                                            }
                                        />
                                        {a.name}
                                    </label>
                                ))}
                            </div>
                        </div>
                        <label className="flex items-center gap-2 text-xs text-slate-200">
                            <input
                                type="checkbox"
                                className="accent-teal-500"
                                checked={partModal.is_active}
                                onChange={(e) => setPartModal({ ...partModal, is_active: e.target.checked })}
                            />
                            Part aktif (muncul di Form Inspeksi)
                        </label>
                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                            <button type="button" disabled={saving} className={buttonClass} onClick={() => setPartModal(null)}>
                                Batal
                            </button>
                            <button type="submit" disabled={saving} className={`${buttonClass} bg-teal-600 text-white border-teal-500`}>
                                {saving ? 'Menyimpan...' : 'Simpan'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Modal Add/Edit NG Type */}
            {ngModal && (
                <div ref={ngModalRef} tabIndex={-1} role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/80 p-4 flex items-center justify-center">
                    <form onSubmit={saveNgType} className="w-full max-w-md rounded-2xl bg-[#0f172a] border border-slate-700 p-6 space-y-4">
                        <h2 className="text-lg font-bold text-white">{ngModal.id ? 'Edit Jenis NG' : 'Tambah Jenis NG'}</h2>
                        {error && (
                            <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/30 p-3 text-rose-300 text-xs">
                                {error}
                            </div>
                        )}
                        <label className="block text-xs space-y-1 text-slate-300">
                            <span>Nama Jenis NG *</span>
                            <input className={inputClass} required value={ngModal.name} onChange={(e) => setNgModal({ ...ngModal, name: e.target.value })} />
                        </label>
                        <label className="block text-xs space-y-1 text-slate-300">
                            <span>Kode (opsional saat tambah)</span>
                            <input className={inputClass} value={ngModal.code} onChange={(e) => setNgModal({ ...ngModal, code: e.target.value.toUpperCase() })} />
                        </label>
                        <label className="block text-xs space-y-1 text-slate-300">
                            <span>Grup NG</span>
                            <input className={inputClass} value={ngModal.ng_group} onChange={(e) => setNgModal({ ...ngModal, ng_group: e.target.value })} />
                        </label>
                        <label className="flex items-center gap-2 text-xs text-slate-200">
                            <input
                                type="checkbox"
                                className="accent-teal-500"
                                checked={ngModal.is_active}
                                onChange={(e) => setNgModal({ ...ngModal, is_active: e.target.checked })}
                            />
                            Jenis NG aktif
                        </label>
                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                            <button type="button" disabled={saving} className={buttonClass} onClick={() => setNgModal(null)}>
                                Batal
                            </button>
                            <button type="submit" disabled={saving} className={`${buttonClass} bg-teal-600 text-white border-teal-500`}>
                                {saving ? 'Menyimpan...' : 'Simpan'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Modal Add/Edit Working Area */}
            {areaModal && (
                <div ref={areaModalRef} tabIndex={-1} role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/80 p-4 flex items-center justify-center">
                    <form onSubmit={saveArea} className="w-full max-w-lg rounded-2xl bg-[#0f172a] border border-slate-700 p-6 space-y-4">
                        <h2 className="text-lg font-bold text-white">{areaModal.id ? 'Edit Area Kerja' : 'Tambah Area Kerja'}</h2>
                        {error && (
                            <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/30 p-3 text-rose-300 text-xs">
                                {error}
                            </div>
                        )}
                        <div className="grid sm:grid-cols-2 gap-3">
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Kode Area *</span>
                                <input className={inputClass} required value={areaModal.code} onChange={(e) => setAreaModal({ ...areaModal, code: e.target.value.toUpperCase() })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Plant *</span>
                                <input className={inputClass} required value={areaModal.plant} onChange={(e) => setAreaModal({ ...areaModal, plant: e.target.value.toUpperCase() })} />
                            </label>
                        </div>
                        <label className="block text-xs space-y-1 text-slate-300">
                            <span>Nama Area Kerja *</span>
                            <input className={inputClass} required value={areaModal.name} onChange={(e) => setAreaModal({ ...areaModal, name: e.target.value })} />
                        </label>
                        <div className="grid sm:grid-cols-2 gap-3">
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Tipe Area</span>
                                <select className={inputClass} value={areaModal.area_type} onChange={(e) => setAreaModal({ ...areaModal, area_type: e.target.value as 'internal' | 'external' })}>
                                    <option value="internal">Internal</option>
                                    <option value="external">Eksternal / Supplier</option>
                                </select>
                            </label>
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Mode Daftar Part</span>
                                <select className={inputClass} value={areaModal.part_scope_mode} onChange={(e) => setAreaModal({ ...areaModal, part_scope_mode: e.target.value as 'mapped' | 'all_active' })}>
                                    <option value="mapped">Hanya Part Tertaut</option>
                                    <option value="all_active">Semua Part Aktif</option>
                                </select>
                            </label>
                        </div>
                        <label className="block text-xs space-y-1 text-slate-300">
                            <span>Kode CHECK AREA Excel terkait (pisahkan koma, mis. AS1, AS2)</span>
                            <input className={inputClass} value={areaModal.check_areas_text} onChange={(e) => setAreaModal({ ...areaModal, check_areas_text: e.target.value })} />
                        </label>
                        <label className="flex items-center gap-2 text-xs text-slate-200">
                            <input
                                type="checkbox"
                                className="accent-teal-500"
                                checked={areaModal.is_active}
                                onChange={(e) => setAreaModal({ ...areaModal, is_active: e.target.checked })}
                            />
                            Area kerja aktif
                        </label>
                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                            <button type="button" disabled={saving} className={buttonClass} onClick={() => setAreaModal(null)}>
                                Batal
                            </button>
                            <button type="submit" disabled={saving} className={`${buttonClass} bg-teal-600 text-white border-teal-500`}>
                                {saving ? 'Menyimpan...' : 'Simpan'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Modal Sync Parts to Area */}
            {syncModal && (
                <div ref={syncModalRef} tabIndex={-1} role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/80 p-4 flex items-center justify-center">
                    <form onSubmit={runSyncAreaParts} className="w-full max-w-md rounded-2xl bg-[#0f172a] border border-slate-700 p-6 space-y-4">
                        <h2 className="text-lg font-bold text-white">Tautkan Part ke {syncModal.area.name}</h2>
                        {error && (
                            <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/30 p-3 text-rose-300 text-xs">
                                {error}
                            </div>
                        )}
                        <label className="block text-xs space-y-1 text-slate-300">
                            <span>Dasar Pencocokan</span>
                            <select
                                className={inputClass}
                                value={syncModal.mode}
                                onChange={(e) => setSyncModal({ ...syncModal, mode: e.target.value as 'check_area' | 'supplier' | 'customer' })}
                            >
                                <option value="check_area">Kode Check Area ({syncModal.area.source_check_areas.join(', ') || 'kosong'})</option>
                                <option value="supplier">Supplier Name / Manufactured By</option>
                                <option value="customer">Customer</option>
                            </select>
                        </label>
                        {syncModal.mode !== 'check_area' && (
                            <label className="block text-xs space-y-1 text-slate-300">
                                <span>Kata Kunci Pencocokan *</span>
                                <input
                                    className={inputClass}
                                    required
                                    value={syncModal.keyword}
                                    onChange={(e) => setSyncModal({ ...syncModal, keyword: e.target.value })}
                                />
                            </label>
                        )}
                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                            <button type="button" disabled={saving} className={buttonClass} onClick={() => setSyncModal(null)}>
                                Batal
                            </button>
                            <button type="submit" disabled={saving} className={`${buttonClass} bg-teal-600 text-white border-teal-500`}>
                                {saving ? 'Menautkan...' : 'Tautkan Part'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Modal References (Shift / Inspection Type / Method) */}
            {refModal && (
                <div ref={refModalRef} tabIndex={-1} role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/80 p-4 flex items-center justify-center">
                    <form onSubmit={saveRef} className="w-full max-w-md rounded-2xl bg-[#0f172a] border border-slate-700 p-6 space-y-4">
                        <h2 className="text-lg font-bold text-white">
                            {refModal.id ? 'Edit Referensi' : 'Tambah Referensi'}
                        </h2>
                        {error && (
                            <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/30 p-3 text-rose-300 text-xs">
                                {error}
                            </div>
                        )}
                        <label className="block text-xs space-y-1 text-slate-300">
                            <span>Kode *</span>
                            <input className={inputClass} required value={refModal.code} onChange={(e) => setRefModal({ ...refModal, code: e.target.value.toUpperCase() })} />
                        </label>
                        <label className="block text-xs space-y-1 text-slate-300">
                            <span>Nama *</span>
                            <input className={inputClass} required value={refModal.name} onChange={(e) => setRefModal({ ...refModal, name: e.target.value })} />
                        </label>
                        {refModal.kind === 'shifts' && (
                            <div className="grid grid-cols-2 gap-3">
                                <label className="text-xs space-y-1 text-slate-300">
                                    <span>Jam Mulai</span>
                                    <input className={inputClass} value={refModal.start_time} onChange={(e) => setRefModal({ ...refModal, start_time: e.target.value })} />
                                </label>
                                <label className="text-xs space-y-1 text-slate-300">
                                    <span>Jam Selesai</span>
                                    <input className={inputClass} value={refModal.end_time} onChange={(e) => setRefModal({ ...refModal, end_time: e.target.value })} />
                                </label>
                            </div>
                        )}
                        {refModal.kind === 'inspection-types' && (
                            <label className="block text-xs space-y-1 text-slate-300">
                                <span>Kategori</span>
                                <select className={inputClass} value={refModal.category} onChange={(e) => setRefModal({ ...refModal, category: e.target.value as 'initial' | 'recheck' })}>
                                    <option value="initial">Initial Check</option>
                                    <option value="recheck">Re-Check</option>
                                </select>
                            </label>
                        )}
                        <label className="flex items-center gap-2 text-xs text-slate-200">
                            <input
                                type="checkbox"
                                className="accent-teal-500"
                                checked={refModal.is_active}
                                onChange={(e) => setRefModal({ ...refModal, is_active: e.target.checked })}
                            />
                            Status aktif
                        </label>
                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                            <button type="button" disabled={saving} className={buttonClass} onClick={() => setRefModal(null)}>
                                Batal
                            </button>
                            <button type="submit" disabled={saving} className={`${buttonClass} bg-teal-600 text-white border-teal-500`}>
                                {saving ? 'Menyimpan...' : 'Simpan'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {importTarget && (
                <MasterImportModal
                    defaultTarget={importTarget}
                    onClose={() => setImportTarget(null)}
                    onImported={(importedTarget) => {
                        setTab(importedTarget);
                        void refreshActive();
                    }}
                />
            )}
        </div>
    );
};
