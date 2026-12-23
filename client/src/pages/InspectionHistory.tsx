import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
    AlertCircle,
    AlertTriangle,
    Check,
    CheckCircle2,
    CheckSquare,
    ChevronLeft,
    ChevronRight,
    ClipboardCheck,
    Clock,
    CloudUpload,
    Download,
    Edit3,
    ExternalLink,
    Eye,
    FileSpreadsheet,
    FileText,
    Loader2,
    PackagePlus,
    Paperclip,
    Plus,
    RotateCcw,
    Search,
    ShieldAlert,
    SlidersHorizontal,
    Square,
    Trash2,
    Truck,
    Upload,
    X,
    XCircle,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { DropdownMenu } from '../components/DropdownMenu';
import { DetailCardsSkeleton, TableRowsSkeleton } from '../components/Skeleton';
import { ApiError, apiRequest, buildClientHeaders, downloadAuthenticatedFile, isNativeAndroid, resolveApiUrl, saveOrDownloadBlob } from '../utils/api';
import { triggerNotificationsRefresh } from '../utils/notifications';
import { App as CapacitorApp } from '@capacitor/app';
import { toFriendlyErrorMessage } from '../utils/friendlyError';
import { useDialogFocus } from '../hooks/useDialogFocus';
import type { IrqOptionsPayload, LineReplacementDraft } from './InspectionForm';
import {
    InspectionBatchDetail,
    InspectionEditModal,
    InspectionEditRequestRecord,
} from '../components/InspectionEditModal';
import {
    TemporaryActionBatchContext,
    TemporaryActionModal,
} from '../components/TemporaryActionModal';

interface InspectionListItem {
    id: number;
    receipt_code: string;
    plant?: 'KIIC' | 'GIIC' | 'CUSTOMER';
    working_date: string;
    shift_id: number;
    shift_name: string;
    inspector_user_id: number | null;
    inspector_name: string;
    inspector_username: string | null;
    inspection_type_id: number | null;
    inspection_type_name: string;
    working_area_id: number;
    working_area_name: string;
    qgate_name?: string;
    photo_count?: number;
    status: 'active' | 'deleted';
    delete_reason: string | null;
    deleted_at: string | null;
    created_at: string;
    client_submitted_at?: string | null;
    line_count: number;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    total_checked: number;
    part_summary: string;
    pending_edit_request_id: number | null;
    replacement_count?: number;
    pending_replacement_count?: number;
    trouble_registration_id?: number | null;
    trouble_status?: string | null;
    trouble_severity?: string | null;
    can_request_edit: boolean;
    can_edit_direct: boolean;
    can_delete: boolean;
    can_restore: boolean;
    can_register_trouble?: boolean;
    temp_action_count?: number;
    can_temp_action?: boolean;
}

interface ActorCapabilities {
    is_super_admin: boolean;
    can_view_all: boolean;
    can_approve: boolean;
    can_delete: boolean;
    can_edit_all: boolean;
    can_edit_own: boolean;
    can_register_trouble?: boolean;
}

function formatDateTime(iso?: string | null): string {
    if (!iso) return '-';
    try {
        return new Date(iso).toLocaleString('id-ID', {
            dateStyle: 'medium',
            timeStyle: 'short',
        });
    } catch {
        return iso;
    }
}

interface ReplacementRequestRecord {
    line_id: number;
    line_order: number;
    batch_id: number;
    receipt_code: string;
    plant: 'KIIC' | 'GIIC' | 'CUSTOMER';
    working_date: string;
    shift_name: string;
    working_area_id: number;
    working_area_name: string;
    inspector_user_id: number | null;
    inspector_name: string;
    batch_status: string;
    part_number: string;
    part_name: string;
    model: string;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    replacement: LineReplacementDraft;
    remarks: string;
    created_at: string;
    updated_at: string;
    can_review: boolean;
    can_manage_delivery?: boolean;
    self_approval_blocked: boolean;
    can_edit_direct: boolean;
    can_request_edit: boolean;
}

interface DiffSideData {
    working_date?: string;
    working_area_name_snapshot?: string;
    shift_name_snapshot?: string;
    inspection_type_name_snapshot?: string;
    notes?: string;
    totals?: { total_ok: number; total_ng: number; total_instant_repair: number; line_count: number };
    lines?: {
        part_number?: string;
        part_name?: string;
        method_name_snapshot?: string;
        total_ok?: number;
        total_ng?: number;
        total_instant_repair?: number;
        replacement?: LineReplacementDraft;
        defects?: { ng_type_name_snapshot?: string; ng_qty?: number; repair_ok_qty?: number }[];
    }[];
}

function extractProposedPreview(proposedPayload: Record<string, unknown>): DiffSideData {
    const resolved = proposedPayload.resolved_preview;
    if (resolved && typeof resolved === 'object') {
        return resolved as DiffSideData;
    }
    return proposedPayload as unknown as DiffSideData;
}

export const InspectionHistory: React.FC = () => {
    const { can } = useAuth();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();

    const [activeTab, setActiveTab] = useState<'list' | 'replacements' | 'approvals'>(() => {
        const qp = searchParams.get('tab');
        if (qp === 'approvals') return 'approvals';
        if (qp === 'replacements') return 'replacements';
        return 'list';
    });
    const [options, setOptions] = useState<IrqOptionsPayload | null>(null);
    const [capabilities, setCapabilities] = useState<ActorCapabilities>({
        is_super_admin: false,
        can_view_all: false,
        can_approve: false,
        can_delete: false,
        can_edit_all: false,
        can_edit_own: false,
    });

    // List tab state
    const [items, setItems] = useState<InspectionListItem[]>([]);
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [totalRows, setTotalRows] = useState(0);
    const [loadingList, setLoadingList] = useState(true);

    // Filters
    const [filterPlant, setFilterPlant] = useState<'' | 'KIIC' | 'GIIC' | 'CUSTOMER'>(() => {
        const p = searchParams.get('plant');
        return p === 'KIIC' || p === 'GIIC' || p === 'CUSTOMER' ? p : '';
    });
    const [exportBusy, setExportBusy] = useState<'xlsx' | 'csv' | 'pdf' | null>(null);
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [filterAreaId, setFilterAreaId] = useState('');
    const [filterShiftId, setFilterShiftId] = useState('');
    const [filterPartQ, setFilterPartQ] = useState('');
    const [filterInspectorQ, setFilterInspectorQ] = useState('');
    const [filterHasNg, setFilterHasNg] = useState('');
    const [filterTrouble, setFilterTrouble] = useState<'' | 'registered' | 'unregistered'>('');
    const [filterPendingOnly, setFilterPendingOnly] = useState(false);
    const [filterStatus, setFilterStatus] = useState<'active' | 'deleted' | 'all'>('active');
    const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
    const [troubleBusyId, setTroubleBusyId] = useState<number | null>(null);

    // Approval queue tab state
    const [editRequests, setEditRequests] = useState<InspectionEditRequestRecord[]>([]);
    const [reqStatusFilter, setReqStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>(
        'pending'
    );
    const [reqPage, setReqPage] = useState(1);
    const [reqTotalPages, setReqTotalPages] = useState(1);
    const [reqTotalRows, setReqTotalRows] = useState(0);
    const [loadingReqs, setLoadingReqs] = useState(false);

    // Form C Replacement approval tab state
    const [replacementItems, setReplacementItems] = useState<ReplacementRequestRecord[]>([]);
    const [repStatusFilter, setRepStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>(
        'pending'
    );
    const [repDeliveryFilter, setRepDeliveryFilter] = useState<'' | 'not_shipped' | 'shipped'>('');
    const [repPlantFilter, setRepPlantFilter] = useState<'' | 'KIIC' | 'GIIC' | 'CUSTOMER'>(() => {
        const qpTab = searchParams.get('tab');
        const p = searchParams.get('plant');
        if (qpTab === 'replacements' && (p === 'KIIC' || p === 'GIIC' || p === 'CUSTOMER')) return p;
        return '';
    });
    const [repBatchFilter, setRepBatchFilter] = useState<string>(() => searchParams.get('batch_id') || '');
    const [repPage, setRepPage] = useState(1);
    const [repTotalPages, setRepTotalPages] = useState(1);
    const [repTotalRows, setRepTotalRows] = useState(0);
    const [repPendingTotal, setRepPendingTotal] = useState(0);
    const [loadingReps, setLoadingReps] = useState(false);
    const [repQtyDrafts, setRepQtyDrafts] = useState<Record<number, string>>({});
    const [repDocNoteDrafts, setRepDocNoteDrafts] = useState<Record<number, string>>({});
    const [repDeliveryBusyId, setRepDeliveryBusyId] = useState<number | null>(null);
    const [repDocBusyId, setRepDocBusyId] = useState<number | null>(null);
    const [repBusyLineId, setRepBusyLineId] = useState<number | null>(null);
    const [repRejectTarget, setRepRejectTarget] = useState<{
        line_id: number;
        receipt_code: string;
        part_number: string;
    } | null>(null);
    const [repRejectNote, setRepRejectNote] = useState('');

    const [banner, setBanner] = useState<{
        type: 'success' | 'error';
        text: string;
        actionLabel?: string;
        actionPath?: string;
    } | null>(null);

    // Modals
    const [detailModal, setDetailModal] = useState<InspectionBatchDetail | null>(null);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [editModalState, setEditModalState] = useState<{
        mode: 'request_edit' | 'direct_edit';
        batch: InspectionBatchDetail;
    } | null>(null);

    const [deleteTarget, setDeleteTarget] = useState<InspectionListItem | null>(null);
    const [deleteReason, setDeleteReason] = useState('');
    const [deleteBusy, setDeleteBusy] = useState(false);

    const [restoreTarget, setRestoreTarget] = useState<InspectionListItem | null>(null);
    const [restoreNote, setRestoreNote] = useState('');
    const [restoreBusy, setRestoreBusy] = useState(false);

    const [rejectTarget, setRejectTarget] = useState<InspectionEditRequestRecord | null>(null);
    const [rejectNote, setRejectNote] = useState('');
    const [reviewBusyId, setReviewBusyId] = useState<number | null>(null);
    const [modalError, setModalError] = useState<string | null>(null);
    const [tempActionTarget, setTempActionTarget] = useState<TemporaryActionBatchContext | null>(null);

    const detailRef = useRef<HTMLDivElement>(null);
    const deleteRef = useRef<HTMLDivElement>(null);
    const restoreRef = useRef<HTMLDivElement>(null);
    const rejectRef = useRef<HTMLDivElement>(null);
    const repRejectRef = useRef<HTMLDivElement>(null);

    useDialogFocus(detailRef, () => setDetailModal(null), false, Boolean(detailModal));
    useDialogFocus(deleteRef, () => setDeleteTarget(null), deleteBusy, Boolean(deleteTarget));
    useDialogFocus(restoreRef, () => setRestoreTarget(null), restoreBusy, Boolean(restoreTarget));
    useDialogFocus(
        rejectRef,
        () => setRejectTarget(null),
        reviewBusyId !== null,
        Boolean(rejectTarget)
    );
    useDialogFocus(
        repRejectRef,
        () => setRepRejectTarget(null),
        repBusyLineId !== null,
        Boolean(repRejectTarget)
    );

    const loadOptions = useCallback(async (): Promise<IrqOptionsPayload | null> => {
        try {
            const res = await apiRequest<IrqOptionsPayload & { success: boolean }>('/irq/options');
            setOptions(res);
            return res;
        } catch {
            return null;
        }
    }, []);

    const buildExportQuery = useCallback(() => {
        const params = new URLSearchParams();
        if (filterPlant) params.set('plant', filterPlant);
        if (fromDate) params.set('from_date', fromDate);
        if (toDate) params.set('to_date', toDate);
        if (filterAreaId) params.set('working_area_id', filterAreaId);
        if (filterShiftId) params.set('shift_id', filterShiftId);
        if (filterPartQ.trim()) params.set('part_q', filterPartQ.trim());
        if (filterInspectorQ.trim()) params.set('inspector_q', filterInspectorQ.trim());
        if (filterHasNg) params.set('has_ng', filterHasNg);
        if (filterPendingOnly) params.set('pending_approval', 'true');
        if (filterStatus !== 'active') params.set('status', filterStatus);
        return params;
    }, [
        filterPlant,
        fromDate,
        toDate,
        filterAreaId,
        filterShiftId,
        filterPartQ,
        filterInspectorQ,
        filterHasNg,
        filterPendingOnly,
        filterStatus,
    ]);

    const handleExportHistory = async (fmt: 'xlsx' | 'csv' | 'pdf') => {
        setExportBusy(fmt);
        setBanner(null);
        try {
            const params = buildExportQuery();
            params.set('format', fmt === 'pdf' ? 'json' : fmt);
            const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            const plantTag = filterPlant ? `_${filterPlant.toLowerCase()}` : '';

            if (fmt === 'xlsx' || fmt === 'csv') {
                await downloadAuthenticatedFile(
                    `/inspections/export?${params.toString()}`,
                    `riwayat_inspeksi${plantTag}_${stamp}.${fmt}`
                );
                return;
            }

            const res = await apiRequest<{
                lines: Array<{
                    receipt_code: string;
                    plant: string;
                    working_date: string;
                    shift_name: string;
                    working_area_name: string;
                    qgate_name: string;
                    inspector_name: string;
                    part_number: string;
                    subpart_name: string;
                    method_name: string;
                    total_ok: number;
                    total_ng: number;
                    total_instant_repair: number;
                    defects_summary: string;
                }>;
                plantLabel: string;
            }>(`/inspections/export?${params.toString()}`);

            const rows = res.lines || [];
            const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
            doc.setFillColor(15, 118, 110);
            doc.rect(14, 10, 269, 15, 'F');
            doc.setTextColor(255, 255, 255);
            doc.setFontSize(13);
            doc.setFont('helvetica', 'bold');
            doc.text(
                `SYSTEM-QGATE - RIWAYAT INPUT INSPEKSI${filterPlant ? ` (${filterPlant})` : ''}`,
                18,
                19.5
            );
            doc.setTextColor(51, 65, 85);
            doc.setFontSize(8.5);
            doc.setFont('helvetica', 'normal');
            doc.text(
                `Diekspor: ${new Date().toLocaleString('id-ID')} | Plant: ${filterPlant || 'Semua'} | Total Baris Part: ${rows.length}`,
                14,
                30
            );
            autoTable(doc, {
                startY: 34,
                head: [
                    [
                        '#',
                        'Kode Struk',
                        'Tanggal',
                        'Plant',
                        'Shift',
                        'Area Kerja',
                        'Location',
                        'Inspector',
                        'Part Number',
                        'Spesifik Part NG',
                        'Cara Cek',
                        'OK',
                        'NG',
                        'Repair',
                        'Rincian NG',
                    ],
                ],
                body: rows.map((r, idx) => [
                    idx + 1,
                    r.receipt_code,
                    r.working_date,
                    r.plant,
                    r.shift_name,
                    r.working_area_name,
                    r.qgate_name || '-',
                    r.inspector_name,
                    r.part_number,
                    r.subpart_name || '-',
                    r.method_name,
                    r.total_ok,
                    r.total_ng,
                    r.total_instant_repair,
                    r.defects_summary || '-',
                ]),
                theme: 'striped',
                styles: { fontSize: 7, cellPadding: 1.8 },
                headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
            });
            await saveOrDownloadBlob(
                doc.output('blob'),
                `riwayat_inspeksi${plantTag}_${stamp}.pdf`
            );
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal mengekspor riwayat inspeksi.'),
            });
        } finally {
            setExportBusy(null);
        }
    };

    const fetchList = useCallback(async () => {
        setLoadingList(true);
        try {
            const params = new URLSearchParams({ page: String(page), limit: '20' });
            if (filterPlant) params.set('plant', filterPlant);
            if (fromDate) params.set('from_date', fromDate);
            if (toDate) params.set('to_date', toDate);
            if (filterAreaId) params.set('working_area_id', filterAreaId);
            if (filterShiftId) params.set('shift_id', filterShiftId);
            if (filterPartQ.trim()) params.set('part_q', filterPartQ.trim());
            if (filterInspectorQ.trim()) params.set('inspector_q', filterInspectorQ.trim());
            if (filterHasNg) params.set('has_ng', filterHasNg);
            if (filterTrouble) params.set('trouble_filter', filterTrouble);
            if (filterPendingOnly) params.set('pending_approval', 'true');
            if (filterStatus !== 'active') params.set('status', filterStatus);

            const res = await apiRequest<{
                items: InspectionListItem[];
                pagination: { page: number; limit: number; total: number; total_pages: number };
                actor_capabilities: ActorCapabilities;
            }>(`/inspections?${params.toString()}`);

            setItems(res.items || []);
            setTotalPages(res.pagination?.total_pages || 1);
            setTotalRows(res.pagination?.total || 0);
            if (res.actor_capabilities) setCapabilities(res.actor_capabilities);
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal memuat riwayat inspeksi.'),
            });
        } finally {
            setLoadingList(false);
        }
    }, [
        page,
        filterPlant,
        fromDate,
        toDate,
        filterAreaId,
        filterShiftId,
        filterPartQ,
        filterInspectorQ,
        filterHasNg,
        filterTrouble,
        filterPendingOnly,
        filterStatus,
    ]);

    const fetchEditRequests = useCallback(async () => {
        setLoadingReqs(true);
        try {
            const params = new URLSearchParams({
                page: String(reqPage),
                limit: '20',
                status: reqStatusFilter,
            });
            if (filterPlant) params.set('plant', filterPlant);
            const res = await apiRequest<{
                items: InspectionEditRequestRecord[];
                pagination: { page: number; total: number; total_pages: number };
            }>(`/inspections/edit-requests?${params.toString()}`);
            setEditRequests(res.items || []);
            setReqTotalPages(res.pagination?.total_pages || 1);
            setReqTotalRows(res.pagination?.total || 0);
        } catch (err) {
            setBanner({
                type: 'error',
                text:
                    err instanceof Error
                        ? err.message
                        : 'Gagal memuat antrean pengajuan perubahan.',
            });
        } finally {
            setLoadingReqs(false);
        }
    }, [reqPage, reqStatusFilter, filterPlant]);

    const fetchReplacementRequests = useCallback(async () => {
        setLoadingReps(true);
        try {
            const params = new URLSearchParams({
                page: String(repPage),
                limit: '20',
                status: repStatusFilter,
            });
            if (repPlantFilter) params.set('plant', repPlantFilter);
            if (repDeliveryFilter) params.set('delivery_status', repDeliveryFilter);
            if (repBatchFilter) params.set('batch_id', repBatchFilter);
            const res = await apiRequest<{
                items: ReplacementRequestRecord[];
                pending_total: number;
                pagination: { page: number; total: number; total_pages: number };
            }>(`/inspections/replacements?${params.toString()}`);
            setReplacementItems(res.items || []);
            setRepTotalPages(res.pagination?.total_pages || 1);
            setRepTotalRows(res.pagination?.total || 0);
            setRepPendingTotal(res.pending_total || 0);
        } catch (err) {
            setBanner({
                type: 'error',
                text:
                    err instanceof Error
                        ? err.message
                        : 'Gagal memuat daftar permintaan part pengganti.',
            });
        } finally {
            setLoadingReps(false);
        }
    }, [repPage, repStatusFilter, repDeliveryFilter, repPlantFilter, repBatchFilter]);

    useEffect(() => {
        const qpTab = searchParams.get('tab');
        if (qpTab === 'approvals') setActiveTab('approvals');
        else if (qpTab === 'replacements') setActiveTab('replacements');
        const qpPlant = searchParams.get('plant');
        if (qpPlant === 'KIIC' || qpPlant === 'GIIC' || qpPlant === 'CUSTOMER') {
            if (qpTab === 'replacements') {
                setRepPlantFilter(qpPlant);
            } else {
                setFilterPlant(qpPlant);
            }
        }
        const qpBatchId = searchParams.get('batch_id');
        if (qpBatchId) setRepBatchFilter(qpBatchId);
    }, [searchParams]);

    useEffect(() => {
        void loadOptions();
    }, [loadOptions]);

    useEffect(() => {
        void fetchList();
    }, [fetchList]);

    useEffect(() => {
        void fetchEditRequests();
    }, [fetchEditRequests]);

    useEffect(() => {
        void fetchReplacementRequests();
    }, [fetchReplacementRequests]);

    // Auto-refresh history & approval queue when app/tab returns to foreground (APK & Web)
    useEffect(() => {
        const refreshAll = () => {
            void fetchList();
            void fetchEditRequests();
            void fetchReplacementRequests();
            triggerNotificationsRefresh();
        };
        const onVis = () => {
            if (!document.hidden) refreshAll();
        };
        document.addEventListener('visibilitychange', onVis);
        let appHandlePromise: Promise<{ remove: () => Promise<void> }> | null = null;
        if (isNativeAndroid()) {
            appHandlePromise = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
                if (isActive) refreshAll();
            });
        }
        return () => {
            document.removeEventListener('visibilitychange', onVis);
            if (appHandlePromise) {
                void appHandlePromise.then((h) => h.remove()).catch(() => {});
            }
        };
    }, [fetchList, fetchEditRequests, fetchReplacementRequests]);

    const openDetail = async (id: number, targetMode?: 'request_edit' | 'direct_edit') => {
        setLoadingDetail(true);
        try {
            const res = await apiRequest<{ item: InspectionBatchDetail }>(`/inspections/${id}`);
            if (targetMode) {
                const loadedOptions = options || (await loadOptions());
                if (!loadedOptions) {
                    setBanner({
                        type: 'error',
                        text: 'Gagal memuat referensi master untuk form edit. Silakan coba lagi.',
                    });
                    return;
                }
                setEditModalState({ mode: targetMode, batch: res.item });
            } else {
                setDetailModal(res.item);
            }
        } catch (err) {
            setBanner({
                type: 'error',
                text: err instanceof Error ? err.message : 'Gagal mengambil detail inspeksi.',
            });
        } finally {
            setLoadingDetail(false);
        }
    };

    const handleToggleTrouble = async (
        batchId: number,
        receiptCode: string,
        currentlyRegistered: boolean
    ) => {
        if (troubleBusyId !== null) return;
        setTroubleBusyId(batchId);
        setBanner(null);
        try {
            const res = await apiRequest<{
                registered: boolean;
                item?: { id: number; status: string; severity: string; title: string; pic_name: string; registered_at: string } | null;
                message?: string;
            }>('/trouble/toggle', {
                method: 'POST',
                body: JSON.stringify({ batch_id: batchId, register: !currentlyRegistered }),
            });
            setItems((prev) =>
                prev.map((it) =>
                    it.id === batchId
                        ? {
                              ...it,
                              trouble_registration_id: res.registered ? res.item?.id ?? 1 : null,
                              trouble_status: res.registered ? res.item?.status ?? 'open' : null,
                              trouble_severity: res.registered ? res.item?.severity ?? 'medium' : null,
                          }
                        : it
                )
            );
            setDetailModal((prev) =>
                prev && prev.id === batchId
                    ? {
                          ...prev,
                          trouble_registration: res.registered && res.item ? res.item : null,
                      }
                    : prev
            );
            setBanner({
                type: 'success',
                text:
                    res.message ||
                    (res.registered
                        ? `Batch ${receiptCode} berhasil ditandai masuk ke Trouble Registration.`
                        : `Batch ${receiptCode} dilepas dari daftar Trouble Registration.`),
                ...(res.registered
                    ? { actionLabel: 'Buka Trouble Registration', actionPath: '/trouble-registration' }
                    : {}),
            });
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal memperbarui tanda Trouble Registration.'),
            });
        } finally {
            setTroubleBusyId(null);
        }
    };

    const handleSoftDelete = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!deleteTarget || deleteBusy) return;
        setModalError(null);
        if (deleteReason.trim().length < 5) {
            setModalError('Alasan penghapusan wajib diisi minimal 5 karakter.');
            return;
        }
        setDeleteBusy(true);
        try {
            await apiRequest(`/inspections/${deleteTarget.id}`, {
                method: 'DELETE',
                body: JSON.stringify({ reason: deleteReason.trim() }),
            });
            setBanner({
                type: 'success',
                text: `Data ${deleteTarget.receipt_code} dipindahkan ke status terhapus (soft delete) dengan jejak audit.`,
            });
            setDeleteTarget(null);
            setDeleteReason('');
            setModalError(null);
            await Promise.all([fetchList(), fetchEditRequests()]);
        } catch (err) {
            setModalError(err instanceof Error ? err.message : 'Gagal menghapus data inspeksi.');
        } finally {
            setDeleteBusy(false);
        }
    };

    const handleRestore = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!restoreTarget || restoreBusy) return;
        setModalError(null);
        setRestoreBusy(true);
        try {
            await apiRequest(`/inspections/${restoreTarget.id}/restore`, {
                method: 'POST',
                body: JSON.stringify({ reason: restoreNote.trim() }),
            });
            setBanner({
                type: 'success',
                text: `Data ${restoreTarget.receipt_code} berhasil dipulihkan menjadi aktif.`,
            });
            setRestoreTarget(null);
            setRestoreNote('');
            setModalError(null);
            await fetchList();
        } catch (err) {
            setModalError(err instanceof Error ? err.message : 'Gagal memulihkan data inspeksi.');
        } finally {
            setRestoreBusy(false);
        }
    };

    const handleApproveRequest = async (reqId: number) => {
        if (reviewBusyId !== null) return;
        setReviewBusyId(reqId);
        try {
            await apiRequest(`/inspections/edit-requests/${reqId}/approve`, {
                method: 'POST',
                body: JSON.stringify({}),
            });
            setBanner({
                type: 'success',
                text: 'Perubahan disetujui. Data aktif inspeksi dan audit log berhasil diperbarui.',
            });
            await Promise.all([fetchEditRequests(), fetchList()]);
            triggerNotificationsRefresh();
        } catch (err) {
            setBanner({
                type: 'error',
                text:
                    err instanceof ApiError
                        ? err.message
                        : 'Gagal menyetujui pengajuan perubahan.',
            });
        } finally {
            setReviewBusyId(null);
        }
    };

    const handleRejectRequest = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!rejectTarget || reviewBusyId !== null) return;
        setModalError(null);
        if (rejectNote.trim().length < 5) {
            setModalError('Catatan penolakan wajib diisi minimal 5 karakter.');
            return;
        }
        setReviewBusyId(rejectTarget.id);
        try {
            await apiRequest(`/inspections/edit-requests/${rejectTarget.id}/reject`, {
                method: 'POST',
                body: JSON.stringify({ review_note: rejectNote.trim() }),
            });
            setBanner({
                type: 'success',
                text: `Pengajuan untuk ${rejectTarget.receipt_code || '#' + rejectTarget.batch_id} ditolak. Data aktif tetap utuh.`,
            });
            setRejectTarget(null);
            setRejectNote('');
            setModalError(null);
            await Promise.all([fetchEditRequests(), fetchList()]);
            triggerNotificationsRefresh();
        } catch (err) {
            setModalError(err instanceof Error ? err.message : 'Gagal menolak pengajuan.');
        } finally {
            setReviewBusyId(null);
        }
    };

    const handleApproveReplacement = async (lineId: number, defaultQty: number) => {
        if (repBusyLineId !== null) return;
        const draftVal = repQtyDrafts[lineId];
        const qtyToSend =
            draftVal !== undefined && draftVal.trim() !== ''
                ? /^\d+$/.test(draftVal.trim())
                    ? Number(draftVal.trim())
                    : -1
                : defaultQty;
        if (qtyToSend < 1) {
            setBanner({
                type: 'error',
                text: 'Qty part pengganti harus berupa angka bulat minimal 1.',
            });
            return;
        }
        setRepBusyLineId(lineId);
        try {
            const res = await apiRequest<{
                approved_by_name?: string;
                receipt_code?: string;
                batch_id?: number;
            }>(`/inspections/replacements/${lineId}/approve`, {
                method: 'POST',
                body: JSON.stringify({ qty: qtyToSend }),
            });
            setBanner({
                type: 'success',
                text: `Permintaan part pengganti ${res.receipt_code || ''} (${qtyToSend} pcs) disetujui oleh ${res.approved_by_name || 'Approver'}.`,
            });
            setRepQtyDrafts((prev) => {
                const next = { ...prev };
                delete next[lineId];
                return next;
            });
            await Promise.all([fetchReplacementRequests(), fetchList()]);
            if (detailModal && res.batch_id && detailModal.id === res.batch_id) {
                void openDetail(detailModal.id);
            }
            triggerNotificationsRefresh();
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal menyetujui permintaan part pengganti.'),
            });
        } finally {
            setRepBusyLineId(null);
        }
    };

    const handleRejectReplacement = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!repRejectTarget || repBusyLineId !== null) return;
        setModalError(null);
        if (repRejectNote.trim().length < 5) {
            setModalError('Alasan penolakan wajib diisi minimal 5 karakter.');
            return;
        }
        setRepBusyLineId(repRejectTarget.line_id);
        try {
            const res = await apiRequest<{
                approved_by_name?: string;
                batch_id?: number;
            }>(`/inspections/replacements/${repRejectTarget.line_id}/reject`, {
                method: 'POST',
                body: JSON.stringify({ review_note: repRejectNote.trim() }),
            });
            setBanner({
                type: 'success',
                text: `Permintaan pengganti untuk ${repRejectTarget.receipt_code} (${repRejectTarget.part_number}) ditolak oleh ${res.approved_by_name || 'Approver'}.`,
            });
            setRepRejectTarget(null);
            setRepRejectNote('');
            setModalError(null);
            await Promise.all([fetchReplacementRequests(), fetchList()]);
            if (detailModal && res.batch_id && detailModal.id === res.batch_id) {
                void openDetail(detailModal.id);
            }
            triggerNotificationsRefresh();
        } catch (err) {
            setModalError(toFriendlyErrorMessage(err, 'Gagal menolak permintaan pengganti.'));
        } finally {
            setRepBusyLineId(null);
        }
    };

    const handleToggleDeliveryStatus = async (
        lineId: number,
        batchId: number,
        nextStatus: 'shipped' | 'not_shipped'
    ) => {
        if (repDeliveryBusyId !== null) return;
        setRepDeliveryBusyId(lineId);
        try {
            await apiRequest(`/inspections/replacements/${lineId}/delivery`, {
                method: 'PATCH',
                body: JSON.stringify({
                    delivery_status: nextStatus,
                    delivery_note: (repDocNoteDrafts[lineId] || '').trim() || undefined,
                }),
            });
            setBanner({
                type: 'success',
                text:
                    nextStatus === 'shipped'
                        ? 'Status pengiriman part pengganti diperbarui menjadi Sudah Dikirim.'
                        : 'Status pengiriman dikembalikan menjadi Belum Dikirim.',
            });
            await Promise.all([fetchReplacementRequests(), fetchList()]);
            if (detailModal && detailModal.id === batchId) {
                void openDetail(detailModal.id);
            }
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal memperbarui status pengiriman part pengganti.'),
            });
        } finally {
            setRepDeliveryBusyId(null);
        }
    };

    const handleUploadReplacementDocs = async (
        lineId: number,
        batchId: number,
        existingCount: number,
        fileList: FileList | null
    ) => {
        if (!fileList || fileList.length === 0 || repDocBusyId !== null) return;
        const remaining = Math.max(0, 5 - existingCount);
        if (remaining <= 0) {
            setBanner({
                type: 'error',
                text: 'Maksimal 5 file surat jalan per permintaan pengganti sudah tercapai.',
            });
            return;
        }
        const picked = Array.from(fileList).slice(0, remaining);
        if (fileList.length > remaining) {
            setBanner({
                type: 'error',
                text: `Sisa kuota surat jalan tinggal ${remaining} file (maksimal 5 file per permintaan). Hanya ${remaining} file pertama yang akan diunggah.`,
            });
        }
        setRepDocBusyId(lineId);
        try {
            const fd = new FormData();
            for (const f of picked) {
                fd.append('files', f, f.name);
            }
            const noteVal = (repDocNoteDrafts[lineId] || '').trim();
            if (noteVal) fd.append('note', noteVal);

            const res = await fetch(resolveApiUrl(`/inspections/replacements/${lineId}/documents`), {
                method: 'POST',
                headers: buildClientHeaders(),
                body: fd,
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(json?.message || 'Gagal mengunggah dokumen surat jalan.');
            }
            setRepDocNoteDrafts((prev) => ({ ...prev, [lineId]: '' }));
            setBanner({
                type: 'success',
                text: `${picked.length} file surat jalan berhasil diunggah (${existingCount + picked.length}/5).`,
            });
            await fetchReplacementRequests();
            if (detailModal && detailModal.id === batchId) {
                void openDetail(detailModal.id);
            }
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal mengunggah dokumen surat jalan.'),
            });
        } finally {
            setRepDocBusyId(null);
        }
    };

    const handleDeleteReplacementDoc = async (lineId: number, batchId: number, docId: string) => {
        if (repDocBusyId !== null) return;
        setRepDocBusyId(lineId);
        try {
            await apiRequest(`/inspections/replacements/${lineId}/documents/${encodeURIComponent(docId)}`, {
                method: 'DELETE',
            });
            setBanner({
                type: 'success',
                text: 'File surat jalan berhasil dihapus.',
            });
            await fetchReplacementRequests();
            if (detailModal && detailModal.id === batchId) {
                void openDetail(detailModal.id);
            }
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal menghapus file surat jalan.'),
            });
        } finally {
            setRepDocBusyId(null);
        }
    };

    const handleOpenReplacementDoc = async (lineId: number, docId: string, originalName: string, mimeType: string) => {
        try {
            const url = `/inspections/replacements/${lineId}/documents/${encodeURIComponent(docId)}`;
            const isPreviewable = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(mimeType);
            if (isPreviewable && !isNativeAndroid()) {
                const res = await fetch(resolveApiUrl(url), { headers: buildClientHeaders() });
                if (!res.ok) throw new Error('Gagal membuka dokumen surat jalan.');
                const blob = await res.blob();
                const objUrl = URL.createObjectURL(blob);
                window.open(objUrl, '_blank', 'noopener,noreferrer');
                window.setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
            } else {
                await downloadAuthenticatedFile(url, originalName);
            }
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal membuka/mengunduh dokumen surat jalan.'),
            });
        }
    };

    const formatDocSize = (bytes: number) => {
        if (!bytes) return '0 KB';
        if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    const renderReplacementDeliveryPanel = (
        lineId: number,
        batchId: number,
        rep: LineReplacementDraft,
        canManageDelivery: boolean
    ) => {
        if (!rep.requested) return null;
        const isShipped = rep.delivery_status === 'shipped';
        const docs = rep.documents || [];
        const docCount = docs.length;
        const remainingSlots = Math.max(0, 5 - docCount);
        const isDeliveryBusy = repDeliveryBusyId === lineId;
        const isDocBusy = repDocBusyId === lineId;

        return (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/55 p-3 space-y-2.5">
                {/* Status Pengiriman + Toggle untuk Admin QC / SPV / Super Admin */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                isShipped
                                    ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300'
                                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                        >
                            <Truck className="w-3 h-3" />
                            {isShipped ? 'Sudah Dikirim' : 'Belum Dikirim'}
                        </span>
                        {isShipped && rep.shipped_by_name && (
                            <span className="text-[11px] text-slate-600 dark:text-slate-300">
                                oleh <strong>{rep.shipped_by_name}</strong>
                                {rep.shipped_at ? ` · ${formatDateTime(rep.shipped_at)}` : ''}
                            </span>
                        )}
                        {rep.delivery_note && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                · Catatan: {rep.delivery_note}
                            </span>
                        )}
                    </div>
                    {canManageDelivery && (
                        <button
                            type="button"
                            disabled={isDeliveryBusy}
                            onClick={() =>
                                void handleToggleDeliveryStatus(
                                    lineId,
                                    batchId,
                                    isShipped ? 'not_shipped' : 'shipped'
                                )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer disabled:opacity-60 ${
                                isShipped
                                    ? 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    : 'bg-sky-600 hover:bg-sky-500 text-white'
                            }`}
                        >
                            {isDeliveryBusy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                                <Truck className="w-3 h-3" />
                            )}
                            {isShipped ? 'Ubah ke Belum Dikirim' : 'Tandai Sudah Dikirim'}
                        </button>
                    )}
                </div>

                {/* Lampiran Surat Jalan / Dokumen Pengiriman (Maks. 5 File) */}
                <div className="space-y-2 border-t border-slate-200/80 dark:border-slate-800 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            <Paperclip className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                            Lampiran Surat Jalan / Dokumen ({docCount}/5)
                        </span>
                        {canManageDelivery && remainingSlots === 0 && (
                            <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                Batas maksimal 5 file tercapai
                            </span>
                        )}
                    </div>

                    {docs.length > 0 ? (
                        <div className="space-y-1.5">
                            {docs.map((doc, idx) => (
                                <div
                                    key={doc.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px]"
                                >
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-mono text-[10px] font-bold text-teal-700 dark:text-teal-300 shrink-0">
                                                SJ #{idx + 1}
                                            </span>
                                            <span className="font-semibold text-slate-900 dark:text-white truncate">
                                                {doc.original_name}
                                            </span>
                                            <span className="text-[10px] text-slate-400 shrink-0">
                                                ({formatDocSize(doc.file_size)})
                                            </span>
                                        </div>
                                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                            Diunggah oleh {doc.uploaded_by_name} · {formatDateTime(doc.uploaded_at)}
                                            {doc.note ? ` · ${doc.note}` : ''}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                void handleOpenReplacementDoc(
                                                    lineId,
                                                    doc.id,
                                                    doc.original_name,
                                                    doc.mime_type
                                                )
                                            }
                                            className="inline-flex items-center gap-1 rounded-md border border-teal-500/40 px-2 py-1 text-[10px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                                        >
                                            <Download className="w-3 h-3" /> Lihat / Unduh
                                        </button>
                                        {canManageDelivery && (
                                            <button
                                                type="button"
                                                disabled={isDocBusy}
                                                onClick={() =>
                                                    void handleDeleteReplacementDoc(lineId, batchId, doc.id)
                                                }
                                                className="inline-flex items-center gap-0.5 rounded-md border border-rose-500/40 px-2 py-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-50"
                                                title="Hapus surat jalan"
                                            >
                                                <Trash2 className="w-3 h-3" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Belum ada surat jalan / bukti pengiriman yang diunggah.
                        </p>
                    )}

                    {canManageDelivery && remainingSlots > 0 && (
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                            <input
                                type="text"
                                maxLength={300}
                                value={repDocNoteDrafts[lineId] || ''}
                                onChange={(e) =>
                                    setRepDocNoteDrafts((prev) => ({ ...prev, [lineId]: e.target.value }))
                                }
                                placeholder="Catatan surat jalan (opsional, mis. SJ-001 · kirim tahap 1: 5 pcs)..."
                                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                            />
                            <label
                                className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 px-3 py-1.5 text-[11px] font-semibold text-white transition cursor-pointer shrink-0 ${
                                    isDocBusy ? 'opacity-60 pointer-events-none' : ''
                                }`}
                            >
                                {isDocBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                    <Upload className="w-3.5 h-3.5" />
                                )}
                                <span>
                                    Upload Surat Jalan (sisa {remainingSlots})
                                </span>
                                <input
                                    type="file"
                                    multiple
                                    accept="image/*,.pdf,.xlsx,.xls,.docx,.doc,.csv"
                                    className="sr-only"
                                    onChange={(e) => {
                                        void handleUploadReplacementDocs(lineId, batchId, docCount, e.target.files);
                                        e.target.value = '';
                                    }}
                                />
                            </label>
                        </div>
                    )}
                </div>
            </div>
        );
    };

    const pendingCount = editRequests.filter((r) => r.status === 'pending').length;
    const activeAdvancedFilterCount = [
        filterAreaId,
        fromDate,
        toDate,
        filterShiftId,
        filterHasNg,
        filterInspectorQ.trim(),
        filterPendingOnly ? '1' : '',
        filterStatus !== 'active' ? filterStatus : '',
    ].filter(Boolean).length;

    const resetListFilters = () => {
        setFilterPlant('');
        setFilterAreaId('');
        setFromDate('');
        setToDate('');
        setFilterShiftId('');
        setFilterPartQ('');
        setFilterInspectorQ('');
        setFilterHasNg('');
        setFilterTrouble('');
        setFilterPendingOnly(false);
        setFilterStatus('active');
        setPage(1);
    };

    const exportMenuItems = [
        {
            id: 'xlsx',
            label: exportBusy === 'xlsx' ? 'Menyiapkan Excel...' : 'Ekspor ke Excel (.xlsx)',
            description: '2 sheet: Riwayat Batch & Detail Part/NG',
            icon:
                exportBusy === 'xlsx' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-teal-500" />
                ) : (
                    <FileSpreadsheet className="w-4 h-4 text-slate-400" />
                ),
            disabled: exportBusy !== null || totalRows === 0,
            onClick: () => void handleExportHistory('xlsx'),
        },
        {
            id: 'csv',
            label: exportBusy === 'csv' ? 'Menyiapkan CSV...' : 'Ekspor ke CSV (.csv)',
            description: 'Format datar untuk olah data cepat',
            icon:
                exportBusy === 'csv' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-teal-500" />
                ) : (
                    <Download className="w-4 h-4 text-slate-400" />
                ),
            disabled: exportBusy !== null || totalRows === 0,
            onClick: () => void handleExportHistory('csv'),
        },
        {
            id: 'pdf',
            label: exportBusy === 'pdf' ? 'Menyiapkan PDF...' : 'Ekspor ke PDF (.pdf)',
            description: 'Laporan cetak landscape A4',
            icon:
                exportBusy === 'pdf' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-teal-500" />
                ) : (
                    <FileText className="w-4 h-4 text-slate-400" />
                ),
            disabled: exportBusy !== null || totalRows === 0,
            onClick: () => void handleExportHistory('pdf'),
        },
    ];

    return (
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 space-y-5">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                        Riwayat Input Inspeksi
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                        {capabilities.can_view_all
                            ? 'Pantau riwayat inspeksi di area akses Anda, setujui pengajuan edit, atau ekspor laporan.'
                            : 'Lihat riwayat inspeksi Anda sendiri dan ajukan koreksi dalam batas waktu 24 jam.'}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(capabilities.can_register_trouble || can('trouble.view')) && (
                        <button
                            type="button"
                            onClick={() => navigate('/trouble-registration')}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-950/50 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200 transition"
                        >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Trouble Registration</span>
                        </button>
                    )}
                    <DropdownMenu
                        label={exportBusy ? 'Mengekspor...' : 'Ekspor'}
                        icon={
                            exportBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500" />
                            ) : (
                                <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                            )
                        }
                        disabled={exportBusy !== null || totalRows === 0}
                        items={exportMenuItems}
                        menuWidthClass="w-60"
                    />
                    {can('inspection.create') && (
                        <button
                            type="button"
                            onClick={() => navigate('/inspections/new')}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 px-3.5 py-2 text-xs font-semibold text-white transition"
                        >
                            <Plus className="w-4 h-4" />
                            <span>Input Inspeksi</span>
                        </button>
                    )}
                </div>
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
                    <div className="flex flex-wrap items-center gap-2">
                        {banner.type === 'success' ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                            <AlertCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{banner.text}</span>
                        {banner.actionLabel && banner.actionPath && (
                            <button
                                type="button"
                                onClick={() => navigate(banner.actionPath!)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"
                            >
                                <span>{banner.actionLabel}</span>
                                <ExternalLink className="w-3 h-3" />
                            </button>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={() => setBanner(null)}
                        className="p-1 opacity-70 hover:opacity-100"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}

            {/* Clean Underline Tabs */}
            <div className="flex items-center gap-5 border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar">
                <button
                    type="button"
                    onClick={() => setActiveTab('list')}
                    className={`pb-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors ${
                        activeTab === 'list'
                            ? 'border-teal-600 dark:border-teal-400 text-teal-700 dark:text-teal-300'
                            : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                >
                    Daftar Inspeksi{' '}
                    <span className="ml-1 font-mono text-[11px] opacity-75">({totalRows})</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('replacements')}
                    className={`pb-2.5 inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                        activeTab === 'replacements'
                            ? 'border-amber-600 dark:border-amber-400 text-amber-700 dark:text-amber-300'
                            : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                >
                    <PackagePlus className="w-3.5 h-3.5" />
                    <span>Permintaan Pengganti</span>
                    {repPendingTotal > 0 && (
                        <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">
                            {repPendingTotal}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('approvals')}
                    className={`pb-2.5 inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors ${
                        activeTab === 'approvals'
                            ? 'border-teal-600 dark:border-teal-400 text-teal-700 dark:text-teal-300'
                            : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                >
                    <span>
                        {capabilities.can_approve
                            ? 'Antrean Approval'
                            : 'Pengajuan Edit Saya'}
                    </span>
                    {reqStatusFilter === 'pending' && reqTotalRows > 0 && (
                        <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">
                            {pendingCount || reqTotalRows}
                        </span>
                    )}
                </button>
            </div>

            {activeTab === 'list' ? (
                <div className="space-y-4">
                    {/* Compact Filter Toolbar + Collapsible Advanced Filters */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                            <div className="relative flex-1 min-w-0">
                                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    aria-label="Cari Receipt atau Part Number"
                                    value={filterPartQ}
                                    onChange={(e) => {
                                        setFilterPartQ(e.target.value);
                                        setPage(1);
                                    }}
                                    placeholder="Cari kode struk, part number, atau model..."
                                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700/90 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                                />
                            </div>

                            <div className="flex items-center gap-2">
                                <select
                                    aria-label="Filter Plant"
                                    value={filterPlant}
                                    onChange={(e) => {
                                        setFilterPlant(e.target.value as '' | 'KIIC' | 'GIIC' | 'CUSTOMER');
                                        setPage(1);
                                    }}
                                    className="flex-1 sm:flex-none rounded-lg border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-700 dark:text-slate-200"
                                >
                                    <option value="">Semua Plant</option>
                                    <option value="KIIC">KIIC</option>
                                    <option value="GIIC">GIIC</option>
                                    <option value="CUSTOMER">Customer</option>
                                </select>

                                {capabilities.can_register_trouble && (
                                    <select
                                        aria-label="Filter Status Trouble"
                                        value={filterTrouble}
                                        onChange={(e) => {
                                            setFilterTrouble(
                                                e.target.value as '' | 'registered' | 'unregistered'
                                            );
                                            setPage(1);
                                        }}
                                        className="flex-1 sm:flex-none rounded-lg border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-700 dark:text-slate-200"
                                    >
                                        <option value="">Semua Trouble</option>
                                        <option value="registered">Terdaftar Trouble</option>
                                        <option value="unregistered">Belum Ditandai Trouble</option>
                                    </select>
                                )}

                                <button
                                    type="button"
                                    onClick={() => setShowAdvancedFilters((v) => !v)}
                                    aria-expanded={showAdvancedFilters}
                                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition shrink-0 ${
                                        showAdvancedFilters || activeAdvancedFilterCount > 0
                                            ? 'border-teal-500/60 bg-teal-50 dark:bg-teal-500/10 text-teal-700 dark:text-teal-300'
                                            : 'border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <SlidersHorizontal className="w-3.5 h-3.5" />
                                    <span>Filter</span>
                                    {activeAdvancedFilterCount > 0 && (
                                        <span className="rounded-full bg-teal-600 text-white px-1.5 py-0.2 text-[10px] font-bold">
                                            {activeAdvancedFilterCount}
                                        </span>
                                    )}
                                </button>

                                {(activeAdvancedFilterCount > 0 || filterPlant || filterPartQ || filterTrouble) && (
                                    <button
                                        type="button"
                                        onClick={resetListFilters}
                                        title="Reset semua filter"
                                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700/90 text-slate-500 hover:text-slate-900 dark:hover:text-white transition shrink-0"
                                    >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>

                        {showAdvancedFilters && (
                            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <div className="space-y-1">
                                    <label className="text-[11px] font-medium text-slate-500">Area Kerja</label>
                                    <select
                                        value={filterAreaId}
                                        onChange={(e) => {
                                            setFilterAreaId(e.target.value);
                                            setPage(1);
                                        }}
                                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                                    >
                                        <option value="">Semua Area Izin</option>
                                        {(options?.working_areas || []).map((a) => (
                                            <option key={a.id} value={a.id}>
                                                {a.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[11px] font-medium text-slate-500">Dari Tanggal</label>
                                    <input
                                        type="date"
                                        value={fromDate}
                                        onChange={(e) => {
                                            setFromDate(e.target.value);
                                            setPage(1);
                                        }}
                                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[11px] font-medium text-slate-500">Sampai Tanggal</label>
                                    <input
                                        type="date"
                                        value={toDate}
                                        onChange={(e) => {
                                            setToDate(e.target.value);
                                            setPage(1);
                                        }}
                                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[11px] font-medium text-slate-500">Shift</label>
                                    <select
                                        value={filterShiftId}
                                        onChange={(e) => {
                                            setFilterShiftId(e.target.value);
                                            setPage(1);
                                        }}
                                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                                    >
                                        <option value="">Semua Shift</option>
                                        {(options?.shifts || []).map((s) => (
                                            <option key={s.id} value={s.id}>
                                                {s.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[11px] font-medium text-slate-500">Status NG</label>
                                    <select
                                        value={filterHasNg}
                                        onChange={(e) => {
                                            setFilterHasNg(e.target.value);
                                            setPage(1);
                                        }}
                                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                                    >
                                        <option value="">Semua (OK &amp; NG)</option>
                                        <option value="true">Ada NG (&gt; 0)</option>
                                        <option value="false">Zero NG</option>
                                    </select>
                                </div>

                                {capabilities.can_view_all && (
                                    <div className="space-y-1">
                                        <label className="text-[11px] font-medium text-slate-500">Cari Inspector</label>
                                        <input
                                            type="text"
                                            value={filterInspectorQ}
                                            onChange={(e) => {
                                                setFilterInspectorQ(e.target.value);
                                                setPage(1);
                                            }}
                                            placeholder="Nama / username..."
                                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                                        />
                                    </div>
                                )}

                                {capabilities.is_super_admin ? (
                                    <div className="space-y-1">
                                        <label className="text-[11px] font-medium text-slate-500">
                                            Status Data (Super Admin)
                                        </label>
                                        <select
                                            value={filterStatus}
                                            onChange={(e) => {
                                                setFilterStatus(
                                                    e.target.value as 'active' | 'deleted' | 'all'
                                                );
                                                setPage(1);
                                            }}
                                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                                        >
                                            <option value="active">Aktif Saja</option>
                                            <option value="deleted">Terhapus (Soft Delete)</option>
                                            <option value="all">Semua Status</option>
                                        </select>
                                    </div>
                                ) : (
                                    <div className="flex items-end pb-2">
                                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={filterPendingOnly}
                                                onChange={(e) => {
                                                    setFilterPendingOnly(e.target.checked);
                                                    setPage(1);
                                                }}
                                                className="rounded border-slate-400 text-teal-600 focus:ring-teal-500"
                                            />
                                            Hanya Menunggu Approval
                                        </label>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Responsive Container: Mobile Cards + Desktop Table */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
                        {/* Mobile Card List (Honeywell EDA52 / Phone) */}
                        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                            {loadingList ? (
                                <DetailCardsSkeleton count={4} label="Memuat riwayat inspeksi..." className="p-3.5 space-y-3" />
                            ) : items.length === 0 ? (
                                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                                    Belum ada data inspeksi yang cocok dengan filter ini.
                                </div>
                            ) : (
                                items.map((row) => (
                                    <div
                                        key={row.id}
                                        className={`p-3.5 space-y-2.5 ${row.status === 'deleted' ? 'opacity-70' : ''}`}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-300">
                                                        {row.receipt_code}
                                                    </span>
                                                    {row.plant && (
                                                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                                            {row.plant}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                    {row.working_date} · {row.shift_name}
                                                </p>
                                            </div>
                                            <div className="flex flex-col items-end gap-1 shrink-0">
                                                {row.status === 'deleted' ? (
                                                    <span className="rounded-full bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                                                        Terhapus
                                                    </span>
                                                ) : (
                                                    <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                                        Aktif
                                                    </span>
                                                )}
                                                {row.pending_edit_request_id && (
                                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                                        <Clock className="w-2.5 h-2.5" /> Approval
                                                    </span>
                                                )}
                                                {(row.replacement_count || 0) > 0 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setRepBatchFilter(String(row.id));
                                                            setRepPlantFilter('');
                                                            setRepStatusFilter(
                                                                (row.pending_replacement_count || 0) > 0 ? 'pending' : 'all'
                                                            );
                                                            setRepPage(1);
                                                            setActiveTab('replacements');
                                                        }}
                                                        className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                                                            (row.pending_replacement_count || 0) > 0
                                                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                                                : 'bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                                                        }`}
                                                    >
                                                        <PackagePlus className="w-2.5 h-2.5" />
                                                        {(row.pending_replacement_count || 0) > 0
                                                            ? `Pengganti (${row.pending_replacement_count})`
                                                            : 'Pengganti'}
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="text-xs text-slate-700 dark:text-slate-200 space-y-0.5">
                                            <div className="font-medium truncate">{row.working_area_name}</div>
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                {row.inspector_name} · {row.part_summary || `${row.line_count} part`}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-3 gap-2 text-center">
                                            <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 py-1.5">
                                                <span className="text-[10px] text-slate-500 block">OK</span>
                                                <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                                    {row.total_ok}
                                                </span>
                                            </div>
                                            <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 py-1.5">
                                                <span className="text-[10px] text-slate-500 block">NG</span>
                                                <span
                                                    className={`text-xs font-mono font-bold ${
                                                        row.total_ng > 0
                                                            ? 'text-rose-600 dark:text-rose-400'
                                                            : 'text-slate-400'
                                                    }`}
                                                >
                                                    {row.total_ng}
                                                </span>
                                            </div>
                                            <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 py-1.5">
                                                <span className="text-[10px] text-slate-500 block">Repair</span>
                                                <span className="text-xs font-mono font-bold text-teal-600 dark:text-teal-400">
                                                    {row.total_instant_repair}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                            {row.can_register_trouble && (
                                                <button
                                                    type="button"
                                                    disabled={troubleBusyId === row.id}
                                                    onClick={() =>
                                                        void handleToggleTrouble(
                                                            row.id,
                                                            row.receipt_code,
                                                            Boolean(row.trouble_registration_id)
                                                        )
                                                    }
                                                    className={`w-full inline-flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-semibold transition ${
                                                        row.trouble_registration_id
                                                            ? 'border-amber-500 bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                                                            : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                                                    }`}
                                                >
                                                    {troubleBusyId === row.id ? (
                                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                    ) : row.trouble_registration_id ? (
                                                        <CheckSquare className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                                    ) : (
                                                        <Square className="w-3.5 h-3.5 text-slate-400" />
                                                    )}
                                                    <span>
                                                        {row.trouble_registration_id
                                                            ? `Terdaftar Trouble (${row.trouble_status || 'open'})`
                                                            : 'Tandai Masuk Trouble Registration'}
                                                    </span>
                                                </button>
                                            )}
                                            {row.can_temp_action && row.status === 'active' && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setTempActionTarget({
                                                            id: row.id,
                                                            receipt_code: row.receipt_code,
                                                            plant: row.plant,
                                                            working_date: row.working_date,
                                                            working_area_id: row.working_area_id,
                                                            working_area_name: row.working_area_name,
                                                            part_summary: row.part_summary,
                                                        })
                                                    }
                                                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/40 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-200"
                                                >
                                                    <ClipboardCheck className="w-3.5 h-3.5" />
                                                    <span>
                                                        Temporary Action
                                                        {(row.temp_action_count || 0) > 0
                                                            ? ` (${row.temp_action_count})`
                                                            : ''}
                                                    </span>
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => void openDetail(row.id)}
                                                disabled={loadingDetail}
                                                className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                                            >
                                                <Eye className="w-3.5 h-3.5" /> Detail
                                            </button>
                                            {row.can_request_edit && (
                                                <button
                                                    type="button"
                                                    onClick={() => void openDetail(row.id, 'request_edit')}
                                                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-amber-500/40 py-2 text-xs font-medium text-amber-700 dark:text-amber-300"
                                                >
                                                    <Edit3 className="w-3.5 h-3.5" /> Ajukan
                                                </button>
                                            )}
                                            {row.can_edit_direct && (
                                                <button
                                                    type="button"
                                                    onClick={() => void openDetail(row.id, 'direct_edit')}
                                                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-teal-500/40 py-2 text-xs font-medium text-teal-700 dark:text-teal-300"
                                                >
                                                    <Edit3 className="w-3.5 h-3.5" /> Edit
                                                </button>
                                            )}
                                            {row.can_delete && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setModalError(null);
                                                        setDeleteTarget(row);
                                                        setDeleteReason('');
                                                    }}
                                                    className="px-3 py-2 rounded-lg border border-rose-500/40 text-xs font-medium text-rose-600 dark:text-rose-400"
                                                    title="Hapus"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                            {row.can_restore && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setModalError(null);
                                                        setRestoreTarget(row);
                                                        setRestoreNote('');
                                                    }}
                                                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-indigo-500/40 py-2 text-xs font-medium text-indigo-600 dark:text-indigo-300"
                                                >
                                                    <RotateCcw className="w-3.5 h-3.5" /> Pulihkan
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Desktop Table */}
                        <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                        <th className="px-4 py-3 font-semibold">Kode & Tanggal</th>
                                        <th className="px-4 py-3 font-semibold">Area & Shift</th>
                                        <th className="px-4 py-3 font-semibold">Inspector</th>
                                        <th className="px-4 py-3 font-semibold">Part Diperiksa</th>
                                        <th className="px-4 py-3 font-semibold text-right">
                                            OK / NG / Repair
                                        </th>
                                        <th className="px-4 py-3 font-semibold">Status</th>
                                        <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {loadingList ? (
                                        <TableRowsSkeleton rows={6} columns={7} label="Memuat riwayat inspeksi..." />
                                    ) : items.length === 0 ? (
                                        <tr>
                                            <td
                                                colSpan={7}
                                                className="px-4 py-10 text-center text-slate-500 dark:text-slate-400"
                                            >
                                                Belum ada data inspeksi yang cocok dengan filter ini.
                                            </td>
                                        </tr>
                                    ) : (
                                        items.map((row) => (
                                            <tr
                                                key={row.id}
                                                className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/30 ${
                                                    row.status === 'deleted' ? 'opacity-75' : ''
                                                }`}
                                            >
                                                <td className="px-4 py-3 whitespace-nowrap">
                                                    <div className="font-mono font-bold text-teal-700 dark:text-teal-300">
                                                        {row.receipt_code}
                                                    </div>
                                                    <div className="text-slate-500 dark:text-slate-400">
                                                        {row.working_date}
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <div className="font-medium text-slate-900 dark:text-slate-100">
                                                        {row.working_area_name}
                                                    </div>
                                                    <div className="text-slate-500 dark:text-slate-400">
                                                        {row.shift_name} · {row.inspection_type_name}
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3 whitespace-nowrap">
                                                    <div className="font-medium text-slate-900 dark:text-slate-100">
                                                        {row.inspector_name}
                                                    </div>
                                                    {row.inspector_username && (
                                                        <div className="text-[11px] text-slate-400">
                                                            @{row.inspector_username}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 max-w-xs">
                                                    <div className="font-mono text-slate-800 dark:text-slate-200 truncate">
                                                        {row.part_summary || '-'}
                                                    </div>
                                                    <div className="text-[11px] text-slate-400">
                                                        {row.line_count} baris part
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3 text-right whitespace-nowrap font-mono">
                                                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                                        {row.total_ok}
                                                    </span>
                                                    {' / '}
                                                    <span
                                                        className={`font-semibold ${
                                                            row.total_ng > 0
                                                                ? 'text-rose-600 dark:text-rose-400'
                                                                : 'text-slate-400'
                                                        }`}
                                                    >
                                                        {row.total_ng}
                                                    </span>
                                                    {' / '}
                                                    <span className="text-teal-600 dark:text-teal-400 font-semibold">
                                                        {row.total_instant_repair}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3 whitespace-nowrap">
                                                    <div className="flex flex-col gap-1 items-start">
                                                        {row.status === 'deleted' ? (
                                                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                                                                Terhapus
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                                                Aktif
                                                            </span>
                                                        )}
                                                        {row.pending_edit_request_id && (
                                                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                                                <Clock className="w-3 h-3" /> Menunggu Approval
                                                            </span>
                                                        )}
                                                        {(row.replacement_count || 0) > 0 && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setRepBatchFilter(String(row.id));
                                                                    setRepPlantFilter('');
                                                                    setRepStatusFilter(
                                                                        (row.pending_replacement_count || 0) > 0 ? 'pending' : 'all'
                                                                    );
                                                                    setRepPage(1);
                                                                    setActiveTab('replacements');
                                                                }}
                                                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold cursor-pointer hover:ring-1 hover:ring-amber-500/50 ${
                                                                    (row.pending_replacement_count || 0) > 0
                                                                        ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                                                        : 'bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                                                                }`}
                                                            >
                                                                <PackagePlus className="w-3 h-3" />
                                                                {(row.pending_replacement_count || 0) > 0
                                                                    ? `Pengganti Pending (${row.pending_replacement_count})`
                                                                    : `Pengganti (${row.replacement_count})`}
                                                            </button>
                                                        )}
                                                        {row.trouble_registration_id && (
                                                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                                                                <AlertTriangle className="w-3 h-3" /> Trouble ({row.trouble_status || 'open'})
                                                            </span>
                                                        )}
                                                        {row.client_submitted_at && (
                                                            <span
                                                                title={`Waktu input asli di perangkat: ${formatDateTime(row.client_submitted_at)}`}
                                                                className="inline-flex items-center gap-1 rounded-full bg-indigo-100 dark:bg-indigo-950/60 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300"
                                                            >
                                                                <CloudUpload className="w-2.5 h-2.5" /> Jam Input Asli
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1">
                                                        {row.can_register_trouble && (
                                                            <button
                                                                type="button"
                                                                disabled={troubleBusyId === row.id}
                                                                onClick={() =>
                                                                    void handleToggleTrouble(
                                                                        row.id,
                                                                        row.receipt_code,
                                                                        Boolean(row.trouble_registration_id)
                                                                    )
                                                                }
                                                                title={
                                                                    row.trouble_registration_id
                                                                        ? 'Sudah terdaftar di Trouble Registration (klik untuk melepas)'
                                                                        : 'Tandai riwayat ini masuk ke Trouble Registration'
                                                                }
                                                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                                                                    row.trouble_registration_id
                                                                        ? 'border-amber-500 bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 hover:bg-amber-200/80'
                                                                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-300'
                                                                }`}
                                                            >
                                                                {troubleBusyId === row.id ? (
                                                                    <Loader2 className="w-3 h-3 animate-spin" />
                                                                ) : row.trouble_registration_id ? (
                                                                    <CheckSquare className="w-3 h-3" />
                                                                ) : (
                                                                    <Square className="w-3 h-3" />
                                                                )}
                                                                <span>{row.trouble_registration_id ? 'Trouble' : 'Tandai Trouble'}</span>
                                                            </button>
                                                        )}
                                                        {row.can_temp_action && row.status === 'active' && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setTempActionTarget({
                                                                        id: row.id,
                                                                        receipt_code: row.receipt_code,
                                                                        plant: row.plant,
                                                                        working_date: row.working_date,
                                                                        working_area_id: row.working_area_id,
                                                                        working_area_name: row.working_area_name,
                                                                        part_summary: row.part_summary,
                                                                    })
                                                                }
                                                                title="Catat Temporary Action (mandiri, tidak mengubah inputan Operator)"
                                                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-50/70 dark:bg-indigo-950/40 px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 cursor-pointer"
                                                            >
                                                                <ClipboardCheck className="w-3 h-3" />
                                                                <span>
                                                                    Temp. Action
                                                                    {(row.temp_action_count || 0) > 0
                                                                        ? ` (${row.temp_action_count})`
                                                                        : ''}
                                                                </span>
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => void openDetail(row.id)}
                                                            disabled={loadingDetail}
                                                            title="Lihat Detail"
                                                            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                                        >
                                                            <Eye className="w-4 h-4" />
                                                        </button>
                                                        {row.can_request_edit && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    void openDetail(row.id, 'request_edit')
                                                                }
                                                                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-2 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                                                            >
                                                                <Edit3 className="w-3 h-3" /> Ajukan Ubah
                                                            </button>
                                                        )}
                                                        {row.can_edit_direct && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    void openDetail(row.id, 'direct_edit')
                                                                }
                                                                className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 px-2 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40"
                                                            >
                                                                <Edit3 className="w-3 h-3" /> Edit Langsung
                                                            </button>
                                                        )}
                                                        {row.can_delete && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setModalError(null);
                                                                    setDeleteTarget(row);
                                                                    setDeleteReason('');
                                                                }}
                                                                title="Hapus Data"
                                                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                                            >
                                                                <Trash2 className="w-3 h-3" /> Hapus
                                                            </button>
                                                        )}
                                                        {row.can_restore && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setModalError(null);
                                                                    setRestoreTarget(row);
                                                                    setRestoreNote('');
                                                                }}
                                                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 px-2 py-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                                                            >
                                                                <RotateCcw className="w-3 h-3" /> Pulihkan
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Pagination */}
                        <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-500">
                            <span>
                                Halaman {page} dari {totalPages} · Total {totalRows} batch
                            </span>
                            <div className="flex items-center gap-1.5">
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
            ) : activeTab === 'replacements' ? (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => {
                                        setRepStatusFilter(st);
                                        setRepPage(1);
                                    }}
                                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold border transition-colors cursor-pointer ${
                                        repStatusFilter === st
                                            ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                                            : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    {st === 'pending'
                                        ? `Menunggu (${repPendingTotal})`
                                        : st === 'approved'
                                          ? 'Disetujui'
                                          : st === 'rejected'
                                            ? 'Ditolak'
                                            : 'Semua'}
                                </button>
                            ))}
                            <select
                                aria-label="Filter Status Pengiriman"
                                value={repDeliveryFilter}
                                onChange={(e) => {
                                    setRepDeliveryFilter(e.target.value as '' | 'not_shipped' | 'shipped');
                                    setRepPage(1);
                                }}
                                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                                <option value="">Semua Pengiriman</option>
                                <option value="not_shipped">Belum Dikirim</option>
                                <option value="shipped">Sudah Dikirim</option>
                            </select>
                            <select
                                aria-label="Filter Plant Permintaan Pengganti"
                                value={repPlantFilter}
                                onChange={(e) => {
                                    setRepPlantFilter(e.target.value as '' | 'KIIC' | 'GIIC' | 'CUSTOMER');
                                    setRepPage(1);
                                }}
                                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                                <option value="">Semua Plant</option>
                                <option value="CUSTOMER">Customer / Vendor</option>
                                <option value="KIIC">KIIC</option>
                                <option value="GIIC">GIIC</option>
                            </select>
                            {repBatchFilter && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setRepBatchFilter('');
                                        setRepPage(1);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-xl border border-teal-500/50 bg-teal-50 dark:bg-teal-950/40 px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-300 cursor-pointer"
                                >
                                    <span>Filter Batch #{repBatchFilter}</span>
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                            Total {repTotalRows} permintaan pengganti
                        </span>
                    </div>

                    {loadingReps ? (
                        <DetailCardsSkeleton count={3} label="Memuat daftar permintaan part pengganti..." />
                    ) : replacementItems.length === 0 ? (
                        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-10 text-center space-y-2">
                            <PackagePlus className="w-8 h-8 text-slate-400 mx-auto" />
                            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                                Tidak ada permintaan part pengganti pada status ini.
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Permintaan pengganti yang dicentang pada Detail Jenis NG (Ganti Part Utama atau Ganti Spesifik Part NG) akan muncul di sini untuk ditinjau dan disetujui oleh SPV, Admin QC, atau Super Admin.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {replacementItems.map((item) => {
                                const rep = item.replacement;
                                const status = rep.approval_status || 'pending';
                                const qtyDraft =
                                    repQtyDrafts[item.line_id] !== undefined
                                        ? repQtyDrafts[item.line_id]
                                        : String(rep.qty || item.total_ng || 1);
                                const extraQty = (rep.qty || 0) - item.total_ng;

                                return (
                                    <div
                                        key={item.line_id}
                                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 shadow-sm space-y-4"
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                                            <div className="space-y-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-mono text-sm font-bold text-teal-700 dark:text-teal-300">
                                                        {item.receipt_code}
                                                    </span>
                                                    <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                                        {item.plant}
                                                    </span>
                                                    <span
                                                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                                            status === 'approved'
                                                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                                                : status === 'rejected'
                                                                  ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                                                  : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                                        }`}
                                                    >
                                                        {status === 'approved'
                                                            ? 'Disetujui'
                                                            : status === 'rejected'
                                                              ? 'Ditolak'
                                                              : 'Menunggu Approval'}
                                                    </span>
                                                    {rep.decision === 'irreparable' && (
                                                        <span className="rounded-full bg-rose-100 dark:bg-rose-950/60 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                                                            Rusak Parah
                                                        </span>
                                                    )}
                                                    <span
                                                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                                            rep.delivery_status === 'shipped'
                                                                ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300'
                                                                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        <Truck className="w-3 h-3" />
                                                        {rep.delivery_status === 'shipped'
                                                            ? 'Sudah Dikirim'
                                                            : 'Belum Dikirim'}
                                                        {(rep.documents?.length || 0) > 0
                                                            ? ` · ${rep.documents!.length} SJ`
                                                            : ''}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-slate-600 dark:text-slate-400">
                                                    Pemohon:{' '}
                                                    <strong className="text-slate-900 dark:text-slate-100">
                                                        {item.inspector_name}
                                                    </strong>{' '}
                                                    · Area: {item.working_area_name} · {item.working_date} ({item.shift_name})
                                                </p>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => void openDetail(item.batch_id)}
                                                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                                >
                                                    <Eye className="w-3.5 h-3.5" /> Detail
                                                </button>
                                                {item.can_edit_direct && (
                                                    <button
                                                        type="button"
                                                        onClick={() => void openDetail(item.batch_id, 'direct_edit')}
                                                        className="inline-flex items-center gap-1 rounded-xl border border-teal-500/40 px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                                                    >
                                                        <Edit3 className="w-3.5 h-3.5" /> Edit Data / Qty
                                                    </button>
                                                )}
                                                {item.can_request_edit && (
                                                    <button
                                                        type="button"
                                                        onClick={() => void openDetail(item.batch_id, 'request_edit')}
                                                        className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                                                    >
                                                        <Edit3 className="w-3.5 h-3.5" /> Ajukan Ubah Qty
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                                            <div className="md:col-span-6 space-y-1">
                                                <div className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                                                    {item.part_number}
                                                </div>
                                                <div className="text-xs text-slate-600 dark:text-slate-300">
                                                    {item.part_name} {item.model ? `· Model ${item.model}` : ''}
                                                </div>
                                                {rep.items && rep.items.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1.5 pt-1">
                                                        {rep.items.map((ri, idx) => (
                                                            <span
                                                                key={idx}
                                                                className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                                                                    ri.target === 'subpart'
                                                                        ? 'border-teal-500/35 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
                                                                        : 'border-amber-500/35 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                                                                }`}
                                                            >
                                                                {ri.target === 'subpart'
                                                                    ? `Ganti Spesifik Part NG: ${ri.specific_ng_part || '-'}`
                                                                    : 'Ganti Part Utama'}
                                                                {ri.ng_type_name ? ` · ${ri.ng_type_name}` : ''} ({ri.qty} pcs)
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : (rep.specific_ng_part || rep.types.length > 0) ? (
                                                    <div className="flex flex-wrap gap-1 pt-1">
                                                        {rep.specific_ng_part && (
                                                            <span className="rounded-md border border-teal-500/35 bg-teal-50 dark:bg-teal-950/40 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:text-teal-200">
                                                                Spesifik Part NG: {rep.specific_ng_part}
                                                            </span>
                                                        )}
                                                        {rep.types.map((t, idx) => (
                                                            <span
                                                                key={idx}
                                                                className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300"
                                                            >
                                                                NG: {t}
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : null}
                                            </div>

                                            <div className="md:col-span-6 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                                                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-2">
                                                    <span className="block text-[10px] text-slate-500">Total OK</span>
                                                    <span className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                                                        {item.total_ok}
                                                    </span>
                                                </div>
                                                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-2">
                                                    <span className="block text-[10px] text-slate-500">Total NG</span>
                                                    <span className="font-mono text-sm font-bold text-rose-600 dark:text-rose-400">
                                                        {item.total_ng}
                                                    </span>
                                                </div>
                                                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-2">
                                                    <span className="block text-[10px] text-slate-500">Repair OK</span>
                                                    <span className="font-mono text-sm font-bold text-teal-600 dark:text-teal-400">
                                                        {item.total_instant_repair}
                                                    </span>
                                                </div>
                                                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-500/40 p-2">
                                                    <span className="block text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                                        Qty Pengganti
                                                    </span>
                                                    <span className="font-mono text-sm font-extrabold text-amber-900 dark:text-amber-200">
                                                        {rep.qty} pcs
                                                    </span>
                                                    {extraQty > 0 && (
                                                        <span className="block text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                                            +{extraQty} dari NG
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Approver Audit Banner (ALWAYS visible when approved or rejected) */}
                                        {status !== 'pending' && (
                                            <div
                                                className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                                                    status === 'approved'
                                                        ? 'border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-900 dark:text-emerald-200'
                                                        : 'border-rose-500/35 bg-rose-50/70 dark:bg-rose-950/25 text-rose-900 dark:text-rose-200'
                                                }`}
                                            >
                                                <div>
                                                    <strong>
                                                        {status === 'approved' ? 'Disetujui oleh:' : 'Ditolak oleh:'}
                                                    </strong>{' '}
                                                    {rep.approved_by_name || '-'}
                                                    {rep.approved_at ? ` · ${formatDateTime(rep.approved_at)}` : ''}
                                                    {rep.approval_note ? (
                                                        <span className="block mt-0.5 opacity-90">
                                                            Catatan: {rep.approval_note}
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </div>
                                        )}

                                        {/* Status Pengiriman & Upload Surat Jalan (Maks. 5 file, parsial OK) */}
                                        {renderReplacementDeliveryPanel(
                                            item.line_id,
                                            item.batch_id,
                                            rep,
                                            Boolean(item.can_manage_delivery ?? capabilities.can_approve)
                                        )}

                                        {/* Quick Approval Bar for SPV, Admin QC, Super Admin */}
                                        {item.can_review ? (
                                            <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                                                <div className="flex items-center gap-2">
                                                    <label
                                                        htmlFor={`approve-qty-${item.line_id}`}
                                                        className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                                                    >
                                                        Qty Disetujui (pcs):
                                                    </label>
                                                    <input
                                                        id={`approve-qty-${item.line_id}`}
                                                        type="number"
                                                        min={1}
                                                        step={1}
                                                        value={qtyDraft}
                                                        onChange={(e) =>
                                                            setRepQtyDrafts((prev) => ({
                                                                ...prev,
                                                                [item.line_id]: e.target.value,
                                                            }))
                                                        }
                                                        className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 dark:text-slate-100"
                                                    />
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        disabled={repBusyLineId === item.line_id}
                                                        onClick={() =>
                                                            void handleApproveReplacement(
                                                                item.line_id,
                                                                rep.qty || item.total_ng || 1
                                                            )
                                                        }
                                                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                                                    >
                                                        {repBusyLineId === item.line_id ? (
                                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                        ) : (
                                                            <Check className="w-3.5 h-3.5" />
                                                        )}
                                                        Setujui Pengganti
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={repBusyLineId === item.line_id}
                                                        onClick={() => {
                                                            setModalError(null);
                                                            setRepRejectTarget({
                                                                line_id: item.line_id,
                                                                receipt_code: item.receipt_code,
                                                                part_number: item.part_number,
                                                            });
                                                            setRepRejectNote('');
                                                        }}
                                                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                                    >
                                                        <XCircle className="w-3.5 h-3.5" />
                                                        Tolak
                                                    </button>
                                                </div>
                                            </div>
                                        ) : item.self_approval_blocked && status === 'pending' ? (
                                            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] text-slate-500">
                                                <ShieldAlert className="w-3.5 h-3.5" /> Pemohon tidak bisa menyetujui permintaan sendiri
                                            </span>
                                        ) : null}
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {repTotalPages > 1 && (
                        <div className="flex items-center justify-between text-xs text-slate-500">
                            <span>
                                Halaman {repPage} dari {repTotalPages}
                            </span>
                            <div className="flex gap-1.5">
                                <button
                                    type="button"
                                    disabled={repPage <= 1}
                                    onClick={() => setRepPage((p) => Math.max(1, p - 1))}
                                    className="rounded-lg border border-slate-300 dark:border-slate-700 p-1.5 disabled:opacity-40 cursor-pointer"
                                >
                                    <ChevronLeft className="w-4 h-4" />
                                </button>
                                <button
                                    type="button"
                                    disabled={repPage >= repTotalPages}
                                    onClick={() => setRepPage((p) => Math.min(repTotalPages, p + 1))}
                                    className="rounded-lg border border-slate-300 dark:border-slate-700 p-1.5 disabled:opacity-40 cursor-pointer"
                                >
                                    <ChevronRight className="w-4 h-4" />
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => {
                                        setReqStatusFilter(st);
                                        setReqPage(1);
                                    }}
                                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold border transition-colors ${
                                        reqStatusFilter === st
                                            ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                                            : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                    }`}
                                >
                                    {st === 'pending'
                                        ? 'Menunggu'
                                        : st === 'approved'
                                          ? 'Disetujui'
                                          : st === 'rejected'
                                            ? 'Ditolak'
                                            : 'Semua'}
                                </button>
                            ))}
                        </div>
                        <span className="text-xs text-slate-500">Total {reqTotalRows} pengajuan</span>
                    </div>

                    {loadingReqs ? (
                        <DetailCardsSkeleton count={3} label="Memuat antrean pengajuan perubahan..." />
                    ) : editRequests.length === 0 ? (
                        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-10 text-center text-sm text-slate-500">
                            Tidak ada pengajuan perubahan pada status ini.
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {editRequests.map((reqItem) => {
                                const before = reqItem.before_snapshot as unknown as DiffSideData;
                                const after = extractProposedPreview(reqItem.proposed_payload);

                                return (
                                    <div
                                        key={reqItem.id}
                                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192c] p-5 shadow-sm space-y-4"
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                                            <div>
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-mono text-sm font-bold text-teal-600 dark:text-teal-300">
                                                        {reqItem.receipt_code || `Batch #${reqItem.batch_id}`}
                                                    </span>
                                                    <span
                                                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                                            reqItem.status === 'pending'
                                                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                                                : reqItem.status === 'approved'
                                                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                                                  : reqItem.status === 'rejected'
                                                                    ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                                                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        {reqItem.status === 'pending'
                                                            ? 'Menunggu Approval'
                                                            : reqItem.status === 'approved'
                                                              ? 'Disetujui'
                                                              : reqItem.status === 'rejected'
                                                                ? 'Ditolak'
                                                                : 'Dibatalkan'}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                                    Pemohon:{' '}
                                                    <strong className="text-slate-800 dark:text-slate-200">
                                                        {reqItem.requester_name}
                                                    </strong>{' '}
                                                    · Area: {reqItem.batch_working_area_name || '-'} · Diajukan{' '}
                                                    {formatDateTime(reqItem.created_at)}
                                                </p>
                                            </div>

                                            {reqItem.can_review ? (
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        disabled={reviewBusyId === reqItem.id}
                                                        onClick={() => void handleApproveRequest(reqItem.id)}
                                                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
                                                    >
                                                        {reviewBusyId === reqItem.id ? (
                                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                        ) : (
                                                            <Check className="w-3.5 h-3.5" />
                                                        )}
                                                        Setujui Perubahan
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={reviewBusyId === reqItem.id}
                                                        onClick={() => {
                                                            setModalError(null);
                                                            setRejectTarget(reqItem);
                                                            setRejectNote('');
                                                        }}
                                                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                                                    >
                                                        <XCircle className="w-3.5 h-3.5" />
                                                        Tolak
                                                    </button>
                                                </div>
                                            ) : reqItem.self_approval_blocked && reqItem.status === 'pending' ? (
                                                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] text-slate-500">
                                                    <ShieldAlert className="w-3.5 h-3.5" /> Pemohon tidak bisa menyetujui sendiri
                                                </span>
                                            ) : null}
                                        </div>

                                        <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 px-3.5 py-2.5 text-xs space-y-1.5">
                                            <div>
                                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                                    Alasan Operator:{' '}
                                                </span>
                                                <span className="text-slate-800 dark:text-slate-100">
                                                    {reqItem.reason}
                                                </span>
                                            </div>
                                            {reqItem.status !== 'pending' && (
                                                <div
                                                    className={`rounded-lg px-2.5 py-1.5 font-medium ${
                                                        reqItem.status === 'approved'
                                                            ? 'bg-emerald-100/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                                                            : reqItem.status === 'rejected'
                                                              ? 'bg-rose-100/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
                                                              : 'bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                                    }`}
                                                >
                                                    <strong>
                                                        {reqItem.status === 'approved'
                                                            ? 'Disetujui oleh:'
                                                            : reqItem.status === 'rejected'
                                                              ? 'Ditolak oleh:'
                                                              : 'Dibatalkan oleh:'}
                                                    </strong>{' '}
                                                    {reqItem.reviewer_name || '-'}
                                                    {reqItem.reviewed_at
                                                        ? ` · ${formatDateTime(reqItem.reviewed_at)}`
                                                        : ''}
                                                    {reqItem.review_note ? ` · Catatan: ${reqItem.review_note}` : ''}
                                                </div>
                                            )}
                                        </div>

                                        {/* Before vs After comparison */}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
                                                <div className="font-semibold text-slate-500 uppercase tracking-wider text-[11px]">
                                                    Sebelum (Saat Ini Aktif)
                                                </div>
                                                <div className="text-slate-700 dark:text-slate-300">
                                                    {before.working_date} · {before.shift_name_snapshot} ·{' '}
                                                    {before.working_area_name_snapshot}
                                                </div>
                                                {before.totals && (
                                                    <div className="font-mono text-slate-800 dark:text-slate-100">
                                                        OK: {before.totals.total_ok} · NG: {before.totals.total_ng} ·
                                                        Repair: {before.totals.total_instant_repair}
                                                    </div>
                                                )}
                                                <div className="space-y-1.5 pt-1">
                                                    {(before.lines || []).map((l, idx) => (
                                                        <div
                                                            key={idx}
                                                            className="rounded-lg bg-slate-100 dark:bg-slate-900 p-2"
                                                        >
                                                            <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                                                {l.part_number} · OK {l.total_ok} / NG {l.total_ng} /
                                                                Rep {l.total_instant_repair}
                                                            </div>
                                                            {(l.defects || []).length > 0 && (
                                                                <div className="text-[11px] text-slate-500 mt-0.5">
                                                                    {(l.defects || [])
                                                                        .map(
                                                                            (d) =>
                                                                                `${d.ng_type_name_snapshot}: ${d.ng_qty} (rep ${d.repair_ok_qty})`
                                                                        )
                                                                        .join(', ')}
                                                                </div>
                                                            )}
                                                            {l.replacement && (
                                                                <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300 mt-0.5">
                                                                    Form C:{' '}
                                                                    {l.replacement.requested
                                                                        ? `Pengganti ${l.replacement.qty || l.total_ng || 0} pcs`
                                                                        : 'Tidak perlu pengganti'}
                                                                    {l.replacement.decision === 'irreparable'
                                                                        ? ' (Rusak parah)'
                                                                        : ''}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="rounded-xl border border-teal-500/40 bg-teal-50/40 dark:bg-teal-950/15 p-3.5 space-y-2">
                                                <div className="font-semibold text-teal-700 dark:text-teal-300 uppercase tracking-wider text-[11px]">
                                                    Sesudah (Diajukan)
                                                </div>
                                                <div className="text-slate-700 dark:text-slate-300">
                                                    {after.working_date} · {after.shift_name_snapshot} ·{' '}
                                                    {after.working_area_name_snapshot}
                                                </div>
                                                {after.totals && (
                                                    <div className="font-mono font-semibold text-teal-800 dark:text-teal-200">
                                                        OK: {after.totals.total_ok} · NG: {after.totals.total_ng} ·
                                                        Repair: {after.totals.total_instant_repair}
                                                    </div>
                                                )}
                                                <div className="space-y-1.5 pt-1">
                                                    {(after.lines || []).map((l, idx) => (
                                                        <div
                                                            key={idx}
                                                            className="rounded-lg bg-white dark:bg-slate-900 p-2 border border-teal-500/20"
                                                        >
                                                            <div className="font-mono font-semibold text-slate-900 dark:text-white">
                                                                {l.part_number} · OK {l.total_ok} / NG {l.total_ng} /
                                                                Rep {l.total_instant_repair}
                                                            </div>
                                                            {(l.defects || []).length > 0 && (
                                                                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                                                    {(l.defects || [])
                                                                        .map(
                                                                            (d) =>
                                                                                `${d.ng_type_name_snapshot}: ${d.ng_qty} (rep ${d.repair_ok_qty})`
                                                                        )
                                                                        .join(', ')}
                                                                </div>
                                                            )}
                                                            {l.replacement && (
                                                                <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 mt-0.5">
                                                                    Form C:{' '}
                                                                    {l.replacement.requested
                                                                        ? `Pengganti ${l.replacement.qty || l.total_ng || 0} pcs`
                                                                        : 'Tidak perlu pengganti'}
                                                                    {l.replacement.decision === 'irreparable'
                                                                        ? ' (Rusak parah)'
                                                                        : ''}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {reqTotalPages > 1 && (
                        <div className="flex items-center justify-between text-xs text-slate-500">
                            <span>
                                Halaman {reqPage} dari {reqTotalPages}
                            </span>
                            <div className="flex gap-1.5">
                                <button
                                    type="button"
                                    disabled={reqPage <= 1}
                                    onClick={() => setReqPage((p) => Math.max(1, p - 1))}
                                    className="rounded-lg border border-slate-300 dark:border-slate-700 p-1.5 disabled:opacity-40"
                                >
                                    <ChevronLeft className="w-4 h-4" />
                                </button>
                                <button
                                    type="button"
                                    disabled={reqPage >= reqTotalPages}
                                    onClick={() => setReqPage((p) => Math.min(reqTotalPages, p + 1))}
                                    className="rounded-lg border border-slate-300 dark:border-slate-700 p-1.5 disabled:opacity-40"
                                >
                                    <ChevronRight className="w-4 h-4" />
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Detail Modal */}
            {detailModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
                    <div
                        ref={detailRef}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="detail-dialog-title"
                        tabIndex={-1}
                        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11192c] shadow-2xl focus:outline-none"
                    >
                        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
                            <div>
                                <h2
                                    id="detail-dialog-title"
                                    className="text-lg font-bold text-slate-900 dark:text-white"
                                >
                                    Detail Inspeksi · {detailModal.receipt_code}
                                </h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    {detailModal.working_date} · {detailModal.working_area_name} ·{' '}
                                    {detailModal.shift_name}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setDetailModal(null)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 p-3.5">
                                <div>
                                    <span className="text-slate-500">Inspector</span>
                                    <p className="font-semibold text-slate-900 dark:text-white">
                                        {detailModal.inspector_name}
                                    </p>
                                </div>
                                <div>
                                    <span className="text-slate-500">Location / Plant</span>
                                    <p className="font-semibold text-slate-900 dark:text-white">
                                        {detailModal.plant || 'KIIC'} {detailModal.qgate_name ? `· ${detailModal.qgate_name}` : ''}
                                    </p>
                                </div>
                                <div>
                                    <span className="text-slate-500">Total OK / NG</span>
                                    <p className="font-mono font-semibold text-slate-900 dark:text-white">
                                        {detailModal.totals.total_ok} / {detailModal.totals.total_ng}
                                    </p>
                                </div>
                                <div>
                                    <span className="text-slate-500">Repair OK</span>
                                    <p className="font-mono font-semibold text-teal-600 dark:text-teal-300">
                                        {detailModal.totals.total_instant_repair}
                                    </p>
                                </div>
                            </div>

                            {detailModal.client_submitted_at && (
                                <div className="rounded-xl border border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-950/30 px-3.5 py-2.5 text-indigo-800 dark:text-indigo-200 flex items-center gap-2">
                                    <CloudUpload className="w-4 h-4 shrink-0" />
                                    <span>
                                        <strong>Waktu Input Asli Operator:</strong>{' '}
                                        {formatDateTime(detailModal.client_submitted_at)} (tersimpan sesuai jam input perangkat).
                                    </span>
                                </div>
                            )}

                            {capabilities.can_register_trouble && detailModal.status === 'active' && (
                                <div className="rounded-xl border border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/20 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                                        <AlertTriangle className="w-4 h-4 shrink-0" />
                                        <span>
                                            {detailModal.trouble_registration ? (
                                                <>
                                                    Terdaftar di <strong>Trouble Registration</strong> (Status:{' '}
                                                    <strong className="uppercase">{detailModal.trouble_registration.status}</strong>)
                                                </>
                                            ) : (
                                                'Belum ditandai ke Trouble Registration.'
                                            )}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            disabled={troubleBusyId === detailModal.id}
                                            onClick={() =>
                                                void handleToggleTrouble(
                                                    detailModal.id,
                                                    detailModal.receipt_code,
                                                    Boolean(detailModal.trouble_registration)
                                                )
                                            }
                                            className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white"
                                        >
                                            {detailModal.trouble_registration ? 'Lepas Trouble' : 'Tandai Trouble'}
                                        </button>
                                        {detailModal.trouble_registration && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setDetailModal(null);
                                                    navigate('/trouble-registration');
                                                }}
                                                className="inline-flex items-center gap-1 rounded-lg border border-amber-600/40 px-2.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200"
                                            >
                                                Buka Menu <ExternalLink className="w-3 h-3" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}

                            {detailModal.status === 'deleted' && (
                                <div className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 p-3 text-rose-800 dark:text-rose-200">
                                    <strong>Status Terhapus:</strong> {detailModal.delete_reason} (oleh{' '}
                                    {detailModal.deleted_by_name || '-'} pada{' '}
                                    {formatDateTime(detailModal.deleted_at)})
                                </div>
                            )}

                            {detailModal.notes && (
                                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                                    <strong>Catatan Batch:</strong> {detailModal.notes}
                                </div>
                            )}

                            <div className="space-y-3">
                                <h3 className="font-semibold text-sm text-slate-900 dark:text-white">
                                    Rincian Part ({detailModal.lines.length})
                                </h3>
                                {detailModal.trouble_registration && (
                                    <div className="rounded-xl border border-slate-300 p-3 break-words">
                                        <strong>Trouble Registration · {detailModal.trouble_registration.title}</strong>
                                        <p>{detailModal.trouble_registration.severity} · PIC {detailModal.trouble_registration.pic_name} · {new Date(detailModal.trouble_registration.registered_at).toLocaleString('id-ID')}</p>
                                    </div>
                                )}
                                {detailModal.temporary_actions?.map(action => (
                                    <div key={action.id} className="rounded-xl border border-slate-300 p-3 break-words">
                                        <strong>Temp. Action · {action.working_area_name_snapshot}</strong>
                                        <p>{action.part_number} {action.part_name}</p>
                                        <p>OK {action.total_ok} · NG {action.total_ng} · Repair OK {action.total_repair_ok}</p>
                                        {action.remark && <p>{action.remark}</p>}
                                    </div>
                                ))}
                                {detailModal.lines.map((line) => (
                                    <div
                                        key={line.id}
                                        className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2"
                                    >
                                        {line.replacement && (
                                            <div className="rounded-xl border border-amber-300/80 dark:border-amber-500/35 bg-amber-50/60 dark:bg-amber-950/20 p-3 space-y-2">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="font-semibold text-slate-900 dark:text-white break-words">
                                                        Permintaan Pengganti ·{' '}
                                                        {line.replacement.requested
                                                            ? `Part Pengganti Diminta (${line.replacement.qty || line.total_ng} pcs)`
                                                            : 'Pengganti Tidak Diperlukan'}
                                                        {line.replacement.decision === 'irreparable' &&
                                                            ' · Rusak parah'}
                                                    </div>
                                                    {line.replacement.requested && (
                                                        <span
                                                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                                                line.replacement.approval_status === 'approved'
                                                                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                                                    : line.replacement.approval_status === 'rejected'
                                                                      ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                                                      : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                                            }`}
                                                        >
                                                            {line.replacement.approval_status === 'approved'
                                                                ? 'Disetujui'
                                                                : line.replacement.approval_status === 'rejected'
                                                                  ? 'Ditolak'
                                                                  : 'Menunggu Approval'}
                                                        </span>
                                                    )}
                                                </div>
                                                {line.replacement.items && line.replacement.items.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {line.replacement.items.map((ri, idx) => (
                                                            <span
                                                                key={idx}
                                                                className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                                                                    ri.target === 'subpart'
                                                                        ? 'border-teal-500/35 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
                                                                        : 'border-amber-500/35 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                                                                }`}
                                                            >
                                                                {ri.target === 'subpart'
                                                                    ? `Ganti Spesifik Part NG: ${ri.specific_ng_part || '-'}`
                                                                    : 'Ganti Part Utama'}
                                                                {ri.ng_type_name ? ` · ${ri.ng_type_name}` : ''} ({ri.qty} pcs)
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <>
                                                        {line.replacement.specific_ng_part && (
                                                            <p className="text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                                                                Spesifik Part NG: {line.replacement.specific_ng_part}
                                                            </p>
                                                        )}
                                                        {line.replacement.types.length > 0 && (
                                                            <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                                                Jenis NG Pengganti: {line.replacement.types.join(', ')}
                                                            </p>
                                                        )}
                                                    </>
                                                )}
                                                {line.replacement.requested &&
                                                    line.replacement.approval_status &&
                                                    line.replacement.approval_status !== 'pending' && (
                                                        <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                                                            {line.replacement.approval_status === 'approved'
                                                                ? 'Disetujui oleh:'
                                                                : 'Ditolak oleh:'}{' '}
                                                            {line.replacement.approved_by_name || '-'}
                                                            {line.replacement.approved_at
                                                                ? ` · ${formatDateTime(line.replacement.approved_at)}`
                                                                : ''}
                                                            {line.replacement.approval_note
                                                                ? ` · Catatan: ${line.replacement.approval_note}`
                                                                : ''}
                                                        </p>
                                                    )}
                                                {line.replacement.requested &&
                                                    renderReplacementDeliveryPanel(
                                                        line.id,
                                                        detailModal.id,
                                                        line.replacement,
                                                        Boolean(detailModal.capabilities.can_approve)
                                                    )}
                                                {line.replacement.requested &&
                                                    (line.replacement.approval_status || 'pending') === 'pending' &&
                                                    detailModal.capabilities.can_approve && (
                                                        <div className="flex flex-wrap items-center gap-2 pt-1">
                                                            <button
                                                                type="button"
                                                                disabled={repBusyLineId === line.id}
                                                                onClick={() =>
                                                                    void handleApproveReplacement(
                                                                        line.id,
                                                                        line.replacement?.qty || line.total_ng || 1
                                                                    )
                                                                }
                                                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                                            >
                                                                {repBusyLineId === line.id ? (
                                                                    <Loader2 className="w-3 h-3 animate-spin" />
                                                                ) : (
                                                                    <Check className="w-3 h-3" />
                                                                )}
                                                                Setujui Pengganti
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={repBusyLineId === line.id}
                                                                onClick={() => {
                                                                    setModalError(null);
                                                                    setRepRejectTarget({
                                                                        line_id: line.id,
                                                                        receipt_code: detailModal.receipt_code,
                                                                        part_number: line.part_number,
                                                                    });
                                                                    setRepRejectNote('');
                                                                }}
                                                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                                            >
                                                                <XCircle className="w-3 h-3" /> Tolak
                                                            </button>
                                                        </div>
                                                    )}
                                            </div>
                                        )}
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div>
                                                <span className="font-mono font-bold text-teal-600 dark:text-teal-300">
                                                    {line.part_number}
                                                </span>{' '}
                                                <span className="font-medium text-slate-900 dark:text-white">
                                                    {line.part_name}
                                                </span>
                                            </div>
                                            <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5">
                                                {line.method_name}
                                            </span>
                                        </div>
                                        <div className="text-slate-500">
                                            Model: {line.model || '-'} · Customer: {line.customer || '-'}
                                            {line.subpart_name ? ` · Spesifik Part NG: ${line.subpart_name}` : ''}
                                        </div>
                                        <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                            OK: {line.total_ok} · NG: {line.total_ng} · Repair OK:{' '}
                                            {line.total_instant_repair}
                                        </div>
                                        {line.photos && line.photos.length > 0 && (
                                            <div className="space-y-1 pt-1">
                                                <div className="text-[11px] font-semibold text-slate-500">
                                                    {line.is_sme_check ? 'Foto SME Check' : 'Foto Pemeriksaan Part'}
                                                </div>
                                                <div className="flex flex-wrap gap-2">
                                                    {line.photos.map((ph) => (
                                                        <a
                                                            key={ph.id}
                                                            href={ph.view_url}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            title={ph.original_name}
                                                            className="block rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden hover:border-teal-500"
                                                        >
                                                            <img
                                                                src={ph.view_url}
                                                                alt={ph.original_name}
                                                                className="w-20 h-16 object-cover"
                                                            />
                                                        </a>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                        {line.defects.length > 0 && (
                                            <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5 space-y-2">
                                                {line.defects.map((d) => (
                                                    <div
                                                        key={d.id}
                                                        className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-2.5 space-y-1.5"
                                                    >
                                                        <div className="flex flex-wrap items-center justify-between gap-2 text-slate-800 dark:text-slate-200">
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <span className="font-semibold">• {d.ng_type_name}</span>
                                                                {d.subpart_name && (
                                                                    <span className="rounded-md bg-indigo-100 dark:bg-indigo-950/60 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                                                                        Spesifik Part NG: {d.subpart_name}
                                                                    </span>
                                                                )}
                                                                {d.specified_ng_part && (
                                                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                                                        ({d.specified_ng_part})
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                                                                NG {d.ng_qty} · Repair {d.repair_ok_qty}
                                                            </span>
                                                        </div>
                                                        {d.photos && d.photos.length > 0 && (
                                                            <div className="flex flex-wrap gap-2 pt-1">
                                                                {d.photos.map((ph) => (
                                                                    <a
                                                                        key={ph.id}
                                                                        href={ph.view_url}
                                                                        target="_blank"
                                                                        rel="noreferrer"
                                                                        title={ph.original_name}
                                                                        className="block rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden hover:border-teal-500"
                                                                    >
                                                                        <img
                                                                            src={ph.view_url}
                                                                            alt={ph.original_name}
                                                                            className="w-20 h-16 object-cover"
                                                                        />
                                                                    </a>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>

                            {detailModal.edit_requests_history && detailModal.edit_requests_history.length > 0 && (
                                <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                                    <h3 className="font-semibold text-sm text-slate-900 dark:text-white">
                                        Riwayat Pengajuan &amp; Approval Perubahan ({detailModal.edit_requests_history.length})
                                    </h3>
                                    <div className="space-y-2">
                                        {detailModal.edit_requests_history.map((hist) => (
                                            <div
                                                key={hist.id}
                                                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 space-y-1"
                                            >
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                                                        Pemohon: {hist.requester_name} · {formatDateTime(hist.created_at)}
                                                    </span>
                                                    <span
                                                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                                            hist.status === 'approved'
                                                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                                                : hist.status === 'rejected'
                                                                  ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                                                  : hist.status === 'pending'
                                                                    ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                                                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        {hist.status === 'approved'
                                                            ? 'Disetujui'
                                                            : hist.status === 'rejected'
                                                              ? 'Ditolak'
                                                              : hist.status === 'pending'
                                                                ? 'Menunggu'
                                                                : 'Dibatalkan'}
                                                    </span>
                                                </div>
                                                <p className="text-slate-600 dark:text-slate-300">
                                                    Alasan: {hist.reason}
                                                </p>
                                                {hist.status !== 'pending' && (
                                                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                                                        {hist.status === 'approved'
                                                            ? 'Disetujui oleh:'
                                                            : hist.status === 'rejected'
                                                              ? 'Ditolak oleh:'
                                                              : 'Dibatalkan oleh:'}{' '}
                                                        {hist.reviewer_name || '-'}
                                                        {hist.reviewed_at ? ` · ${formatDateTime(hist.reviewed_at)}` : ''}
                                                        {hist.review_note ? ` · Catatan: ${hist.review_note}` : ''}
                                                    </p>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {detailModal.capabilities.edit_block_reason && (
                                <p className="text-amber-700 dark:text-amber-300">
                                    Info edit: {detailModal.capabilities.edit_block_reason}
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Edit Modal (Operator Request Edit OR Supervisor/Super Admin Direct Edit) */}
            {editModalState && options && (
                <InspectionEditModal
                    mode={editModalState.mode}
                    batch={editModalState.batch}
                    options={options}
                    onClose={() => setEditModalState(null)}
                    onSaved={(msg) => {
                        setEditModalState(null);
                        setBanner({ type: 'success', text: msg });
                        void Promise.all([fetchList(), fetchEditRequests(), fetchReplacementRequests()]);
                    }}
                />
            )}

            {/* Soft Delete Modal */}
            {deleteTarget && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
                    <form
                        ref={deleteRef as unknown as React.RefObject<HTMLFormElement>}
                        onSubmit={(e) => void handleSoftDelete(e)}
                        role="dialog"
                        aria-modal="true"
                        tabIndex={-1}
                        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11192c] p-5 shadow-2xl space-y-4 focus:outline-none"
                    >
                        <h3 className="text-base font-bold text-rose-600 dark:text-rose-400">
                            Hapus Data Inspeksi · {deleteTarget.receipt_code}
                        </h3>
                        {modalError && (
                            <div
                                role="alert"
                                className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2"
                            >
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                <span>{modalError}</span>
                            </div>
                        )}
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                            Penghapusan bersifat <strong>soft delete</strong>: data akan hilang dari riwayat reguler dan dashboard, tetapi tetap tercatat di audit log dan dapat dilihat atau dipulihkan oleh Super Admin.
                        </p>
                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                Alasan Penghapusan <span className="text-rose-500">*</span>
                            </label>
                            <textarea
                                rows={3}
                                value={deleteReason}
                                onChange={(e) => setDeleteReason(e.target.value)}
                                placeholder="Tuliskan alasan penghapusan (minimal 5 karakter)..."
                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(null)}
                                disabled={deleteBusy}
                                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={deleteBusy}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white"
                            >
                                {deleteBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                                Konfirmasi Hapus
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Restore Modal (Super Admin Only) */}
            {restoreTarget && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
                    <form
                        ref={restoreRef as unknown as React.RefObject<HTMLFormElement>}
                        onSubmit={(e) => void handleRestore(e)}
                        role="dialog"
                        aria-modal="true"
                        tabIndex={-1}
                        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11192c] p-5 shadow-2xl space-y-4 focus:outline-none"
                    >
                        <h3 className="text-base font-bold text-indigo-600 dark:text-indigo-300">
                            Pulihkan Data Inspeksi · {restoreTarget.receipt_code}
                        </h3>
                        {modalError && (
                            <div
                                role="alert"
                                className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2"
                            >
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                <span>{modalError}</span>
                            </div>
                        )}
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                            Data akan kembali berstatus aktif dan muncul di riwayat & dashboard inspeksi.
                        </p>
                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                Catatan Pemulihan (Opsional)
                            </label>
                            <input
                                type="text"
                                value={restoreNote}
                                onChange={(e) => setRestoreNote(e.target.value)}
                                placeholder="Catatan audit pemulihan..."
                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setRestoreTarget(null)}
                                disabled={restoreBusy}
                                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={restoreBusy}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white"
                            >
                                {restoreBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                    <RotateCcw className="w-3.5 h-3.5" />
                                )}
                                Pulihkan Data
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Reject Edit Request Modal */}
            {rejectTarget && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
                    <form
                        ref={rejectRef as unknown as React.RefObject<HTMLFormElement>}
                        onSubmit={(e) => void handleRejectRequest(e)}
                        role="dialog"
                        aria-modal="true"
                        tabIndex={-1}
                        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11192c] p-5 shadow-2xl space-y-4 focus:outline-none"
                    >
                        <h3 className="text-base font-bold text-rose-600 dark:text-rose-400">
                            Tolak Pengajuan · {rejectTarget.receipt_code || `#${rejectTarget.batch_id}`}
                        </h3>
                        {modalError && (
                            <div
                                role="alert"
                                className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2"
                            >
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                <span>{modalError}</span>
                            </div>
                        )}
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                            Data aktif saat ini akan dipertahankan. Catatan penolakan akan terlihat oleh Operator pemohon.
                        </p>
                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                Catatan Penolakan <span className="text-rose-500">*</span>
                            </label>
                            <textarea
                                rows={3}
                                value={rejectNote}
                                onChange={(e) => setRejectNote(e.target.value)}
                                placeholder="Tuliskan alasan penolakan (minimal 5 karakter)..."
                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setRejectTarget(null)}
                                disabled={reviewBusyId !== null}
                                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={reviewBusyId !== null}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white"
                            >
                                {reviewBusyId !== null ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                    <XCircle className="w-3.5 h-3.5" />
                                )}
                                Tolak Pengajuan
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Reject Form C Replacement Modal */}
            {repRejectTarget && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
                    <form
                        ref={repRejectRef as unknown as React.RefObject<HTMLFormElement>}
                        onSubmit={(e) => void handleRejectReplacement(e)}
                        role="dialog"
                        aria-modal="true"
                        tabIndex={-1}
                        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11192c] p-5 shadow-2xl space-y-4 focus:outline-none"
                    >
                        <h3 className="text-base font-bold text-rose-600 dark:text-rose-400">
                            Tolak Permintaan Pengganti · {repRejectTarget.receipt_code}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                            Part: <strong className="font-mono">{repRejectTarget.part_number}</strong>. Nama Anda dan alasan penolakan akan tercatat di riwayat.
                        </p>
                        {modalError && (
                            <div
                                role="alert"
                                className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2"
                            >
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                <span>{modalError}</span>
                            </div>
                        )}
                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                Alasan Penolakan <span className="text-rose-500">*</span>
                            </label>
                            <textarea
                                rows={3}
                                value={repRejectNote}
                                onChange={(e) => setRepRejectNote(e.target.value)}
                                placeholder="Tuliskan alasan penolakan (minimal 5 karakter)..."
                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setRepRejectTarget(null)}
                                disabled={repBusyLineId !== null}
                                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={repBusyLineId !== null}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                            >
                                {repBusyLineId !== null ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                    <XCircle className="w-3.5 h-3.5" />
                                )}
                                Tolak Pengganti
                            </button>
                        </div>
                    </form>
                </div>
            )}

            <TemporaryActionModal
                batch={tempActionTarget}
                onClose={() => setTempActionTarget(null)}
                onSaved={(batchId, newCount) => {
                    setItems((prev) =>
                        prev.map((it) =>
                            it.id === batchId ? { ...it, temp_action_count: newCount } : it
                        )
                    );
                }}
            />
        </div>
    );
};
