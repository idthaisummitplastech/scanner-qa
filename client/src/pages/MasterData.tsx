import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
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
    Layers,
    DoorOpen,
    Copy,
    Printer,
    QrCode,
    Trash2,
    CheckCircle2,
    GitBranch,
    X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../utils/api';
import { toFriendlyErrorMessage } from '../utils/friendlyError';
import { hapticTap } from '../utils/haptics';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { MasterImportModal } from '../components/MasterImportModal';
import { DropdownMenu } from '../components/DropdownMenu';
import { MasterLinkPicker, LinkOptionItem } from '../components/MasterLinkPicker';
import { AreaPartLinkModal } from '../components/AreaPartLinkModal';
import { QrBarcodeScannerModal } from '../components/QrBarcodeScannerModal';
import { ProcessFlowBuilder } from '../components/ProcessFlowBuilder';
import { SearchableSelect } from '../components/SearchableSelect';
import { DetailCardsSkeleton, TableRowsSkeleton } from '../components/Skeleton';

type TabKey = 'parts' | 'subparts' | 'ng_types' | 'qgates' | 'areas' | 'flow_chain' | 'references';
type PlantCode = 'KIIC' | 'GIIC';

interface WorkingArea {
    id: number;
    code: string;
    name: string;
    area_type: 'internal' | 'external';
    plant: string;
    site_plant?: PlantCode;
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

interface LinkedPartBrief {
    id: number;
    part_number: string;
    check_area_code?: string;
    material_description?: string;
    model?: string;
    plant?: string;
}

interface NgTypeItem {
    id: number;
    code: string;
    name: string;
    ng_group: string;
    plant?: 'ALL' | PlantCode;
    part_variant_ids?: number[];
    parts?: LinkedPartBrief[];
    part_variants?: LinkedPartBrief[];
    is_active: boolean;
    sort_order: number;
}

interface QGateItem {
    id: number;
    code: string;
    name: string;
    plant: PlantCode;
    working_area_id?: number | null;
    working_area_name?: string | null;
    is_active: boolean;
    sort_order: number;
}

interface SubpartItem {
    id: number;
    code: string;
    name: string;
    plant: PlantCode;
    part_variant_ids?: number[];
    parts?: LinkedPartBrief[];
    part_variants?: LinkedPartBrief[];
    is_active: boolean;
    sort_order: number;
}

interface PartItem {
    id: number;
    plant?: PlantCode;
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
    subpart_ids?: number[];
    subparts?: { id: number; code: string; name: string }[];
    ng_type_ids?: number[];
}

const inputClass =
    'w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-teal-500';
const buttonClass =
    'inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-700 text-sm hover:border-teal-500 disabled:opacity-40 disabled:cursor-not-allowed';

export const MasterData: React.FC<{ forcedPlant?: PlantCode }> = ({ forcedPlant }) => {
    const [plant, setPlant] = useState<PlantCode>(forcedPlant || 'KIIC');
    const [tab, setTab] = useState<TabKey>('parts');
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [copiedSwitchPlant, setCopiedSwitchPlant] = useState<PlantCode | null>(null);
    const [blockedAlertsTitle, setBlockedAlertsTitle] = useState('Data Tidak Dihapus (Terlindungi Validasi)');
    const [blockedAlerts, setBlockedAlerts] = useState<Array<{ id: number; label: string; reason: string }>>([]);
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [deleteConfirm, setDeleteConfirm] = useState<{
        entity: 'parts' | 'subparts' | 'ng-types' | 'qgates' | 'areas';
        entityLabel: string;
        ids: number[];
        summaryLabel: string;
    } | null>(null);
    const [copyConfirm, setCopyConfirm] = useState<{
        entity: 'parts' | 'subparts' | 'ng_types' | 'qgates';
        entityLabel: string;
        ids: number[];
        targetPlant: PlantCode;
        summaryLabel: string;
    } | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [copying, setCopying] = useState(false);
    const [importTarget, setImportTarget] = useState<'parts' | 'ng_types' | null>(null);
    const otherPlant: PlantCode = plant === 'KIIC' ? 'GIIC' : 'KIIC';

    const toggleSelectId = (id: number) => {
        setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };

    const toggleSelectAll = (visibleIds: number[]) => {
        const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
        if (allSelected) {
            setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
        } else {
            setSelectedIds((prev) => [...new Set([...prev, ...visibleIds])]);
        }
    };

    const executeConfirmedDelete = async () => {
        if (!deleteConfirm || deleting) return;
        setDeleting(true);
        setError('');
        setNotice('');
        setCopiedSwitchPlant(null);
        setBlockedAlerts([]);
        setBlockedAlertsTitle('Data Tidak Dihapus (Terlindungi Validasi)');
        try {
            if (deleteConfirm.ids.length === 1) {
                const res = await apiRequest<{ message?: string }>(
                    `/master/${deleteConfirm.entity}/${deleteConfirm.ids[0]}`,
                    { method: 'DELETE' }
                );
                setNotice(res.message || `${deleteConfirm.entityLabel} berhasil dihapus permanen.`);
            } else {
                const res = await apiRequest<{
                    message?: string;
                    deleted_count: number;
                    blocked_count: number;
                    blocked: Array<{ id: number; label: string; reason: string }>;
                }>(`/master/${deleteConfirm.entity}/bulk-delete`, {
                    method: 'POST',
                    body: JSON.stringify({ ids: deleteConfirm.ids }),
                });
                if (res.deleted_count > 0) {
                    setNotice(res.message || `${res.deleted_count} data berhasil dihapus permanen.`);
                }
                if (res.blocked && res.blocked.length > 0) {
                    setBlockedAlerts(res.blocked);
                    if (res.deleted_count === 0) {
                        setError(
                            `${res.blocked.length} data yang dipilih tidak dapat dihapus karena masih digunakan pada riwayat inspeksi / tautan aktif.`
                        );
                    }
                }
            }
            setSelectedIds([]);
            setDeleteConfirm(null);
            await refreshActive();
            if (deleteConfirm.entity === 'areas' || deleteConfirm.entity === 'qgates' || deleteConfirm.entity === 'subparts') {
                await loadAreasAndRefs();
            }
        } catch (err) {
            setError(toFriendlyErrorMessage(err, 'Gagal menghapus data master.'));
            setDeleteConfirm(null);
        } finally {
            setDeleting(false);
        }
    };

    const executeConfirmedCopy = async () => {
        if (!copyConfirm || copying) return;
        setCopying(true);
        setError('');
        setNotice('');
        setCopiedSwitchPlant(null);
        setBlockedAlerts([]);
        try {
            const res = await apiRequest<{
                message?: string;
                copied_count: number;
                skipped_count: number;
                skipped: Array<{ id: number; label: string; reason: string }>;
            }>('/master/copy-to-plant', {
                method: 'POST',
                body: JSON.stringify({
                    entity: copyConfirm.entity,
                    ids: copyConfirm.ids,
                    target_plant: copyConfirm.targetPlant,
                }),
            });
            if (res.copied_count > 0) {
                setNotice(
                    res.message ||
                        `${res.copied_count} ${copyConfirm.entityLabel} berhasil disalin ke ${copyConfirm.targetPlant}.`
                );
                if (!forcedPlant) {
                    setCopiedSwitchPlant(copyConfirm.targetPlant);
                }
            }
            if (res.skipped && res.skipped.length > 0) {
                setBlockedAlertsTitle(`Data Dilewati Saat Salin ke ${copyConfirm.targetPlant}`);
                setBlockedAlerts(res.skipped);
                if (res.copied_count === 0) {
                    setError(
                        res.message ||
                            `Semua ${copyConfirm.entityLabel} yang dipilih sudah terdaftar di ${copyConfirm.targetPlant}.`
                    );
                }
            }
            setSelectedIds([]);
            setCopyConfirm(null);
            await refreshActive();
            if (copyConfirm.entity === 'qgates' || copyConfirm.entity === 'subparts' || copyConfirm.entity === 'ng_types') {
                await loadAreasAndRefs();
            }
        } catch (err) {
            setError(toFriendlyErrorMessage(err, 'Gagal menyalin data master ke plant lain.'));
            setCopyConfirm(null);
        } finally {
            setCopying(false);
        }
    };

    // Reference lists
    const [areas, setAreas] = useState<WorkingArea[]>([]);
    const [shifts, setShifts] = useState<ShiftItem[]>([]);
    const [types, setTypes] = useState<InspectionTypeItem[]>([]);
    const [methods, setMethods] = useState<MethodItem[]>([]);
    const [qgates, setQgates] = useState<QGateItem[]>([]);
    const [subparts, setSubparts] = useState<SubpartItem[]>([]);
    const [allNgTypes, setAllNgTypes] = useState<NgTypeItem[]>([]);
    const [subpartSearch, setSubpartSearch] = useState('');
    const [partScanModalOpen, setPartScanModalOpen] = useState(false);
    const [areaLinkModal, setAreaLinkModal] = useState<WorkingArea | null>(null);

    // Parts state
    const [parts, setParts] = useState<PartItem[]>([]);
    const [partTotal, setPartTotal] = useState(0);
    const [partPage, setPartPage] = useState(1);
    const [partSearch, setPartSearch] = useState('');
    const [partCheckArea, setPartCheckArea] = useState('');
    const [partModelFilter, setPartModelFilter] = useState('');
    const [partAreaFilter, setPartAreaFilter] = useState('');
    const [partActiveFilter, setPartActiveFilter] = useState('');
    const [checkAreas, setCheckAreas] = useState<string[]>([]);
    const [partModels, setPartModels] = useState<string[]>([]);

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
        plant: PlantCode;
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
        subpart_ids: number[];
        ng_type_ids: number[];
        is_active: boolean;
    } | null>(null);

    const [ngModal, setNgModal] = useState<{
        id: number;
        code: string;
        name: string;
        ng_group: string;
        plant: 'ALL' | PlantCode;
        part_variant_ids: number[];
        initial_parts: LinkOptionItem[];
        sort_order: number;
        is_active: boolean;
    } | null>(null);

    const [qgateModal, setQgateModal] = useState<{
        id: number;
        code: string;
        name: string;
        plant: PlantCode;
        working_area_id: string;
        sort_order: number;
        is_active: boolean;
    } | null>(null);

    const [subpartModal, setSubpartModal] = useState<{
        id: number;
        code: string;
        name: string;
        plant: PlantCode;
        part_variant_ids: number[];
        initial_parts: LinkOptionItem[];
        sort_order: number;
        is_active: boolean;
    } | null>(null);

    const [areaModal, setAreaModal] = useState<{
        id: number;
        code: string;
        name: string;
        area_type: 'internal' | 'external';
        plant: string;
        site_plant: PlantCode;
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
    const qgateModalRef = useRef<HTMLDivElement>(null);
    const subpartModalRef = useRef<HTMLDivElement>(null);
    const areaModalRef = useRef<HTMLDivElement>(null);
    const syncModalRef = useRef<HTMLDivElement>(null);
    const refModalRef = useRef<HTMLDivElement>(null);

    useDialogFocus(partModalRef, () => setPartModal(null), saving, Boolean(partModal));
    useDialogFocus(ngModalRef, () => setNgModal(null), saving, Boolean(ngModal));
    useDialogFocus(qgateModalRef, () => setQgateModal(null), saving, Boolean(qgateModal));
    useDialogFocus(subpartModalRef, () => setSubpartModal(null), saving, Boolean(subpartModal));
    useDialogFocus(areaModalRef, () => setAreaModal(null), saving, Boolean(areaModal));
    useDialogFocus(syncModalRef, () => setSyncModal(null), saving, Boolean(syncModal));
    useDialogFocus(refModalRef, () => setRefModal(null), saving, Boolean(refModal));

    const anyModalOpen = Boolean(partModal || ngModal || qgateModal || subpartModal || areaModal || syncModal || refModal);
    useEffect(() => {
        if (anyModalOpen) setError('');
    }, [anyModalOpen]);

    useEffect(() => {
        if (forcedPlant && forcedPlant !== plant) {
            setPlant(forcedPlant);
            setPartPage(1);
            setNgPage(1);
            setPartAreaFilter('');
            setPartModelFilter('');
            setPartCheckArea('');
        }
    }, [forcedPlant, plant]);

    const loadAreasAndRefs = useCallback(async () => {
        const [aRes, sRes, tRes, mRes, qRes, spRes, ngAllRes] = await Promise.all([
            apiRequest<{ items: WorkingArea[] }>('/master/areas'),
            apiRequest<{ items: ShiftItem[] }>('/master/shifts'),
            apiRequest<{ items: InspectionTypeItem[] }>('/master/inspection-types'),
            apiRequest<{ items: MethodItem[] }>('/master/methods'),
            apiRequest<{ items: QGateItem[] }>(`/master/qgates?plant=${plant}`),
            apiRequest<{ items: SubpartItem[] }>(`/master/subparts?plant=${plant}&limit=100`),
            apiRequest<{ items: NgTypeItem[] }>(`/master/ng-types?plant=${plant}&limit=100&active=true`),
        ]);
        const scopedAreas = (aRes.items || []).filter(
            (a) =>
                a.area_type === 'external' ||
                (a.site_plant as string) === 'CUSTOMER' ||
                (a.site_plant || a.plant) === plant
        );
        setAreas(scopedAreas);
        setShifts(sRes.items);
        setTypes(tRes.items);
        setMethods(mRes.items);
        setQgates(qRes.items || []);
        setSubparts(spRes.items || []);
        setAllNgTypes(ngAllRes.items || []);
    }, [plant]);

    const loadParts = useCallback(async () => {
        const qs = new URLSearchParams({ page: String(partPage), plant });
        if (partSearch.trim()) qs.set('search', partSearch.trim());
        if (partCheckArea) qs.set('check_area', partCheckArea);
        if (partModelFilter) qs.set('model', partModelFilter);
        if (partAreaFilter) qs.set('working_area_id', partAreaFilter);
        if (partActiveFilter) qs.set('active', partActiveFilter);
        const res = await apiRequest<{
            items: PartItem[];
            check_areas: string[];
            models?: string[];
            total: number;
        }>(`/master/parts?${qs.toString()}`);
        setParts(res.items);
        setPartTotal(res.total);
        setCheckAreas(res.check_areas);
        setPartModels(res.models || []);
    }, [plant, partPage, partSearch, partCheckArea, partModelFilter, partAreaFilter, partActiveFilter]);

    const loadNgTypes = useCallback(async () => {
        const qs = new URLSearchParams({ page: String(ngPage), plant });
        if (ngSearch.trim()) qs.set('search', ngSearch.trim());
        if (ngGroupFilter) qs.set('group', ngGroupFilter);
        const res = await apiRequest<{ items: NgTypeItem[]; groups: string[]; total: number }>(
            `/master/ng-types?${qs.toString()}`
        );
        setNgTypes(res.items);
        setNgTotal(res.total);
        setNgGroups(res.groups);
    }, [plant, ngPage, ngSearch, ngGroupFilter]);

    const refreshActive = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            await loadAreasAndRefs();
            if (tab === 'parts') await loadParts();
            if (tab === 'ng_types') await loadNgTypes();
        } catch (e: unknown) {
            setError(toFriendlyErrorMessage(e, 'Gagal memuat data master.'));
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
                plant: p.plant || plant,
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
                subpart_ids: p.subpart_ids || [],
                ng_type_ids: p.ng_type_ids || [],
                is_active: p.is_active,
            });
        } catch (e: unknown) {
            setError(toFriendlyErrorMessage(e, 'Gagal memuat detail part.'));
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
                plant: partModal.plant,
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
                subpart_ids: partModal.subpart_ids,
                ng_type_ids: partModal.ng_type_ids,
                is_active: partModal.is_active,
            };
            await apiRequest(`/master/parts${partModal.id ? `/${partModal.id}` : ''}`, {
                method: partModal.id ? 'PUT' : 'POST',
                body: JSON.stringify(payload),
            });
            setNotice(
                `${partModal.id ? 'Part master diperbarui.' : 'Part master ditambahkan.'} Folder video ${partModal.part_number} (${partModal.plant}) siap digunakan.`
            );
            setPartModal(null);
            await refreshActive();
        } catch (e: unknown) {
            setError(toFriendlyErrorMessage(e, 'Gagal menyimpan data part.'));
        } finally {
            setSaving(false);
        }
    };

    const saveQGate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!qgateModal || saving) return;
        setSaving(true);
        setError('');
        setNotice('');
        try {
            await apiRequest(`/master/qgates${qgateModal.id ? `/${qgateModal.id}` : ''}`, {
                method: qgateModal.id ? 'PUT' : 'POST',
                body: JSON.stringify({
                    code: qgateModal.code,
                    name: qgateModal.name,
                    plant: qgateModal.plant,
                    working_area_id: qgateModal.working_area_id ? Number(qgateModal.working_area_id) : null,
                    sort_order: qgateModal.sort_order,
                    is_active: qgateModal.is_active,
                }),
            });
            setNotice(qgateModal.id ? 'Location diperbarui.' : 'Location ditambahkan.');
            setQgateModal(null);
            await refreshActive();
        } catch (e: unknown) {
            setError(toFriendlyErrorMessage(e, 'Gagal menyimpan data Location.'));
        } finally {
            setSaving(false);
        }
    };

    const saveSubpart = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!subpartModal || saving) return;
        setSaving(true);
        setError('');
        setNotice('');
        try {
            await apiRequest(`/master/subparts${subpartModal.id ? `/${subpartModal.id}` : ''}`, {
                method: subpartModal.id ? 'PUT' : 'POST',
                body: JSON.stringify({
                    code: subpartModal.code,
                    name: subpartModal.name,
                    plant: subpartModal.plant,
                    part_variant_ids: subpartModal.part_variant_ids,
                    sort_order: subpartModal.sort_order,
                    is_active: subpartModal.is_active,
                }),
            });
            setNotice(subpartModal.id ? 'Spesifik Part NG berhasil diperbarui.' : 'Spesifik Part NG berhasil ditambahkan.');
            setSubpartModal(null);
            await refreshActive();
        } catch (e: unknown) {
            setError(toFriendlyErrorMessage(e, 'Gagal menyimpan Spesifik Part NG.'));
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
                body: JSON.stringify({
                    code: ngModal.code,
                    name: ngModal.name,
                    ng_group: ngModal.ng_group,
                    plant: ngModal.plant,
                    part_variant_ids: ngModal.part_variant_ids,
                    sort_order: ngModal.sort_order,
                    is_active: ngModal.is_active,
                }),
            });
            setNotice(ngModal.id ? 'Jenis NG diperbarui.' : 'Jenis NG ditambahkan.');
            setNgModal(null);
            await refreshActive();
        } catch (e: unknown) {
            setError(toFriendlyErrorMessage(e, 'Gagal menyimpan Jenis NG.'));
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
                site_plant: areaModal.site_plant,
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
            setError(toFriendlyErrorMessage(e, 'Gagal menyimpan Area Kerja.'));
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
            setError(toFriendlyErrorMessage(e, 'Gagal menautkan part ke area kerja.'));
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
            setError(toFriendlyErrorMessage(e, 'Gagal menyimpan data referensi.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="px-3.5 sm:px-6 py-4 sm:py-6 max-w-7xl mx-auto space-y-5">
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                        Data Master Inspeksi &middot; {plant}
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                        Kelola part ({plant === 'KIIC' ? 'Karawang' : 'Cikarang'}), Spesifik Part NG, jenis NG, Location, dan area kerja. Part baru otomatis membuat folder di <span className="font-mono text-teal-600 dark:text-teal-400">/videos</span>.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!forcedPlant && (
                        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-xs font-semibold">
                            {(['KIIC', 'GIIC'] as const).map((p) => (
                                <button
                                    key={p}
                                    type="button"
                                    onClick={() => {
                                        setPlant(p);
                                        setPartPage(1);
                                        setNgPage(1);
                                        setPartAreaFilter('');
                                        setPartModelFilter('');
                                        setPartCheckArea('');
                                    }}
                                    className={`px-3 py-2 transition ${
                                        plant === p
                                            ? 'bg-teal-600 text-white'
                                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                                    }`}
                                >
                                    {p}
                                </button>
                            ))}
                        </div>
                    )}
                    <Link
                        to={`/barcodes/${plant.toLowerCase()}`}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition"
                    >
                        <Printer size={15} className="text-slate-500 dark:text-slate-400" />
                        <span>Cetak Barcode</span>
                    </Link>
                    <DropdownMenu
                        label={`Impor ${plant}`}
                        icon={<FileSpreadsheet size={15} className="text-slate-500 dark:text-slate-400" />}
                        items={[
                            {
                                id: 'import-parts',
                                label: `Impor Part Master (${plant})`,
                                description: 'Excel part & auto-buat folder video',
                                icon: <Package size={15} className="text-slate-400" />,
                                onClick: () => setImportTarget('parts'),
                            },
                            {
                                id: 'import-ng',
                                label: `Impor Jenis NG (${plant})`,
                                description: 'Daftar master NG & pengelompokan',
                                icon: <AlertTriangle size={15} className="text-slate-400" />,
                                onClick: () => setImportTarget('ng_types'),
                            },
                        ]}
                        menuWidthClass="w-60"
                    />
                    <button
                        type="button"
                        onClick={() => void refreshActive()}
                        title="Segarkan data"
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition"
                    >
                        <RefreshCw size={15} className={loading ? 'animate-spin text-teal-500' : ''} />
                    </button>
                </div>
            </header>

            {error && (
                <div
                    role="alert"
                    className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/35 p-3.5 text-rose-800 dark:text-rose-200 text-xs sm:text-sm flex items-start justify-between gap-3"
                >
                    <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                        <div>
                            <p className="font-semibold">Tindakan Belum Dapat Diproses</p>
                            <p className="mt-0.5 leading-relaxed">{error}</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setError('')}
                        aria-label="Tutup peringatan"
                        className="p-1 rounded-lg hover:bg-rose-200/50 dark:hover:bg-rose-900/50 shrink-0"
                    >
                        <X size={14} />
                    </button>
                </div>
            )}
            {notice && (
                <div
                    role="status"
                    className="rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/35 p-3.5 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm flex items-start justify-between gap-3"
                >
                    <div className="flex flex-wrap items-center gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>{notice}</span>
                        {copiedSwitchPlant && !forcedPlant && (
                            <button
                                type="button"
                                onClick={() => {
                                    setPlant(copiedSwitchPlant);
                                    setPartPage(1);
                                    setNgPage(1);
                                    setPartAreaFilter('');
                                    setPartModelFilter('');
                                    setPartCheckArea('');
                                    setCopiedSwitchPlant(null);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
                            >
                                Lihat di {copiedSwitchPlant}
                            </button>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            setNotice('');
                            setCopiedSwitchPlant(null);
                        }}
                        aria-label="Tutup informasi"
                        className="p-1 rounded-lg hover:bg-emerald-200/50 dark:hover:bg-emerald-900/50 shrink-0"
                    >
                        <X size={14} />
                    </button>
                </div>
            )}
            {blockedAlerts.length > 0 && (
                <div
                    role="alert"
                    className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/35 p-3.5 text-amber-900 dark:text-amber-200 text-xs space-y-2"
                >
                    <div className="flex items-center justify-between gap-2">
                        <span className="font-bold flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            {blockedAlerts.length} {blockedAlertsTitle}
                        </span>
                        <button
                            type="button"
                            onClick={() => setBlockedAlerts([])}
                            className="p-1 rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-900/50"
                        >
                            <X size={14} />
                        </button>
                    </div>
                    <ul className="space-y-1 pl-5 list-disc">
                        {blockedAlerts.map((b) => (
                            <li key={b.id}>
                                <strong>{b.label}</strong>: {b.reason}
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {/* Clean Horizontally Scrollable Underline Tabs */}
            <nav
                aria-label="Kategori data master"
                className="flex items-center gap-4 sm:gap-5 border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:mx-0 sm:px-0"
            >
                {([
                    ['parts', 'Part Master', Package],
                    ['subparts', 'Spesifik Part NG', Layers],
                    ['ng_types', 'Jenis NG', AlertTriangle],
                    ['qgates', 'Location', DoorOpen],
                    ['areas', 'Area Kerja', MapPin],
                    ['flow_chain', 'Alur Q-Gate (Chain)', GitBranch],
                    ['references', 'Referensi', Sliders],
                ] as const).map(([key, label, Icon]) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => {
                            hapticTap();
                            setTab(key);
                            setSelectedIds([]);
                            setBlockedAlerts([]);
                        }}
                        className={`inline-flex items-center gap-1.5 pb-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors shrink-0 ${
                            tab === key
                                ? 'border-teal-600 dark:border-teal-400 text-teal-700 dark:text-teal-300'
                                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                    >
                        <Icon size={15} />
                        {label}
                    </button>
                ))}
            </nav>

            {/* Bulk Selection Action Bar */}
            {selectedIds.length > 0 && tab !== 'references' && tab !== 'flow_chain' && (
                <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {selectedIds.length} data terpilih untuk aksi massal
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setSelectedIds([])}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium"
                        >
                            Batal Pilih
                        </button>
                        {tab !== 'areas' && (
                            <button
                                type="button"
                                onClick={() => {
                                    const copyMap = {
                                        parts: { entity: 'parts' as const, label: 'Part Master' },
                                        subparts: { entity: 'subparts' as const, label: 'Spesifik Part NG' },
                                        ng_types: { entity: 'ng_types' as const, label: 'Jenis NG' },
                                        qgates: { entity: 'qgates' as const, label: 'Location' },
                                    }[tab];
                                    setCopyConfirm({
                                        entity: copyMap.entity,
                                        entityLabel: copyMap.label,
                                        ids: [...selectedIds],
                                        targetPlant: otherPlant,
                                        summaryLabel: `${selectedIds.length} data ${copyMap.label} terpilih`,
                                    });
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold transition"
                            >
                                <Copy size={14} />
                                Salin ke {otherPlant} ({selectedIds.length})
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                const map = {
                                    parts: { entity: 'parts' as const, label: 'Part Master' },
                                    subparts: { entity: 'subparts' as const, label: 'Spesifik Part NG' },
                                    ng_types: { entity: 'ng-types' as const, label: 'Jenis NG' },
                                    qgates: { entity: 'qgates' as const, label: 'Location' },
                                    areas: { entity: 'areas' as const, label: 'Area Kerja' },
                                }[tab];
                                setDeleteConfirm({
                                    entity: map.entity,
                                    entityLabel: map.label,
                                    ids: [...selectedIds],
                                    summaryLabel: `${selectedIds.length} data ${map.label} terpilih`,
                                });
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold transition"
                        >
                            <Trash2 size={14} />
                            Hapus Terpilih ({selectedIds.length})
                        </button>
                    </div>
                </div>
            )}

            {/* Tab 1: Part Master */}
            {tab === 'parts' && (
                <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3.5 sm:p-5 space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                                <input
                                    aria-label="Cari part master"
                                    placeholder="Cari Part Number, model, customer..."
                                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                                    value={partSearch}
                                    onChange={(e) => {
                                        setPartPage(1);
                                        setPartSearch(e.target.value);
                                    }}
                                />
                                <button
                                    type="button"
                                    title="Scan QR / Barcode untuk cari part"
                                    onClick={() => setPartScanModalOpen(true)}
                                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-teal-500 text-teal-600 dark:text-teal-400 shrink-0 transition"
                                >
                                    <QrCode size={15} />
                                </button>
                            </div>
                            <SearchableSelect
                                ariaLabel="Filter Model Part"
                                placeholder="Semua Model"
                                searchPlaceholder="Cari model..."
                                emptyText="Model tidak ditemukan."
                                clearable
                                value={partModelFilter}
                                options={partModels.map((m) => ({ value: m, label: m }))}
                                onChange={(val) => {
                                    setPartPage(1);
                                    setPartModelFilter(val);
                                }}
                            />
                            <select
                                aria-label="Filter Check Area"
                                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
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
                                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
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
                                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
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
                        <div className="flex items-center gap-2 shrink-0">
                            {(partSearch || partModelFilter || partCheckArea || partAreaFilter || partActiveFilter) && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setPartSearch('');
                                        setPartModelFilter('');
                                        setPartCheckArea('');
                                        setPartAreaFilter('');
                                        setPartActiveFilter('');
                                        setPartPage(1);
                                    }}
                                    className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-rose-400 text-xs font-medium text-slate-600 dark:text-slate-300 transition shrink-0"
                                    title="Reset semua filter Part Master"
                                >
                                    <X size={14} /> Reset
                                </button>
                            )}
                            <button
                                type="button"
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold transition shrink-0"
                                onClick={() =>
                                    setPartModal({
                                        id: 0,
                                        plant,
                                        part_number: '',
                                        check_area_code: 'AS1',
                                        material_description: '',
                                        model: '',
                                        product_type: 'Finished Goods',
                                        manufactured_by: plant,
                                        customer: '',
                                        delivery_by: '',
                                        supplier_name: '',
                                        supplier_nick_name: '',
                                        unique_code: '',
                                        barcode_aliases_text: '',
                                        working_area_ids: [],
                                        subpart_ids: [],
                                        ng_type_ids: [],
                                        is_active: true,
                                    })
                                }
                            >
                                <Plus size={15} /> Tambah Part
                            </button>
                        </div>
                    </div>

                    {/* Mobile Cards for Part Master */}
                    <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800 -mx-3.5 px-3.5">
                        {loading && !parts.length ? (
                            <DetailCardsSkeleton count={4} label="Memuat data part master..." className="py-3 space-y-3" />
                        ) : parts.map((p) => (
                            <div key={p.id} className="py-3 space-y-1.5">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                                                {p.part_number}
                                            </span>
                                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                {p.check_area_code}
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-700 dark:text-slate-300 truncate mt-0.5">
                                            {p.material_description || '—'}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            title={`Salin part ini ke ${otherPlant}`}
                                            onClick={() =>
                                                setCopyConfirm({
                                                    entity: 'parts',
                                                    entityLabel: 'Part Master',
                                                    ids: [p.id],
                                                    targetPlant: otherPlant,
                                                    summaryLabel: `${p.part_number} (${p.check_area_code})`,
                                                })
                                            }
                                            className="p-2 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 shrink-0"
                                        >
                                            <Copy size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            title="Edit part"
                                            onClick={() => void openEditPart(p.id)}
                                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shrink-0"
                                        >
                                            <Edit size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            title="Hapus permanen part"
                                            onClick={() =>
                                                setDeleteConfirm({
                                                    entity: 'parts',
                                                    entityLabel: 'Part Master',
                                                    ids: [p.id],
                                                    summaryLabel: `${p.part_number} (${p.check_area_code})`,
                                                })
                                            }
                                            className="p-2 rounded-lg border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 shrink-0"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span className="truncate">
                                        {p.model || '—'} {p.customer ? `· ${p.customer}` : ''}
                                    </span>
                                    <span className={p.is_active ? 'text-teal-600 dark:text-teal-400 font-medium shrink-0' : 'text-amber-600 dark:text-amber-400 shrink-0'}>
                                        {p.is_active ? 'Aktif' : 'Nonaktif'}
                                    </span>
                                </div>
                            </div>
                        ))}
                        {!loading && !parts.length && (
                            <p className="py-8 text-center text-slate-500 dark:text-slate-400 text-xs">
                                Belum ada data part yang cocok.
                            </p>
                        )}
                    </div>

                    {/* Desktop Table for Part Master */}
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="text-slate-400 text-xs uppercase">
                                <tr>
                                    <th className="pb-3 pr-3 w-8">
                                        <input
                                            type="checkbox"
                                            aria-label="Pilih semua part di halaman ini"
                                            checked={parts.length > 0 && parts.every((p) => selectedIds.includes(p.id))}
                                            onChange={() => toggleSelectAll(parts.map((p) => p.id))}
                                            className="rounded border-slate-500 text-teal-600 focus:ring-teal-500"
                                        />
                                    </th>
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
                                {loading && !parts.length ? (
                                    <TableRowsSkeleton rows={6} columns={8} label="Memuat data part master..." />
                                ) : parts.map((p) => (
                                    <tr key={p.id} className="border-t border-slate-800">
                                        <td className="py-3 pr-3">
                                            <input
                                                type="checkbox"
                                                aria-label={`Pilih part ${p.part_number}`}
                                                checked={selectedIds.includes(p.id)}
                                                onChange={() => toggleSelectId(p.id)}
                                                className="rounded border-slate-500 text-teal-600 focus:ring-teal-500"
                                            />
                                        </td>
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
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    title={`Salin ke ${otherPlant}`}
                                                    className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:border-sky-400 text-xs font-semibold transition"
                                                    onClick={() =>
                                                        setCopyConfirm({
                                                            entity: 'parts',
                                                            entityLabel: 'Part Master',
                                                            ids: [p.id],
                                                            targetPlant: otherPlant,
                                                            summaryLabel: `${p.part_number} (${p.check_area_code})`,
                                                        })
                                                    }
                                                >
                                                    <Copy size={13} />
                                                    <span>{otherPlant}</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    title="Edit part"
                                                    className={buttonClass}
                                                    onClick={() => void openEditPart(p.id)}
                                                >
                                                    <Edit size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    title="Hapus permanen part"
                                                    className={`${buttonClass} text-rose-400 hover:border-rose-500`}
                                                    onClick={() =>
                                                        setDeleteConfirm({
                                                            entity: 'parts',
                                                            entityLabel: 'Part Master',
                                                            ids: [p.id],
                                                            summaryLabel: `${p.part_number} (${p.check_area_code})`,
                                                        })
                                                    }
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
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
                                    plant: 'ALL',
                                    part_variant_ids: [],
                                    initial_parts: [],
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
                                    <th className="pb-3 pr-3 w-8">
                                        <input
                                            type="checkbox"
                                            aria-label="Pilih semua jenis NG di halaman ini"
                                            checked={ngTypes.length > 0 && ngTypes.every((n) => selectedIds.includes(n.id))}
                                            onChange={() => toggleSelectAll(ngTypes.map((n) => n.id))}
                                            className="rounded border-slate-500 text-teal-600 focus:ring-teal-500"
                                        />
                                    </th>
                                    <th className="pb-3 pr-4">Nama Jenis NG</th>
                                    <th className="pb-3 pr-4">Kode</th>
                                    <th className="pb-3 pr-4">Plant &amp; Grup</th>
                                    <th className="pb-3 pr-4">Part Terkait</th>
                                    <th className="pb-3 pr-4">Status</th>
                                    <th className="pb-3">Tindakan</th>
                                </tr>
                            </thead>
                            <tbody>
                                {ngTypes.map((ng) => {
                                    const linkedNgParts = ng.parts?.length ? ng.parts : ng.part_variants || [];
                                    return (
                                    <tr key={ng.id} className="border-t border-slate-800">
                                        <td className="py-3 pr-3">
                                            <input
                                                type="checkbox"
                                                aria-label={`Pilih jenis NG ${ng.name}`}
                                                checked={selectedIds.includes(ng.id)}
                                                onChange={() => toggleSelectId(ng.id)}
                                                className="rounded border-slate-500 text-teal-600 focus:ring-teal-500"
                                            />
                                        </td>
                                        <td className="py-3 pr-4 font-semibold text-white">{ng.name}</td>
                                        <td className="py-3 pr-4 font-mono text-xs">{ng.code}</td>
                                        <td className="py-3 pr-4 text-slate-300 text-xs">
                                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-teal-300 font-mono mr-1.5">
                                                {ng.plant || 'ALL'}
                                            </span>
                                            {ng.ng_group}
                                        </td>
                                        <td className="py-3 pr-4 text-xs text-slate-300">
                                            {linkedNgParts.length > 0 ? (
                                                <div className="flex flex-wrap items-center gap-1">
                                                    <span className="px-1.5 py-0.5 rounded bg-teal-950/60 border border-teal-700/60 text-teal-300 font-mono text-[10px]">
                                                        {linkedNgParts.length} part
                                                    </span>
                                                    <span>
                                                        {linkedNgParts.slice(0, 3).map((p) => p.part_number).join(', ')}
                                                        {linkedNgParts.length > 3 ? ` (+${linkedNgParts.length - 3})` : ''}
                                                    </span>
                                                </div>
                                            ) : (
                                                'Semua Part (Umum)'
                                            )}
                                        </td>
                                        <td className="py-3 pr-4 text-xs">
                                            <span className={ng.is_active ? 'text-teal-300' : 'text-amber-400'}>
                                                {ng.is_active ? 'Aktif' : 'Nonaktif'}
                                            </span>
                                        </td>
                                        <td className="py-3">
                                            <div className="flex items-center gap-1.5">
                                                {ng.plant !== 'ALL' && (
                                                    <button
                                                        type="button"
                                                        title={`Salin / aktifkan juga untuk ${otherPlant}`}
                                                        className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-sky-500/40 bg-sky-500/10 text-sky-300 hover:border-sky-400 text-xs font-semibold transition"
                                                        onClick={() =>
                                                            setCopyConfirm({
                                                                entity: 'ng_types',
                                                                entityLabel: 'Jenis NG',
                                                                ids: [ng.id],
                                                                targetPlant: otherPlant,
                                                                summaryLabel: `${ng.name} (${ng.code})`,
                                                            })
                                                        }
                                                    >
                                                        <Copy size={13} />
                                                        <span>{otherPlant}</span>
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    title="Edit & tautkan part untuk jenis NG"
                                                    className={buttonClass}
                                                    onClick={() =>
                                                        setNgModal({
                                                            id: ng.id,
                                                            code: ng.code,
                                                            name: ng.name,
                                                            ng_group: ng.ng_group,
                                                            plant: ng.plant || 'ALL',
                                                            part_variant_ids: ng.part_variant_ids || linkedNgParts.map((p) => p.id),
                                                            initial_parts: linkedNgParts.map((p) => ({
                                                                id: p.id,
                                                                code: p.part_number,
                                                                label: p.material_description || p.part_number,
                                                                meta: [p.check_area_code, p.model, p.plant].filter(Boolean).join(' · '),
                                                            })),
                                                            sort_order: ng.sort_order,
                                                            is_active: ng.is_active,
                                                        })
                                                    }
                                                >
                                                    <Edit size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    title="Hapus permanen jenis NG"
                                                    className={`${buttonClass} text-rose-400 hover:border-rose-500`}
                                                    onClick={() =>
                                                        setDeleteConfirm({
                                                            entity: 'ng-types',
                                                            entityLabel: 'Jenis NG',
                                                            ids: [ng.id],
                                                            summaryLabel: `${ng.name} (${ng.code})`,
                                                        })
                                                    }
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                    );
                                })}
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

            {/* Tab 2b: Spesifik Part NG (formerly Subparts) */}
            {tab === 'subparts' && (
                <section className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 md:p-5 space-y-4">
                    <div className="flex flex-wrap justify-between items-center gap-3">
                        <input
                            aria-label="Cari Spesifik Part NG"
                            placeholder="Cari nama atau kode Spesifik Part NG..."
                            className={`${inputClass} max-w-xs`}
                            value={subpartSearch}
                            onChange={(e) => setSubpartSearch(e.target.value)}
                        />
                        <button
                            type="button"
                            className={`${buttonClass} bg-teal-600 text-white border-teal-500`}
                            onClick={() =>
                                setSubpartModal({
                                    id: 0,
                                    code: '',
                                    name: '',
                                    plant,
                                    part_variant_ids: [],
                                    initial_parts: [],
                                    sort_order: subparts.length + 1,
                                    is_active: true,
                                })
                            }
                        >
                            <Plus size={16} /> Tambah Spesifik Part NG ({plant})
                        </button>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="text-slate-400 text-xs uppercase">
                                <tr>
                                    <th className="pb-3 pr-3 w-8">
                                        <input
                                            type="checkbox"
                                            aria-label="Pilih semua Spesifik Part NG"
                                            checked={subparts.length > 0 && subparts.every((s) => selectedIds.includes(s.id))}
                                            onChange={() => toggleSelectAll(subparts.map((s) => s.id))}
                                            className="rounded border-slate-500 text-teal-600 focus:ring-teal-500"
                                        />
                                    </th>
                                    <th className="pb-3 pr-4">Nama Spesifik Part NG</th>
                                    <th className="pb-3 pr-4">Kode</th>
                                    <th className="pb-3 pr-4">Plant</th>
                                    <th className="pb-3 pr-4">Part Induk Terkait</th>
                                    <th className="pb-3 pr-4">Status</th>
                                    <th className="pb-3">Tindakan</th>
                                </tr>
                            </thead>
                            <tbody>
                                {subparts
                                    .filter((sp) => {
                                        const q = subpartSearch.trim().toLowerCase();
                                        return !q || sp.name.toLowerCase().includes(q) || sp.code.toLowerCase().includes(q);
                                    })
                                    .map((sp) => {
                                        const linkedSpParts = sp.parts?.length ? sp.parts : sp.part_variants || [];
                                        const linkedCount = linkedSpParts.length || (sp.part_variant_ids?.length ?? 0);
                                        return (
                                        <tr key={sp.id} className="border-t border-slate-800">
                                            <td className="py-3 pr-3">
                                                <input
                                                    type="checkbox"
                                                    aria-label={`Pilih Spesifik Part NG ${sp.name}`}
                                                    checked={selectedIds.includes(sp.id)}
                                                    onChange={() => toggleSelectId(sp.id)}
                                                    className="rounded border-slate-500 text-teal-600 focus:ring-teal-500"
                                                />
                                            </td>
                                            <td className="py-3 pr-4 font-semibold text-white">{sp.name}</td>
                                            <td className="py-3 pr-4 font-mono text-xs">{sp.code}</td>
                                            <td className="py-3 pr-4 text-xs font-mono text-teal-300">{sp.plant}</td>
                                            <td className="py-3 pr-4 text-xs text-slate-300">
                                                {linkedCount > 0 ? (
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="px-1.5 py-0.5 rounded bg-teal-950/60 border border-teal-700/60 text-teal-300 font-mono text-[10px] shrink-0">
                                                            {linkedCount} part
                                                        </span>
                                                        <span>
                                                            {linkedSpParts.length > 0
                                                                ? linkedSpParts.slice(0, 4).map((p) => p.part_number).join(', ') +
                                                                  (linkedSpParts.length > 4 ? ` (+${linkedSpParts.length - 4} lainnya)` : '')
                                                                : `${linkedCount} part tertaut`}
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-400">Belum ditautkan ke part</span>
                                                )}
                                            </td>
                                            <td className="py-3 pr-4 text-xs">
                                                <span className={sp.is_active ? 'text-teal-300' : 'text-amber-400'}>
                                                    {sp.is_active ? 'Aktif' : 'Nonaktif'}
                                                </span>
                                            </td>
                                            <td className="py-3">
                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        title={`Salin ke ${otherPlant}`}
                                                        className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-sky-500/40 bg-sky-500/10 text-sky-300 hover:border-sky-400 text-xs font-semibold transition"
                                                        onClick={() =>
                                                            setCopyConfirm({
                                                                entity: 'subparts',
                                                                entityLabel: 'Spesifik Part NG',
                                                                ids: [sp.id],
                                                                targetPlant: otherPlant,
                                                                summaryLabel: `${sp.name} (${sp.code})`,
                                                            })
                                                        }
                                                    >
                                                        <Copy size={13} />
                                                        <span>{otherPlant}</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        title="Edit & tautkan part ke Spesifik Part NG"
                                                        className={buttonClass}
                                                        onClick={() =>
                                                            setSubpartModal({
                                                                id: sp.id,
                                                                code: sp.code,
                                                                name: sp.name,
                                                                plant: sp.plant,
                                                                part_variant_ids: sp.part_variant_ids || linkedSpParts.map((p) => p.id),
                                                                initial_parts: linkedSpParts.map((p) => ({
                                                                    id: p.id,
                                                                    code: p.part_number,
                                                                    label: p.material_description || p.part_number,
                                                                    meta: [p.check_area_code, p.model, p.plant].filter(Boolean).join(' · '),
                                                                })),
                                                                sort_order: sp.sort_order,
                                                                is_active: sp.is_active,
                                                            })
                                                        }
                                                    >
                                                        <Edit size={14} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        title="Hapus permanen Spesifik Part NG"
                                                        className={`${buttonClass} text-rose-400 hover:border-rose-500`}
                                                        onClick={() =>
                                                            setDeleteConfirm({
                                                                entity: 'subparts',
                                                                entityLabel: 'Spesifik Part NG',
                                                                ids: [sp.id],
                                                                summaryLabel: `${sp.name} (${sp.code})`,
                                                            })
                                                        }
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                        );
                                    })}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}

            {/* Tab 2c: Location (QGate) */}
            {tab === 'qgates' && (
                <section className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 md:p-5 space-y-4">
                    <div className="flex flex-wrap justify-between items-center gap-3">
                        <p className="text-xs text-slate-400">
                            Daftar Location pada Plant <strong className="text-white">{plant}</strong> (mis. QGate 1 / Line 1..dst).
                        </p>
                        <button
                            type="button"
                            className={`${buttonClass} bg-teal-600 text-white border-teal-500`}
                            onClick={() =>
                                setQgateModal({
                                    id: 0,
                                    code: '',
                                    name: '',
                                    plant,
                                    working_area_id: '',
                                    sort_order: qgates.length + 1,
                                    is_active: true,
                                })
                            }
                        >
                            <Plus size={16} /> Tambah Location ({plant})
                        </button>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="text-slate-400 text-xs uppercase">
                                <tr>
                                    <th className="pb-3 pr-3 w-8">
                                        <input
                                            type="checkbox"
                                            aria-label="Pilih semua Location"
                                            checked={qgates.length > 0 && qgates.every((q) => selectedIds.includes(q.id))}
                                            onChange={() => toggleSelectAll(qgates.map((q) => q.id))}
                                            className="rounded border-slate-500 text-teal-600 focus:ring-teal-500"
                                        />
                                    </th>
                                    <th className="pb-3 pr-4">Nama Location</th>
                                    <th className="pb-3 pr-4">Kode</th>
                                    <th className="pb-3 pr-4">Plant</th>
                                    <th className="pb-3 pr-4">Area Kerja Khusus</th>
                                    <th className="pb-3 pr-4">Status</th>
                                    <th className="pb-3">Tindakan</th>
                                </tr>
                            </thead>
                            <tbody>
                                {qgates.map((qg) => (
                                    <tr key={qg.id} className="border-t border-slate-800">
                                        <td className="py-3 pr-3">
                                            <input
                                                type="checkbox"
                                                aria-label={`Pilih Location ${qg.name}`}
                                                checked={selectedIds.includes(qg.id)}
                                                onChange={() => toggleSelectId(qg.id)}
                                                className="rounded border-slate-500 text-teal-600 focus:ring-teal-500"
                                            />
                                        </td>
                                        <td className="py-3 pr-4 font-semibold text-white">{qg.name}</td>
                                        <td className="py-3 pr-4 font-mono text-xs">{qg.code}</td>
                                        <td className="py-3 pr-4 font-mono text-xs text-teal-300">{qg.plant}</td>
                                        <td className="py-3 pr-4 text-xs text-slate-300">
                                            {qg.working_area_name || 'Semua Area (' + qg.plant + ')'}
                                        </td>
                                        <td className="py-3 pr-4 text-xs">
                                            <span className={qg.is_active ? 'text-teal-300' : 'text-amber-400'}>
                                                {qg.is_active ? 'Aktif' : 'Nonaktif'}
                                            </span>
                                        </td>
                                        <td className="py-3">
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    title={`Salin Location ke ${otherPlant}`}
                                                    className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-sky-500/40 bg-sky-500/10 text-sky-300 hover:border-sky-400 text-xs font-semibold transition"
                                                    onClick={() =>
                                                        setCopyConfirm({
                                                            entity: 'qgates',
                                                            entityLabel: 'Location',
                                                            ids: [qg.id],
                                                            targetPlant: otherPlant,
                                                            summaryLabel: `${qg.name} (${qg.code})`,
                                                        })
                                                    }
                                                >
                                                    <Copy size={13} />
                                                    <span>{otherPlant}</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    title="Edit Location"
                                                    className={buttonClass}
                                                    onClick={() =>
                                                        setQgateModal({
                                                            id: qg.id,
                                                            code: qg.code,
                                                            name: qg.name,
                                                            plant: qg.plant,
                                                            working_area_id: qg.working_area_id ? String(qg.working_area_id) : '',
                                                            sort_order: qg.sort_order,
                                                            is_active: qg.is_active,
                                                        })
                                                    }
                                                >
                                                    <Edit size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    title="Hapus permanen Location"
                                                    className={`${buttonClass} text-rose-400 hover:border-rose-500`}
                                                    onClick={() =>
                                                        setDeleteConfirm({
                                                            entity: 'qgates',
                                                            entityLabel: 'Location',
                                                            ids: [qg.id],
                                                            summaryLabel: `${qg.name} (${qg.code})`,
                                                        })
                                                    }
                                                >
                                                    <Trash2 size={14} />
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

            {/* Tab 3: Working Areas & Mapping */}
            {tab === 'areas' && (
                <section className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 md:p-5 space-y-4">
                    <div className="flex flex-wrap justify-between items-center gap-3">
                        <p className="text-xs text-slate-400">
                            Gunakan <strong>Kode Barcode Area</strong> untuk dipindai di Form Inspeksi (Honeywell EDA52). Sekali scan tersimpan sampai operator scan area lain.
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
                                    plant,
                                    site_plant: plant,
                                    check_areas_text: '',
                                    part_scope_mode: 'mapped',
                                    sort_order: areas.length + 1,
                                    is_active: true,
                                })
                            }
                        >
                            <Plus size={16} /> Tambah Area Kerja ({plant})
                        </button>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="text-slate-400 text-xs uppercase">
                                <tr>
                                    <th className="pb-3 pr-3 w-8">
                                        <input
                                            type="checkbox"
                                            aria-label="Pilih semua Area Kerja"
                                            checked={areas.length > 0 && areas.every((a) => selectedIds.includes(a.id))}
                                            onChange={() => toggleSelectAll(areas.map((a) => a.id))}
                                            className="rounded border-slate-500 text-teal-600 focus:ring-teal-500"
                                        />
                                    </th>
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
                                        <td className="py-3 pr-3">
                                            <input
                                                type="checkbox"
                                                aria-label={`Pilih Area Kerja ${a.name}`}
                                                checked={selectedIds.includes(a.id)}
                                                onChange={() => toggleSelectId(a.id)}
                                                className="rounded border-slate-500 text-teal-600 focus:ring-teal-500"
                                            />
                                        </td>
                                        <td className="py-3 pr-4 font-semibold text-white">
                                            {a.name}
                                            <span className="block text-[11px] text-slate-400 font-normal">
                                                {a.area_type === 'internal' ? 'Internal' : 'Eksternal / Supplier'}
                                            </span>
                                        </td>
                                        <td className="py-3 pr-4 font-mono text-xs">
                                            <div className="flex items-center gap-2">
                                                <span>{a.code} ({a.site_plant || a.plant})</span>
                                                <button
                                                    type="button"
                                                    title="Salin kode barcode area kerja"
                                                    onClick={() => {
                                                        void navigator.clipboard?.writeText(a.code);
                                                        setNotice(`Kode barcode area "${a.code}" disalin.`);
                                                    }}
                                                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-teal-300"
                                                >
                                                    <Copy size={12} />
                                                </button>
                                            </div>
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
                                                            site_plant: a.site_plant || (a.plant.toUpperCase() === 'GIIC' ? 'GIIC' : 'KIIC'),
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
                                                    title="Tautkan part manual (Cari / Scan QR & Barcode)"
                                                    className={buttonClass}
                                                    onClick={() => setAreaLinkModal(a)}
                                                >
                                                    <QrCode size={14} />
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
                                                <button
                                                    type="button"
                                                    title="Hapus permanen Area Kerja"
                                                    className={`${buttonClass} text-rose-400 hover:border-rose-500`}
                                                    onClick={() =>
                                                        setDeleteConfirm({
                                                            entity: 'areas',
                                                            entityLabel: 'Area Kerja',
                                                            ids: [a.id],
                                                            summaryLabel: `${a.name} (${a.code})`,
                                                        })
                                                    }
                                                >
                                                    <Trash2 size={14} />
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

            {/* Tab: Alur Q-Gate Chain (Drag-and-Drop Pipeline + Default Origin NG) */}
            {tab === 'flow_chain' && (
                <section className="rounded-2xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-4 md:p-5 shadow-xs">
                    <ProcessFlowBuilder plant={plant} />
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
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Plant *</span>
                                <select
                                    className={inputClass}
                                    value={partModal.plant}
                                    onChange={(e) => setPartModal({ ...partModal, plant: e.target.value as PlantCode })}
                                >
                                    <option value="KIIC">KIIC (Karawang)</option>
                                    <option value="GIIC">GIIC (Cikarang)</option>
                                </select>
                            </label>
                            <label className="text-xs space-y-1 text-slate-300">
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
                        <MasterLinkPicker
                            title="Area Kerja Terkait"
                            helperText="Cari nama/kode area atau scan QR/Barcode Area Kerja (mis. KIIC_INC, CUS_MMKI)."
                            placeholder="Cari area kerja atau scan barcode area lalu Enter..."
                            mode="local"
                            lookupKind="area"
                            plant={partModal.plant}
                            options={areas.map((a) => ({
                                id: a.id,
                                code: a.code,
                                label: a.name,
                                meta: a.area_type === 'external' ? 'Customer / Eksternal' : a.site_plant || a.plant,
                            }))}
                            selectedIds={partModal.working_area_ids}
                            onChange={(ids) => setPartModal({ ...partModal, working_area_ids: ids })}
                        />
                        <MasterLinkPicker
                            title="Spesifik Part NG pada Part Ini"
                            helperText="1 Spesifik Part NG dapat tertaut ke beberapa part. Cari atau scan QR/Barcode Spesifik Part NG."
                            placeholder="Cari nama/kode Spesifik Part NG atau scan barcode lalu Enter..."
                            mode="local"
                            lookupKind="subpart"
                            plant={partModal.plant}
                            options={subparts.map((sp) => ({
                                id: sp.id,
                                code: sp.code,
                                label: sp.name,
                                meta: sp.plant,
                            }))}
                            selectedIds={partModal.subpart_ids}
                            onChange={(ids) => setPartModal({ ...partModal, subpart_ids: ids })}
                        />
                        <MasterLinkPicker
                            title="Jenis NG Khusus Part Ini (Opsional)"
                            helperText="Tautkan Jenis NG yang sering muncul di part ini lewat pencarian atau scan QR/Barcode."
                            placeholder="Cari nama/kode jenis NG atau scan barcode lalu Enter..."
                            mode="local"
                            lookupKind="ng_type"
                            plant={partModal.plant}
                            options={allNgTypes.map((n) => ({
                                id: n.id,
                                code: n.code,
                                label: n.name,
                                meta: n.ng_group,
                            }))}
                            selectedIds={partModal.ng_type_ids}
                            onChange={(ids) => setPartModal({ ...partModal, ng_type_ids: ids })}
                        />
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
                <div ref={ngModalRef} tabIndex={-1} role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/80 p-4 flex items-center justify-center overflow-y-auto">
                    <form onSubmit={saveNgType} className="w-full max-w-lg rounded-2xl bg-[#0f172a] border border-slate-700 p-6 space-y-4 my-4">
                        <h2 className="text-lg font-bold text-white">{ngModal.id ? 'Edit Jenis NG' : 'Tambah Jenis NG'}</h2>
                        {error && (
                            <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/30 p-3 text-rose-300 text-xs">
                                {error}
                            </div>
                        )}
                        <div className="grid sm:grid-cols-2 gap-3">
                            <label className="block text-xs space-y-1 text-slate-300">
                                <span>Nama Jenis NG *</span>
                                <input className={inputClass} required value={ngModal.name} onChange={(e) => setNgModal({ ...ngModal, name: e.target.value })} />
                            </label>
                            <label className="block text-xs space-y-1 text-slate-300">
                                <span>Plant</span>
                                <select
                                    className={inputClass}
                                    value={ngModal.plant}
                                    onChange={(e) => setNgModal({ ...ngModal, plant: e.target.value as 'ALL' | PlantCode })}
                                >
                                    <option value="ALL">Semua Plant (KIIC &amp; GIIC)</option>
                                    <option value="KIIC">KIIC</option>
                                    <option value="GIIC">GIIC</option>
                                </select>
                            </label>
                        </div>
                        <div className="grid sm:grid-cols-2 gap-3">
                            <label className="block text-xs space-y-1 text-slate-300">
                                <span>Kode (opsional saat tambah)</span>
                                <input className={inputClass} value={ngModal.code} onChange={(e) => setNgModal({ ...ngModal, code: e.target.value.toUpperCase() })} />
                            </label>
                            <label className="block text-xs space-y-1 text-slate-300">
                                <span>Grup NG</span>
                                <input className={inputClass} value={ngModal.ng_group} onChange={(e) => setNgModal({ ...ngModal, ng_group: e.target.value })} />
                            </label>
                        </div>
                        <MasterLinkPicker
                            title={`Tautkan ke Part (${ngModal.plant === 'ALL' ? plant : ngModal.plant})`}
                            helperText="Opsional — kosong berarti berlaku untuk semua part (Umum). Cari semua part atau scan QR/Barcode Part."
                            placeholder="Cari Part Number / nama / model atau scan barcode lalu Enter..."
                            mode="server_parts"
                            lookupKind="part"
                            plant={ngModal.plant === 'ALL' ? plant : ngModal.plant}
                            selectedIds={ngModal.part_variant_ids}
                            initialSelectedItems={ngModal.initial_parts}
                            onChange={(ids, items) =>
                                setNgModal({ ...ngModal, part_variant_ids: ids, initial_parts: items })
                            }
                        />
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

            {/* Modal Add/Edit QGate */}
            {qgateModal && (
                <div ref={qgateModalRef} tabIndex={-1} role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/80 p-4 flex items-center justify-center">
                    <form onSubmit={saveQGate} className="w-full max-w-md rounded-2xl bg-[#0f172a] border border-slate-700 p-6 space-y-4">
                        <h2 className="text-lg font-bold text-white">{qgateModal.id ? 'Edit Location' : 'Tambah Location'}</h2>
                        {error && (
                            <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/30 p-3 text-rose-300 text-xs">
                                {error}
                            </div>
                        )}
                        <div className="grid sm:grid-cols-2 gap-3">
                            <label className="block text-xs space-y-1 text-slate-300">
                                <span>Kode Location *</span>
                                <input className={inputClass} required placeholder="LOC_1" value={qgateModal.code} onChange={(e) => setQgateModal({ ...qgateModal, code: e.target.value.toUpperCase() })} />
                            </label>
                            <label className="block text-xs space-y-1 text-slate-300">
                                <span>Plant *</span>
                                <select className={inputClass} value={qgateModal.plant} onChange={(e) => setQgateModal({ ...qgateModal, plant: e.target.value as PlantCode })}>
                                    <option value="KIIC">KIIC</option>
                                    <option value="GIIC">GIIC</option>
                                </select>
                            </label>
                        </div>
                        <label className="block text-xs space-y-1 text-slate-300">
                            <span>Nama Location *</span>
                            <input className={inputClass} required placeholder="Location 1 / QGate 1" value={qgateModal.name} onChange={(e) => setQgateModal({ ...qgateModal, name: e.target.value })} />
                        </label>
                        <label className="block text-xs space-y-1 text-slate-300">
                            <span>Khusus Area Kerja (opsional)</span>
                            <select className={inputClass} value={qgateModal.working_area_id} onChange={(e) => setQgateModal({ ...qgateModal, working_area_id: e.target.value })}>
                                <option value="">Berlaku di Semua Area Plant Ini</option>
                                {areas.map((a) => (
                                    <option key={a.id} value={a.id}>{a.name}</option>
                                ))}
                            </select>
                        </label>
                        <label className="flex items-center gap-2 text-xs text-slate-200">
                            <input type="checkbox" className="accent-teal-500" checked={qgateModal.is_active} onChange={(e) => setQgateModal({ ...qgateModal, is_active: e.target.checked })} />
                            Location aktif
                        </label>
                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                            <button type="button" disabled={saving} className={buttonClass} onClick={() => setQgateModal(null)}>Batal</button>
                            <button type="submit" disabled={saving} className={`${buttonClass} bg-teal-600 text-white border-teal-500`}>{saving ? 'Menyimpan...' : 'Simpan'}</button>
                        </div>
                    </form>
                </div>
            )}

            {/* Modal Add/Edit Spesifik Part NG */}
            {subpartModal && (
                <div ref={subpartModalRef} tabIndex={-1} role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/80 p-4 flex items-center justify-center overflow-y-auto">
                    <form onSubmit={saveSubpart} className="w-full max-w-lg rounded-2xl bg-[#0f172a] border border-slate-700 p-6 space-y-4 my-4">
                        <h2 className="text-lg font-bold text-white">{subpartModal.id ? 'Edit Spesifik Part NG' : 'Tambah Spesifik Part NG'}</h2>
                        {error && (
                            <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/30 p-3 text-rose-300 text-xs">
                                {error}
                            </div>
                        )}
                        <div className="grid sm:grid-cols-2 gap-3">
                            <label className="block text-xs space-y-1 text-slate-300">
                                <span>Kode Spesifik Part NG *</span>
                                <input className={inputClass} required placeholder="SP_COVER" value={subpartModal.code} onChange={(e) => setSubpartModal({ ...subpartModal, code: e.target.value.toUpperCase() })} />
                            </label>
                            <label className="block text-xs space-y-1 text-slate-300">
                                <span>Plant *</span>
                                <select className={inputClass} value={subpartModal.plant} onChange={(e) => setSubpartModal({ ...subpartModal, plant: e.target.value as PlantCode })}>
                                    <option value="KIIC">KIIC</option>
                                    <option value="GIIC">GIIC</option>
                                </select>
                            </label>
                        </div>
                        <label className="block text-xs space-y-1 text-slate-300">
                            <span>Nama Spesifik Part NG *</span>
                            <input className={inputClass} required placeholder="Cover Bracket LH" value={subpartModal.name} onChange={(e) => setSubpartModal({ ...subpartModal, name: e.target.value })} />
                        </label>
                        <MasterLinkPicker
                            title={`Tautkan ke Part Induk (${subpartModal.plant})`}
                            helperText="1 Spesifik Part NG dapat muncul di banyak part. Ketik untuk mencari semua part atau scan QR/Barcode Part."
                            placeholder="Cari Part Number / nama / model atau scan barcode lalu Enter..."
                            mode="server_parts"
                            lookupKind="part"
                            plant={subpartModal.plant}
                            selectedIds={subpartModal.part_variant_ids}
                            initialSelectedItems={subpartModal.initial_parts}
                            onChange={(ids, items) =>
                                setSubpartModal({
                                    ...subpartModal,
                                    part_variant_ids: ids,
                                    initial_parts: items,
                                })
                            }
                        />
                        <label className="flex items-center gap-2 text-xs text-slate-200">
                            <input type="checkbox" className="accent-teal-500" checked={subpartModal.is_active} onChange={(e) => setSubpartModal({ ...subpartModal, is_active: e.target.checked })} />
                            Spesifik Part NG aktif
                        </label>
                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                            <button type="button" disabled={saving} className={buttonClass} onClick={() => setSubpartModal(null)}>Batal</button>
                            <button type="submit" disabled={saving} className={`${buttonClass} bg-teal-600 text-white border-teal-500`}>{saving ? 'Menyimpan...' : 'Simpan'}</button>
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
                                <span>Kode Area (Barcode) *</span>
                                <input className={inputClass} required value={areaModal.code} onChange={(e) => setAreaModal({ ...areaModal, code: e.target.value.toUpperCase() })} />
                            </label>
                            <label className="text-xs space-y-1 text-slate-300">
                                <span>Site Plant *</span>
                                <select
                                    className={inputClass}
                                    value={areaModal.site_plant}
                                    onChange={(e) =>
                                        setAreaModal({
                                            ...areaModal,
                                            site_plant: e.target.value as PlantCode,
                                            plant: e.target.value,
                                        })
                                    }
                                >
                                    <option value="KIIC">KIIC (Karawang)</option>
                                    <option value="GIIC">GIIC (Cikarang)</option>
                                </select>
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

            {areaLinkModal && (
                <AreaPartLinkModal
                    area={areaLinkModal}
                    plant={plant}
                    onClose={() => setAreaLinkModal(null)}
                    onChanged={() => {
                        void loadAreasAndRefs();
                        if (tab === 'parts') void loadParts();
                    }}
                />
            )}

            <QrBarcodeScannerModal
                isOpen={partScanModalOpen}
                title="Scan QR / Barcode Part Master"
                subtitle="Pindai barcode Part untuk langsung mencari datanya di tabel Part Master."
                continuous={false}
                onScan={(code) => {
                    setPartPage(1);
                    setPartSearch(code);
                    setNotice(`Menampilkan hasil pencarian part untuk "${code}".`);
                }}
                onClose={() => setPartScanModalOpen(false)}
            />

            {/* Copy-Paste Cross-Plant Confirmation Dialog */}
            {copyConfirm && (
                <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
                    <div
                        role="dialog"
                        aria-modal="true"
                        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] p-5 shadow-2xl space-y-4"
                    >
                        <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                                <Copy size={20} />
                            </div>
                            <div className="space-y-1.5">
                                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                    Salin {copyConfirm.entityLabel} ke {copyConfirm.targetPlant}?
                                </h3>
                                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                    Data <strong>{copyConfirm.summaryLabel}</strong> akan diduplikasi ke plant{' '}
                                    <strong>{copyConfirm.targetPlant}</strong>. Data yang sudah ada di{' '}
                                    {copyConfirm.targetPlant} dilewati otomatis agar tidak dobel
                                    {copyConfirm.entity === 'parts'
                                        ? ', dan folder /videos plant tujuan dibuatkan otomatis.'
                                        : copyConfirm.entity === 'qgates'
                                          ? ' serta area kerja dipetakan bila cocok.'
                                          : '.'}
                                </p>
                            </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                            <button
                                type="button"
                                disabled={copying}
                                onClick={() => setCopyConfirm(null)}
                                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                Batal
                            </button>
                            <button
                                type="button"
                                disabled={copying}
                                onClick={() => void executeConfirmedCopy()}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-xs font-semibold text-white"
                            >
                                <Copy size={14} />
                                {copying ? 'Menyalin Data...' : `Salin ke ${copyConfirm.targetPlant}`}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Validated Hard Delete / Bulk Delete Confirmation Dialog */}
            {deleteConfirm && (
                <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
                    <div
                        role="dialog"
                        aria-modal="true"
                        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] p-5 shadow-2xl space-y-4"
                    >
                        <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                                <Trash2 size={20} />
                            </div>
                            <div className="space-y-1">
                                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                    Hapus Permanen {deleteConfirm.entityLabel}?
                                </h3>
                                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                    Anda akan menghapus permanen <strong>{deleteConfirm.summaryLabel}</strong>. Sistem akan memeriksa otomatis: data yang sudah pernah dipakai di riwayat inspeksi tetap aman dan tidak akan terhapus.
                                </p>
                            </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={() => setDeleteConfirm(null)}
                                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                Batal
                            </button>
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={() => void executeConfirmedDelete()}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-xs font-semibold text-white"
                            >
                                <Trash2 size={14} />
                                {deleting ? 'Memeriksa & Menghapus...' : 'Ya, Hapus Permanen'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {importTarget && (
                <MasterImportModal
                    defaultTarget={importTarget}
                    plant={plant}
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
