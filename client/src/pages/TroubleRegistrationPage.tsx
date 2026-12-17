import React, { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
    AlertCircle,
    AlertTriangle,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock,
    Download,
    Edit3,
    FileSpreadsheet,
    FileText,
    Loader2,
    RefreshCw,
    RotateCcw,
    Search,
    ShieldAlert,
    Trash2,
    Wrench,
    X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { DropdownMenu } from '../components/DropdownMenu';
import { DetailCardsSkeleton, TableRowsSkeleton } from '../components/Skeleton';
import { apiRequest, downloadAuthenticatedFile, saveOrDownloadBlob } from '../utils/api';
import { toFriendlyErrorMessage } from '../utils/friendlyError';
import { useDialogFocus } from '../hooks/useDialogFocus';

type TroubleStatus = 'open' | 'investigating' | 'countermeasure' | 'closed';
type TroubleSeverity = 'low' | 'medium' | 'high' | 'critical';

interface TroubleRow {
    id: number;
    batch_id: number;
    plant: 'KIIC' | 'GIIC' | 'CUSTOMER';
    status: TroubleStatus;
    severity: TroubleSeverity;
    title: string;
    root_cause: string;
    countermeasure: string;
    pic_name: string;
    due_date: string | null;
    registered_by: number | null;
    registered_by_name: string | null;
    registered_at: string;
    updated_at: string;
    closed_at: string | null;
    receipt_code: string;
    working_date: string;
    shift_name: string;
    working_area_name: string;
    qgate_name: string;
    inspector_name: string;
    part_summary: string;
    ng_summary: string;
    spesifik_summary: string;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    photo_count: number;
    occurance_place?: string;
    occurance_process?: string;
    production_date?: string;
    production_shift?: string;
    prod_operator_name?: string;
    prod_operator_position?: string;
    finding_inspector_name?: string;
    finding_inspector_soy?: string;
    outflow_inspector_name?: string;
    outflow_inspector_soy?: string;
    repeated_claim_count?: number;
    repeated_problem_count?: number;
    kind_of_problem?: string[];
    kind_of_problem_etc?: string;
    four_m_factors?: string[];
    four_m_etc?: string;
    containment_target_at?: string;
    containment_target_date?: string;
    containment_actual_date?: string | null;
    cars_return_target_date?: string;
    cars_return_actual_date?: string | null;
    cm_adoption_target_date?: string;
    cm_adoption_actual_date?: string | null;
    lesson_learned_target_date?: string | null;
    lesson_learned_actual_date?: string | null;
    yokotenkai_notes?: string;
    doc_updates?: string[];
    doc_updates_other?: string;
    effectiveness_checks?: string[];
    effectiveness_notes?: string;
}

interface TroubleEditFormState {
    id: number;
    receipt_code: string;
    part_summary: string;
    status: TroubleStatus;
    severity: TroubleSeverity;
    title: string;
    root_cause: string;
    countermeasure: string;
    pic_name: string;
    due_date: string;
    occurance_place: string;
    occurance_process: string;
    production_date: string;
    production_shift: string;
    prod_operator_name: string;
    prod_operator_position: string;
    finding_inspector_name: string;
    finding_inspector_soy: string;
    outflow_inspector_name: string;
    outflow_inspector_soy: string;
    repeated_claim_count: number;
    repeated_problem_count: number;
    kind_of_problem: string[];
    kind_of_problem_etc: string;
    four_m_factors: string[];
    four_m_etc: string;
    containment_target_date: string;
    containment_actual_date: string;
    cars_return_target_date: string;
    cars_return_actual_date: string;
    cm_adoption_target_date: string;
    cm_adoption_actual_date: string;
    lesson_learned_target_date: string;
    lesson_learned_actual_date: string;
    yokotenkai_notes: string;
    doc_updates: string[];
    doc_updates_other: string;
    effectiveness_checks: string[];
    effectiveness_notes: string;
}

const KIND_OF_PROBLEM_OPTIONS = [
    { key: 'appr', label: 'Appr. (Appearance)' },
    { key: 'dim', label: 'Dim. (Dimension)' },
    { key: 'etc', label: 'Etc. (Lainnya)' },
] as const;

const FOUR_M_OPTIONS = [
    { key: 'man', label: 'Man' },
    { key: 'machine', label: 'Machine' },
    { key: 'material', label: 'Material' },
    { key: 'method', label: 'Method' },
    { key: 'etc', label: 'Etc. (Lainnya)' },
] as const;

const DOC_UPDATE_OPTIONS = [
    { key: 'fmea', label: 'FMEA' },
    { key: 'control_plan', label: 'Control Plan' },
    { key: 'insp_std', label: 'Insp. Std' },
    { key: 'wi_qpoint', label: 'WI / Q-Point' },
    { key: 'other', label: 'Other' },
] as const;

const EFFECTIVENESS_OPTIONS = [
    { key: 'effective', label: 'Effective (Tidak Terulang)' },
    { key: 'monitoring', label: 'Perlu Monitoring Lanjut' },
    { key: 'not_effective', label: 'Not Effective (Re-Action)' },
] as const;

function buildEditStateFromRow(r: TroubleRow): TroubleEditFormState {
    return {
        id: r.id,
        receipt_code: r.receipt_code,
        part_summary: r.part_summary,
        status: r.status,
        severity: r.severity,
        title: r.title || '',
        root_cause: r.root_cause || '',
        countermeasure: r.countermeasure || '',
        pic_name: r.pic_name || '',
        due_date: r.due_date || '',
        occurance_place:
            r.occurance_place ||
            [r.qgate_name, r.working_area_name].filter(Boolean).join(' · '),
        occurance_process: r.occurance_process || '',
        production_date: r.production_date || r.working_date || '',
        production_shift: r.production_shift || r.shift_name || '',
        prod_operator_name: r.prod_operator_name || '',
        prod_operator_position: r.prod_operator_position || '',
        finding_inspector_name: r.finding_inspector_name || '',
        finding_inspector_soy: r.finding_inspector_soy || '',
        outflow_inspector_name: r.outflow_inspector_name || '',
        outflow_inspector_soy: r.outflow_inspector_soy || '',
        repeated_claim_count: Number(r.repeated_claim_count || 0),
        repeated_problem_count: Number(r.repeated_problem_count || 0),
        kind_of_problem: Array.isArray(r.kind_of_problem) ? r.kind_of_problem : [],
        kind_of_problem_etc: r.kind_of_problem_etc || '',
        four_m_factors: Array.isArray(r.four_m_factors) ? r.four_m_factors : [],
        four_m_etc: r.four_m_etc || '',
        containment_target_date: r.containment_target_date || '',
        containment_actual_date: r.containment_actual_date || '',
        cars_return_target_date: r.cars_return_target_date || '',
        cars_return_actual_date: r.cars_return_actual_date || '',
        cm_adoption_target_date: r.cm_adoption_target_date || '',
        cm_adoption_actual_date: r.cm_adoption_actual_date || '',
        lesson_learned_target_date: r.lesson_learned_target_date || '',
        lesson_learned_actual_date: r.lesson_learned_actual_date || '',
        yokotenkai_notes: r.yokotenkai_notes || '',
        doc_updates: Array.isArray(r.doc_updates) ? r.doc_updates : [],
        doc_updates_other: r.doc_updates_other || '',
        effectiveness_checks: Array.isArray(r.effectiveness_checks) ? r.effectiveness_checks : [],
        effectiveness_notes: r.effectiveness_notes || '',
    };
}

interface TroubleSummary {
    total: number;
    open_count: number;
    investigating_count: number;
    countermeasure_count: number;
    closed_count: number;
    critical_open: number;
}

const STATUS_META: Record<TroubleStatus, { label: string; cls: string }> = {
    open: {
        label: 'Open',
        cls: 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800',
    },
    investigating: {
        label: 'Investigasi',
        cls: 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800',
    },
    countermeasure: {
        label: 'Countermeasure',
        cls: 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800',
    },
    closed: {
        label: 'Closed',
        cls: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800',
    },
};

const SEVERITY_META: Record<TroubleSeverity, { label: string; cls: string }> = {
    low: {
        label: 'Low',
        cls: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200',
    },
    medium: {
        label: 'Medium',
        cls: 'bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200',
    },
    high: {
        label: 'High',
        cls: 'bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-200',
    },
    critical: {
        label: 'Critical',
        cls: 'bg-rose-600 text-white font-bold',
    },
};

export const TroubleRegistrationPage: React.FC = () => {
    const navigate = useNavigate();
    const prefersReduced = useReducedMotion();

    const [items, setItems] = useState<TroubleRow[]>([]);
    const [summary, setSummary] = useState<TroubleSummary>({
        total: 0,
        open_count: 0,
        investigating_count: 0,
        countermeasure_count: 0,
        closed_count: 0,
        critical_open: 0,
    });
    const [capabilities, setCapabilities] = useState({ can_manage: false, can_export: false });
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [loading, setLoading] = useState(true);

    // Filters
    const [plant, setPlant] = useState<'' | 'KIIC' | 'GIIC' | 'CUSTOMER'>('');
    const [status, setStatus] = useState<'' | TroubleStatus>('');
    const [severity, setSeverity] = useState<'' | TroubleSeverity>('');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [search, setSearch] = useState('');

    // Selection & Bulk delete
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [deleteConfirmIds, setDeleteConfirmIds] = useState<number[] | null>(null);
    const [deleting, setDeleting] = useState(false);

    // Edit Modal (Unified Kelola: Detail Kejadian + 4M + Action Plan + Status)
    const [editModal, setEditModal] = useState<TroubleEditFormState | null>(null);
    const [activeSectionTab, setActiveSectionTab] = useState<'incident' | 'fourm' | 'action'>('incident');
    const modalScrollRef = useRef<HTMLDivElement>(null);
    const modalProgressRef = useRef<HTMLDivElement>(null);
    const programmaticScrollRef = useRef<boolean>(false);
    const scrollRafRef = useRef<number | null>(null);
    const secIncidentRef = useRef<HTMLDivElement>(null);
    const secFourMRef = useRef<HTMLDivElement>(null);
    const secActionRef = useRef<HTMLDivElement>(null);
    const [saving, setSaving] = useState(false);
    const [exportBusy, setExportBusy] = useState<'xlsx' | 'csv' | 'pdf' | null>(null);
    const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const editRef = useRef<HTMLDivElement>(null);
    const deleteRef = useRef<HTMLDivElement>(null);
    useDialogFocus(editRef, () => setEditModal(null), saving, Boolean(editModal));
    useDialogFocus(deleteRef, () => setDeleteConfirmIds(null), deleting, Boolean(deleteConfirmIds));

    const buildQuery = useCallback(() => {
        const params = new URLSearchParams();
        if (plant) params.set('plant', plant);
        if (status) params.set('status', status);
        if (severity) params.set('severity', severity);
        if (dateFrom) params.set('date_from', dateFrom);
        if (dateTo) params.set('date_to', dateTo);
        if (search.trim()) params.set('search', search.trim());
        return params;
    }, [plant, status, severity, dateFrom, dateTo, search]);

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const params = buildQuery();
            params.set('page', String(page));
            params.set('limit', '20');
            const res = await apiRequest<{
                items: TroubleRow[];
                summary: TroubleSummary;
                pagination: { page: number; total_pages: number; total: number };
                capabilities: { can_manage: boolean; can_export: boolean };
            }>(`/trouble?${params.toString()}`);
            setItems(res.items || []);
            if (res.summary) setSummary(res.summary);
            setTotalPages(res.pagination?.total_pages || 1);
            if (res.capabilities) setCapabilities(res.capabilities);
            setSelectedIds([]);
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal memuat daftar Trouble Registration.'),
            });
        } finally {
            setLoading(false);
        }
    }, [buildQuery, page]);

    useEffect(() => {
        void loadData();
    }, [loadData]);

    const handleReset = () => {
        setPlant('');
        setStatus('');
        setSeverity('');
        setDateFrom('');
        setDateTo('');
        setSearch('');
        setPage(1);
    };

    const toggleSelectId = (id: number) => {
        setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };

    const toggleSelectAll = () => {
        const allIds = items.map((i) => i.id);
        const allSelected = allIds.length > 0 && allIds.every((id) => selectedIds.includes(id));
        setSelectedIds(allSelected ? [] : allIds);
    };

    const toggleChecklistValue = (
        field: 'kind_of_problem' | 'four_m_factors' | 'doc_updates' | 'effectiveness_checks',
        value: string
    ) => {
        setEditModal((prev) => {
            if (!prev) return prev;
            const current = prev[field];
            const next = current.includes(value)
                ? current.filter((v) => v !== value)
                : [...current, value];
            return { ...prev, [field]: next };
        });
    };

    const syncModalScrollSpy = useCallback(() => {
        const container = modalScrollRef.current;
        if (!container) return;

        const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
        const progress = Math.min(1, Math.max(0, container.scrollTop / maxScroll));
        if (modalProgressRef.current) {
            modalProgressRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
        }

        if (programmaticScrollRef.current) return;

        // If scrolled near the bottom, activate section 3 cleanly
        if (container.scrollTop + container.clientHeight >= container.scrollHeight - 28) {
            setActiveSectionTab((prev) => (prev === 'action' ? prev : 'action'));
            return;
        }

        // If scrolled near the very top, activate section 1 cleanly
        if (container.scrollTop <= 16) {
            setActiveSectionTab((prev) => (prev === 'incident' ? prev : 'incident'));
            return;
        }

        const containerTop = container.getBoundingClientRect().top;
        const anchorY = containerTop + Math.min(180, container.clientHeight * 0.28);
        const sections: Array<{ id: 'incident' | 'fourm' | 'action'; el: HTMLDivElement | null }> = [
            { id: 'incident', el: secIncidentRef.current },
            { id: 'fourm', el: secFourMRef.current },
            { id: 'action', el: secActionRef.current },
        ];

        let detected: 'incident' | 'fourm' | 'action' = 'incident';
        for (const sec of sections) {
            if (!sec.el) continue;
            if (sec.el.getBoundingClientRect().top <= anchorY) {
                detected = sec.id;
            }
        }
        setActiveSectionTab((prev) => (prev === detected ? prev : detected));
    }, []);

    const handleModalScroll = useCallback(() => {
        if (scrollRafRef.current !== null) return;
        scrollRafRef.current = window.requestAnimationFrame(() => {
            scrollRafRef.current = null;
            syncModalScrollSpy();
        });
    }, [syncModalScrollSpy]);

    const cancelProgrammaticScroll = useCallback(() => {
        if (!programmaticScrollRef.current) return;
        programmaticScrollRef.current = false;
        if (modalScrollRef.current) {
            gsap.killTweensOf(modalScrollRef.current);
        }
    }, []);

    useEffect(() => {
        if (!editModal) {
            programmaticScrollRef.current = false;
            if (scrollRafRef.current !== null) {
                window.cancelAnimationFrame(scrollRafRef.current);
                scrollRafRef.current = null;
            }
            return;
        }
        // Reset scroll to top when opening a Trouble modal
        const raf = window.requestAnimationFrame(() => {
            if (modalScrollRef.current) {
                modalScrollRef.current.scrollTop = 0;
            }
            if (modalProgressRef.current) {
                modalProgressRef.current.style.transform = 'scaleX(0)';
            }
            setActiveSectionTab('incident');
        });
        return () => window.cancelAnimationFrame(raf);
    }, [editModal?.id]);

    const scrollModalToSection = (sec: 'incident' | 'fourm' | 'action') => {
        setActiveSectionTab(sec);
        const container = modalScrollRef.current;
        const target =
            sec === 'incident'
                ? secIncidentRef.current
                : sec === 'fourm'
                  ? secFourMRef.current
                  : secActionRef.current;
        if (!container || !target) return;

        const containerRect = container.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const rawTop = container.scrollTop + (targetRect.top - containerRect.top) - 12;
        const clampedTop = Math.max(0, Math.min(rawTop, container.scrollHeight - container.clientHeight));

        gsap.killTweensOf(container);
        if (prefersReduced) {
            container.scrollTop = clampedTop;
            syncModalScrollSpy();
            return;
        }

        programmaticScrollRef.current = true;
        gsap.to(container, {
            scrollTop: clampedTop,
            duration: 0.62,
            ease: 'power3.inOut',
            overwrite: 'auto',
            onUpdate: () => {
                const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
                const progress = Math.min(1, Math.max(0, container.scrollTop / maxScroll));
                if (modalProgressRef.current) {
                    modalProgressRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
                }
            },
            onComplete: () => {
                programmaticScrollRef.current = false;
                syncModalScrollSpy();
            },
        });
    };

    const handleSaveEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editModal || saving) return;
        setSaving(true);
        setBanner(null);
        try {
            const res = await apiRequest<{ message?: string }>(`/trouble/${editModal.id}`, {
                method: 'PUT',
                body: JSON.stringify({
                    status: editModal.status,
                    severity: editModal.severity,
                    title: editModal.title,
                    root_cause: editModal.root_cause,
                    countermeasure: editModal.countermeasure,
                    pic_name: editModal.pic_name,
                    due_date: editModal.due_date || null,
                    prod_operator_name: editModal.prod_operator_name,
                    prod_operator_position: editModal.prod_operator_position,
                    finding_inspector_name: editModal.finding_inspector_name,
                    finding_inspector_soy: editModal.finding_inspector_soy,
                    outflow_inspector_name: editModal.outflow_inspector_name,
                    outflow_inspector_soy: editModal.outflow_inspector_soy,
                    repeated_claim_count: editModal.repeated_claim_count,
                    repeated_problem_count: editModal.repeated_problem_count,
                    kind_of_problem: editModal.kind_of_problem,
                    kind_of_problem_etc: editModal.kind_of_problem_etc,
                    four_m_factors: editModal.four_m_factors,
                    four_m_etc: editModal.four_m_etc,
                    containment_actual_date: editModal.containment_actual_date || null,
                    cars_return_actual_date: editModal.cars_return_actual_date || null,
                    cm_adoption_actual_date: editModal.cm_adoption_actual_date || null,
                    lesson_learned_target_date: editModal.lesson_learned_target_date || null,
                    lesson_learned_actual_date: editModal.lesson_learned_actual_date || null,
                    yokotenkai_notes: editModal.yokotenkai_notes,
                    doc_updates: editModal.doc_updates,
                    doc_updates_other: editModal.doc_updates_other,
                    effectiveness_checks: editModal.effectiveness_checks,
                    effectiveness_notes: editModal.effectiveness_notes,
                }),
            });
            setBanner({
                type: 'success',
                text: res.message || `Data Trouble ${editModal.receipt_code} berhasil diperbarui.`,
            });
            setEditModal(null);
            await loadData();
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal memperbarui data Trouble Registration.'),
            });
        } finally {
            setSaving(false);
        }
    };

    const handleExecuteDelete = async () => {
        if (!deleteConfirmIds?.length || deleting) return;
        setDeleting(true);
        setBanner(null);
        try {
            if (deleteConfirmIds.length === 1) {
                const res = await apiRequest<{ message?: string }>(`/trouble/${deleteConfirmIds[0]}`, {
                    method: 'DELETE',
                });
                setBanner({
                    type: 'success',
                    text: res.message || 'Data Trouble Registration berhasil dihapus.',
                });
            } else {
                const res = await apiRequest<{ message?: string }>('/trouble/bulk-delete', {
                    method: 'POST',
                    body: JSON.stringify({ ids: deleteConfirmIds }),
                });
                setBanner({
                    type: 'success',
                    text: res.message || `${deleteConfirmIds.length} data Trouble Registration berhasil dihapus.`,
                });
            }
            setDeleteConfirmIds(null);
            await loadData();
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal menghapus data Trouble Registration.'),
            });
        } finally {
            setDeleting(false);
        }
    };

    const handleExport = async (fmt: 'xlsx' | 'csv' | 'pdf') => {
        if (exportBusy) return;
        setExportBusy(fmt);
        setBanner(null);
        try {
            const params = buildQuery();
            params.set('format', fmt === 'pdf' ? 'json' : fmt);
            const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            const tag = plant ? `_${plant.toLowerCase()}` : '';

            if (fmt === 'xlsx' || fmt === 'csv') {
                await downloadAuthenticatedFile(
                    `/trouble/export?${params.toString()}`,
                    `trouble_registration${tag}_${stamp}.${fmt}`
                );
                return;
            }

            const res = await apiRequest<{ items: TroubleRow[] }>(
                `/trouble/export?${params.toString()}`
            );
            const rows = res.items || [];
            const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
            doc.setFillColor(180, 83, 9);
            doc.rect(14, 10, 269, 15, 'F');
            doc.setTextColor(255, 255, 255);
            doc.setFontSize(13);
            doc.setFont('helvetica', 'bold');
            doc.text(
                `SYSTEM-QGATE - LAPORAN TROUBLE REGISTRATION${plant ? ` (${plant})` : ''}`,
                18,
                19.5
            );
            doc.setTextColor(51, 65, 85);
            doc.setFontSize(8.5);
            doc.setFont('helvetica', 'normal');
            doc.text(
                `Diekspor: ${new Date().toLocaleString('id-ID')} | Plant: ${plant || 'Semua'} | Total Kasus: ${rows.length}`,
                14,
                30
            );
            autoTable(doc, {
                startY: 34,
                head: [
                    [
                        'No Trouble',
                        'Receipt',
                        'Tanggal',
                        'Plant',
                        'Area / Location',
                        'Part & Spesifik NG',
                        'Jenis NG',
                        'NG',
                        'Severity',
                        'Status',
                        'PIC',
                        'Root Cause',
                        'Countermeasure',
                    ],
                ],
                body: rows.map((r) => [
                    `TRB-${String(r.id).padStart(4, '0')}`,
                    r.receipt_code,
                    r.working_date,
                    r.plant,
                    `${r.working_area_name}${r.qgate_name ? ` (${r.qgate_name})` : ''}`,
                    `${r.part_summary}${r.spesifik_summary ? `\n[${r.spesifik_summary}]` : ''}`,
                    r.ng_summary || '-',
                    r.total_ng,
                    r.severity.toUpperCase(),
                    r.status.toUpperCase(),
                    r.pic_name || '-',
                    r.root_cause || '-',
                    r.countermeasure || '-',
                ]),
                theme: 'striped',
                styles: { fontSize: 7, cellPadding: 1.8 },
                headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
            });
            await saveOrDownloadBlob(doc.output('blob'), `trouble_registration${tag}_${stamp}.pdf`);
        } catch (err) {
            setBanner({
                type: 'error',
                text: toFriendlyErrorMessage(err, 'Gagal mengekspor laporan Trouble Registration.'),
            });
        } finally {
            setExportBusy(null);
        }
    };

    const exportMenuItems = [
        {
            id: 'xlsx',
            label: exportBusy === 'xlsx' ? 'Menyiapkan Excel...' : 'Ekspor ke Excel (.xlsx)',
            description: 'Laporan lengkap siap olah untuk rapat QA',
            icon:
                exportBusy === 'xlsx' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-teal-500" />
                ) : (
                    <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
                ),
            disabled: exportBusy !== null || summary.total === 0,
            onClick: () => void handleExport('xlsx'),
        },
        {
            id: 'csv',
            label: exportBusy === 'csv' ? 'Menyiapkan CSV...' : 'Ekspor ke CSV (.csv)',
            description: 'Format datar untuk analisis cepat',
            icon:
                exportBusy === 'csv' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-teal-500" />
                ) : (
                    <Download className="w-4 h-4 text-sky-500" />
                ),
            disabled: exportBusy !== null || summary.total === 0,
            onClick: () => void handleExport('csv'),
        },
        {
            id: 'pdf',
            label: exportBusy === 'pdf' ? 'Menyiapkan PDF...' : 'Ekspor ke PDF (.pdf)',
            description: 'Dokumen cetak landscape A4',
            icon:
                exportBusy === 'pdf' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-teal-500" />
                ) : (
                    <FileText className="w-4 h-4 text-rose-500" />
                ),
            disabled: exportBusy !== null || summary.total === 0,
            onClick: () => void handleExport('pdf'),
        },
    ];

    return (
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 space-y-5">
            {/* Header */}
            <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                        <AlertTriangle className="w-6 h-6 text-amber-500 shrink-0" />
                        <span>Trouble Registration</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                        Daftar temuan NG yang ditandai oleh Leader / Supervisor ke atas untuk tindak lanjut investigasi, root cause, dan countermeasure.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => navigate('/inspections')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition"
                    >
                        <span>Pilih dari Riwayat Input</span>
                    </button>
                    {capabilities.can_export && (
                        <DropdownMenu
                            label={exportBusy ? 'Mengekspor...' : 'Ekspor'}
                            icon={
                                exportBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500" />
                                ) : (
                                    <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                                )
                            }
                            disabled={exportBusy !== null || summary.total === 0}
                            items={exportMenuItems}
                            menuWidthClass="w-60"
                        />
                    )}
                    <button
                        type="button"
                        onClick={() => void loadData()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-teal-500' : ''}`} />
                        <span className="hidden sm:inline">Segarkan</span>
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

            {/* KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5">
                    <span className="text-[11px] font-semibold uppercase text-slate-500">Total Kasus</span>
                    <p className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-1">
                        {summary.total}
                    </p>
                </div>
                <div className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-white dark:bg-[#111827] p-3.5">
                    <span className="text-[11px] font-semibold uppercase text-rose-600 dark:text-rose-400 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Open
                    </span>
                    <p className="text-2xl font-black font-mono text-rose-600 dark:text-rose-400 mt-1">
                        {summary.open_count}
                    </p>
                </div>
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-white dark:bg-[#111827] p-3.5">
                    <span className="text-[11px] font-semibold uppercase text-amber-700 dark:text-amber-300">
                        Investigasi
                    </span>
                    <p className="text-2xl font-black font-mono text-amber-600 dark:text-amber-400 mt-1">
                        {summary.investigating_count}
                    </p>
                </div>
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/50 bg-white dark:bg-[#111827] p-3.5">
                    <span className="text-[11px] font-semibold uppercase text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                        <Wrench className="w-3 h-3" /> Countermeasure
                    </span>
                    <p className="text-2xl font-black font-mono text-indigo-600 dark:text-indigo-400 mt-1">
                        {summary.countermeasure_count}
                    </p>
                </div>
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-white dark:bg-[#111827] p-3.5">
                    <span className="text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">
                        Closed
                    </span>
                    <p className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                        {summary.closed_count}
                    </p>
                </div>
                <div className="rounded-xl border border-rose-500/40 bg-rose-50/60 dark:bg-rose-950/30 p-3.5">
                    <span className="text-[11px] font-semibold uppercase text-rose-700 dark:text-rose-300 flex items-center gap-1">
                        <ShieldAlert className="w-3 h-3" /> Critical Aktif
                    </span>
                    <p className="text-2xl font-black font-mono text-rose-700 dark:text-rose-300 mt-1">
                        {summary.critical_open}
                    </p>
                </div>
            </div>

            {/* Filter Toolbar */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
                    <div className="relative lg:col-span-2">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setPage(1);
                            }}
                            placeholder="Cari receipt, part number, judul, PIC, root cause..."
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                        />
                    </div>
                    <select
                        aria-label="Filter Plant"
                        value={plant}
                        onChange={(e) => {
                            setPlant(e.target.value as '' | 'KIIC' | 'GIIC' | 'CUSTOMER');
                            setPage(1);
                        }}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100"
                    >
                        <option value="">Semua Plant</option>
                        <option value="KIIC">KIIC</option>
                        <option value="GIIC">GIIC</option>
                        <option value="CUSTOMER">Customer</option>
                    </select>
                    <select
                        aria-label="Filter Status"
                        value={status}
                        onChange={(e) => {
                            setStatus(e.target.value as '' | TroubleStatus);
                            setPage(1);
                        }}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100"
                    >
                        <option value="">Semua Status</option>
                        <option value="open">Open</option>
                        <option value="investigating">Investigasi</option>
                        <option value="countermeasure">Countermeasure</option>
                        <option value="closed">Closed</option>
                    </select>
                    <select
                        aria-label="Filter Severity"
                        value={severity}
                        onChange={(e) => {
                            setSeverity(e.target.value as '' | TroubleSeverity);
                            setPage(1);
                        }}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100"
                    >
                        <option value="">Semua Severity</option>
                        <option value="critical">Critical</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                    </select>
                    <button
                        type="button"
                        onClick={handleReset}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                        <RotateCcw className="w-3.5 h-3.5" /> Reset
                    </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-slate-500">Periode Tanggal Kerja:</span>
                        <input
                            type="date"
                            value={dateFrom}
                            onChange={(e) => {
                                setDateFrom(e.target.value);
                                setPage(1);
                            }}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-100"
                        />
                        <span className="text-slate-400">s/d</span>
                        <input
                            type="date"
                            value={dateTo}
                            onChange={(e) => {
                                setDateTo(e.target.value);
                                setPage(1);
                            }}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-100"
                        />
                    </div>

                    {capabilities.can_manage && selectedIds.length > 0 && (
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                                {selectedIds.length} dipilih
                            </span>
                            <button
                                type="button"
                                onClick={() => setDeleteConfirmIds(selectedIds)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white"
                            >
                                <Trash2 className="w-3.5 h-3.5" /> Hapus Terpilih
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* Table + Mobile Cards */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
                {/* Mobile cards */}
                <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {loading ? (
                        <DetailCardsSkeleton count={4} label="Memuat data Trouble Registration..." className="p-3.5 space-y-3" />
                    ) : items.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                            Belum ada data Trouble Registration. Tandai riwayat inspeksi dari menu <strong>Riwayat Input</strong>.
                        </div>
                    ) : (
                        items.map((r) => (
                            <div key={r.id} className="p-4 space-y-2.5">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-start gap-2">
                                        {capabilities.can_manage && (
                                            <input
                                                type="checkbox"
                                                checked={selectedIds.includes(r.id)}
                                                onChange={() => toggleSelectId(r.id)}
                                                className="mt-1 rounded border-slate-400 text-teal-600"
                                            />
                                        )}
                                        <div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-300">
                                                    TRB-{String(r.id).padStart(4, '0')}
                                                </span>
                                                <span className="font-mono text-[11px] text-teal-700 dark:text-teal-300">
                                                    {r.receipt_code}
                                                </span>
                                                <span className={`rounded px-1.5 py-0.5 text-[10px] ${SEVERITY_META[r.severity].cls}`}>
                                                    {SEVERITY_META[r.severity].label}
                                                </span>
                                            </div>
                                            <p className="text-xs font-semibold text-slate-900 dark:text-white mt-0.5">
                                                {r.title || r.part_summary}
                                            </p>
                                        </div>
                                    </div>
                                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold shrink-0 ${STATUS_META[r.status].cls}`}>
                                        {STATUS_META[r.status].label}
                                    </span>
                                </div>
                                <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                                    <div>
                                        {r.working_date} · {r.plant} · {r.working_area_name}
                                        {r.qgate_name ? ` (${r.qgate_name})` : ''}
                                    </div>
                                    <div>
                                        Part: <strong className="font-mono">{r.part_summary || '-'}</strong> · NG:{' '}
                                        <strong className="text-rose-600 dark:text-rose-400">{r.total_ng}</strong>
                                    </div>
                                    {r.spesifik_summary && (
                                        <div>
                                            Spesifik Part NG: <strong>{r.spesifik_summary}</strong>
                                        </div>
                                    )}
                                    {r.pic_name && (
                                        <div>
                                            PIC: <strong>{r.pic_name}</strong> {r.due_date ? `· Target: ${r.due_date}` : ''}
                                        </div>
                                    )}
                                </div>
                                {capabilities.can_manage && (
                                    <div className="flex gap-2 pt-1">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setActiveSectionTab('incident');
                                                setEditModal(buildEditStateFromRow(r));
                                            }}
                                            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 py-1.5 text-xs font-semibold text-white"
                                        >
                                            <Edit3 className="w-3.5 h-3.5" /> Kelola (4M &amp; Action)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setDeleteConfirmIds([r.id])}
                                            className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))
                    )}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                        <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                                {capabilities.can_manage && (
                                    <th className="px-3 py-3 w-8">
                                        <input
                                            type="checkbox"
                                            aria-label="Pilih semua Trouble"
                                            checked={items.length > 0 && items.every((i) => selectedIds.includes(i.id))}
                                            onChange={toggleSelectAll}
                                            className="rounded border-slate-400 text-teal-600"
                                        />
                                    </th>
                                )}
                                <th className="px-3.5 py-3">Kode &amp; Tanggal</th>
                                <th className="px-3.5 py-3">Part &amp; Spesifik Part NG</th>
                                <th className="px-3.5 py-3">Masalah &amp; Jenis NG</th>
                                <th className="px-3.5 py-3">PIC &amp; Countermeasure</th>
                                <th className="px-3.5 py-3">Severity &amp; Status</th>
                                <th className="px-3.5 py-3 text-right">Aksi</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {loading ? (
                                <TableRowsSkeleton rows={6} columns={7} label="Memuat data Trouble Registration..." />
                            ) : items.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                                        Belum ada data Trouble Registration. Leader / Supervisor dapat menandai riwayat dari menu{' '}
                                        <button
                                            type="button"
                                            onClick={() => navigate('/inspections')}
                                            className="text-teal-600 dark:text-teal-400 font-semibold hover:underline"
                                        >
                                            Riwayat Input
                                        </button>
                                        .
                                    </td>
                                </tr>
                            ) : (
                                items.map((r) => (
                                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 align-top">
                                        {capabilities.can_manage && (
                                            <td className="px-3 py-3">
                                                <input
                                                    type="checkbox"
                                                    aria-label={`Pilih TRB-${r.id}`}
                                                    checked={selectedIds.includes(r.id)}
                                                    onChange={() => toggleSelectId(r.id)}
                                                    className="rounded border-slate-400 text-teal-600"
                                                />
                                            </td>
                                        )}
                                        <td className="px-3.5 py-3 whitespace-nowrap">
                                            <div className="font-mono font-bold text-amber-700 dark:text-amber-300">
                                                TRB-{String(r.id).padStart(4, '0')}
                                            </div>
                                            <div className="font-mono text-[11px] text-teal-700 dark:text-teal-300">
                                                {r.receipt_code}
                                            </div>
                                            <div className="text-[11px] text-slate-500 mt-0.5">
                                                {r.working_date} · {r.plant}
                                            </div>
                                        </td>
                                        <td className="px-3.5 py-3 max-w-[220px]">
                                            <div className="font-mono font-semibold text-slate-900 dark:text-white truncate">
                                                {r.part_summary || '-'}
                                            </div>
                                            {r.spesifik_summary && (
                                                <div className="text-[11px] text-indigo-700 dark:text-indigo-300 font-medium mt-0.5">
                                                    Spesifik: {r.spesifik_summary}
                                                </div>
                                            )}
                                            <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                                {r.working_area_name}
                                                {r.qgate_name ? ` · ${r.qgate_name}` : ''}
                                            </div>
                                        </td>
                                        <td className="px-3.5 py-3 max-w-[260px]">
                                            <div className="font-semibold text-slate-900 dark:text-white">
                                                {r.title || '-'}
                                            </div>
                                            <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                                Jenis NG: {r.ng_summary || '-'} ·{' '}
                                                <strong className="text-rose-600 dark:text-rose-400">
                                                    {r.total_ng} NG
                                                </strong>
                                            </div>
                                            {r.root_cause && (
                                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                                                    <strong>Root cause:</strong> {r.root_cause}
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-3.5 py-3 max-w-[220px]">
                                            <div className="font-medium text-slate-800 dark:text-slate-200">
                                                {r.pic_name || <span className="text-slate-400">Belum ada PIC</span>}
                                            </div>
                                            {r.due_date && (
                                                <div className="text-[11px] text-slate-500">Target: {r.due_date}</div>
                                            )}
                                            {r.countermeasure && (
                                                <div className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-1 line-clamp-2">
                                                    {r.countermeasure}
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-3.5 py-3 whitespace-nowrap space-y-1.5">
                                            <div>
                                                <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_META[r.status].cls}`}>
                                                    {STATUS_META[r.status].label}
                                                </span>
                                            </div>
                                            <div>
                                                <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold ${SEVERITY_META[r.severity].cls}`}>
                                                    {SEVERITY_META[r.severity].label}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-3.5 py-3 text-right whitespace-nowrap">
                                            {capabilities.can_manage && (
                                                <div className="inline-flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setActiveSectionTab('incident');
                                                            setEditModal(buildEditStateFromRow(r));
                                                        }}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 px-2.5 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                                                    >
                                                        <Edit3 className="w-3 h-3" /> Kelola
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setDeleteConfirmIds([r.id])}
                                                        title="Hapus permanen dari Trouble Registration"
                                                        className="rounded-lg border border-rose-500/40 p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            )}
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
                        Halaman {page} dari {totalPages} · Total {summary.total} kasus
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

            {/* Unified Kelola Modal: Detail Kejadian + Evaluasi + Kind of Problem + 4M + Action Plan + Status */}
            <AnimatePresence>
            {editModal && (
                <motion.div
                    initial={prefersReduced ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
                >
                    <motion.div
                        ref={editRef}
                        role="dialog"
                        aria-modal="true"
                        tabIndex={-1}
                        initial={prefersReduced ? false : { opacity: 0, scale: 0.96, y: 14 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 10 }}
                        transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                        className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden focus:outline-none"
                    >
                        {/* Modal Header + Quick-Jump Segmented Pills + Real-Time Scroll Progress */}
                        <div className="px-5 pt-4 pb-3 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0 relative">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                                        Kelola Trouble Registration &middot; TRB-{String(editModal.id).padStart(4, '0')}
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        {editModal.receipt_code} &middot; {editModal.part_summary}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setEditModal(null)}
                                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    aria-label="Tutup modal"
                                >
                                    <X className="w-5 h-5" />
                                </button>
                            </div>

                            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                                {([
                                    { id: 'incident', label: '1. Kejadian & Evaluasi' },
                                    { id: 'fourm', label: '2. Problem & 4M Analysis' },
                                    { id: 'action', label: '3. Action Plan & Status' },
                                ] as const).map((tab) => {
                                    const isActive = activeSectionTab === tab.id;
                                    return (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            onClick={() => scrollModalToSection(tab.id)}
                                            aria-current={isActive ? 'step' : undefined}
                                            className={`relative py-2 px-2 rounded-lg text-[11px] font-bold transition-colors duration-200 cursor-pointer ${
                                                isActive
                                                    ? '!text-white'
                                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                            }`}
                                        >
                                            {isActive && (
                                                <motion.span
                                                    layoutId="trouble-modal-tab"
                                                    transition={{
                                                        type: 'spring',
                                                        stiffness: 280,
                                                        damping: 28,
                                                        mass: 0.85,
                                                    }}
                                                    className="absolute inset-0 rounded-lg bg-teal-600 shadow-sm"
                                                />
                                            )}
                                            <span
                                                className="relative z-10"
                                                style={isActive ? { color: '#ffffff' } : undefined}
                                            >
                                                {tab.label}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                            {/* Smooth GPU scroll progress indicator */}
                            <div className="absolute bottom-0 inset-x-0 h-[2.5px] bg-slate-200/70 dark:bg-slate-800/80 overflow-hidden">
                                <div
                                    ref={modalProgressRef}
                                    style={{ transform: 'scaleX(0)', transformOrigin: 'left center' }}
                                    className="h-full w-full bg-gradient-to-r from-teal-500 via-indigo-500 to-amber-500 will-change-transform"
                                />
                            </div>
                        </div>

                        <form
                            onSubmit={(e) => void handleSaveEdit(e)}
                            className="flex-1 flex flex-col min-h-0 text-xs"
                        >
                            <div
                                ref={modalScrollRef}
                                onScroll={handleModalScroll}
                                onWheel={cancelProgrammaticScroll}
                                onTouchStart={cancelProgrammaticScroll}
                                className="flex-1 overflow-y-auto p-5 space-y-6 overscroll-contain"
                                data-lenis-prevent
                            >
                                {/* SECTION 1: Auto-filled Occurrence Info + Production & Inspector Evaluation */}
                                <section ref={secIncidentRef} className="space-y-3.5">
                                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
                                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                                            1. Data Kejadian (Otomatis dari Inspeksi) &amp; Evaluasi Personel
                                        </h3>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3">
                                        <div>
                                            <span className="text-[10px] font-bold uppercase text-slate-500 block">
                                                Occurance Place (Auto)
                                            </span>
                                            <span className="font-semibold text-slate-900 dark:text-white">
                                                {editModal.occurance_place || '-'}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-[10px] font-bold uppercase text-slate-500 block">
                                                Occurance Process (Auto)
                                            </span>
                                            <span className="font-semibold text-slate-900 dark:text-white">
                                                {editModal.occurance_process || '-'}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-[10px] font-bold uppercase text-slate-500 block">
                                                Production Date (Auto)
                                            </span>
                                            <span className="font-mono font-semibold text-slate-900 dark:text-white">
                                                {editModal.production_date || '-'}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-[10px] font-bold uppercase text-slate-500 block">
                                                Production Shift (Auto)
                                            </span>
                                            <span className="font-semibold text-slate-900 dark:text-white">
                                                {editModal.production_shift || '-'}
                                            </span>
                                        </div>
                                    </div>

                                    <label className="block space-y-1">
                                        <span className="font-semibold text-slate-700 dark:text-slate-200">Judul Masalah</span>
                                        <input
                                            type="text"
                                            maxLength={200}
                                            value={editModal.title}
                                            onChange={(e) => setEditModal({ ...editModal, title: e.target.value })}
                                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                        />
                                    </label>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                                            <p className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300">
                                                Production Operator
                                            </p>
                                            <input
                                                type="text"
                                                placeholder="Operator Name / ID"
                                                value={editModal.prod_operator_name}
                                                onChange={(e) =>
                                                    setEditModal({ ...editModal, prod_operator_name: e.target.value })
                                                }
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-900 dark:text-white"
                                            />
                                            <input
                                                type="text"
                                                placeholder="Position Operator"
                                                value={editModal.prod_operator_position}
                                                onChange={(e) =>
                                                    setEditModal({ ...editModal, prod_operator_position: e.target.value })
                                                }
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-900 dark:text-white"
                                            />
                                        </div>

                                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                                            <p className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300">
                                                Quality Inspector (Founding)
                                            </p>
                                            <input
                                                type="text"
                                                placeholder="Inspector Name / ID"
                                                value={editModal.finding_inspector_name}
                                                onChange={(e) =>
                                                    setEditModal({ ...editModal, finding_inspector_name: e.target.value })
                                                }
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-900 dark:text-white"
                                            />
                                            <input
                                                type="text"
                                                placeholder="SOY of Inspector (Founding)"
                                                value={editModal.finding_inspector_soy}
                                                onChange={(e) =>
                                                    setEditModal({ ...editModal, finding_inspector_soy: e.target.value })
                                                }
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-900 dark:text-white"
                                            />
                                        </div>

                                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                                            <p className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300">
                                                Quality Inspector (Outflow)
                                            </p>
                                            <input
                                                type="text"
                                                placeholder="Inspector Name / ID (Outflow)"
                                                value={editModal.outflow_inspector_name}
                                                onChange={(e) =>
                                                    setEditModal({ ...editModal, outflow_inspector_name: e.target.value })
                                                }
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-900 dark:text-white"
                                            />
                                            <input
                                                type="text"
                                                placeholder="SOY of Inspector (Outflow)"
                                                value={editModal.outflow_inspector_soy}
                                                onChange={(e) =>
                                                    setEditModal({ ...editModal, outflow_inspector_soy: e.target.value })
                                                }
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-900 dark:text-white"
                                            />
                                        </div>

                                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                                            <p className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300">
                                                Inspector Evaluation
                                            </p>
                                            <div className="grid grid-cols-2 gap-2">
                                                <label className="space-y-1">
                                                    <span className="text-[10px] text-slate-500">Repeated Claim</span>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        value={editModal.repeated_claim_count}
                                                        onChange={(e) =>
                                                            setEditModal({
                                                                ...editModal,
                                                                repeated_claim_count: Math.max(0, Number(e.target.value) || 0),
                                                            })
                                                        }
                                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-slate-900 dark:text-white"
                                                    />
                                                </label>
                                                <label className="space-y-1">
                                                    <span className="text-[10px] text-slate-500">Repeated Problem</span>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        value={editModal.repeated_problem_count}
                                                        onChange={(e) =>
                                                            setEditModal({
                                                                ...editModal,
                                                                repeated_problem_count: Math.max(0, Number(e.target.value) || 0),
                                                            })
                                                        }
                                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-slate-900 dark:text-white"
                                                    />
                                                </label>
                                            </div>
                                        </div>
                                    </div>
                                </section>

                                {/* SECTION 2: Kind of Problem & 4M Analysis */}
                                <section ref={secFourMRef} className="space-y-4">
                                    <div className="border-b border-slate-200 dark:border-slate-800 pb-1.5">
                                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                                            2. Kind of Problem &amp; 4M Analysis
                                        </h3>
                                    </div>

                                    {/* Kind of Problem */}
                                    <div className="space-y-2">
                                        <span className="font-bold text-slate-700 dark:text-slate-200 block">
                                            Kind of Problem (Checklist)
                                        </span>
                                        <div className="flex flex-wrap gap-2">
                                            {KIND_OF_PROBLEM_OPTIONS.map((opt) => {
                                                const checked = editModal.kind_of_problem.includes(opt.key);
                                                return (
                                                    <label
                                                        key={opt.key}
                                                        className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition ${
                                                            checked
                                                                ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
                                                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() => toggleChecklistValue('kind_of_problem', opt.key)}
                                                            className="rounded border-slate-400 text-teal-600 focus:ring-teal-500"
                                                        />
                                                        <span>{opt.label}</span>
                                                    </label>
                                                );
                                            })}
                                        </div>
                                        <AnimatePresence initial={false}>
                                            {editModal.kind_of_problem.includes('etc') && (
                                                <motion.div
                                                    initial={prefersReduced ? false : { opacity: 0, height: 0 }}
                                                    animate={{ opacity: 1, height: 'auto' }}
                                                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                                                    className="overflow-hidden"
                                                >
                                                    <textarea
                                                        rows={2}
                                                        value={editModal.kind_of_problem_etc}
                                                        onChange={(e) =>
                                                            setEditModal({ ...editModal, kind_of_problem_etc: e.target.value })
                                                        }
                                                        placeholder="Jelaskan Kind of Problem lainnya (Etc.)..."
                                                        className="mt-1 w-full rounded-xl border border-teal-400 dark:border-teal-600 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                                    />
                                                </motion.div>
                                            )}
                                        </AnimatePresence>
                                    </div>

                                    {/* 4M Analysis */}
                                    <div className="space-y-2">
                                        <span className="font-bold text-slate-700 dark:text-slate-200 block">
                                            4M Analysis (Checklist)
                                        </span>
                                        <div className="flex flex-wrap gap-2">
                                            {FOUR_M_OPTIONS.map((opt) => {
                                                const checked = editModal.four_m_factors.includes(opt.key);
                                                return (
                                                    <label
                                                        key={opt.key}
                                                        className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition ${
                                                            checked
                                                                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200'
                                                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() => toggleChecklistValue('four_m_factors', opt.key)}
                                                            className="rounded border-slate-400 text-indigo-600 focus:ring-indigo-500"
                                                        />
                                                        <span>{opt.label}</span>
                                                    </label>
                                                );
                                            })}
                                        </div>
                                        <AnimatePresence initial={false}>
                                            {editModal.four_m_factors.includes('etc') && (
                                                <motion.div
                                                    initial={prefersReduced ? false : { opacity: 0, height: 0 }}
                                                    animate={{ opacity: 1, height: 'auto' }}
                                                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                                                    className="overflow-hidden"
                                                >
                                                    <textarea
                                                        rows={2}
                                                        value={editModal.four_m_etc}
                                                        onChange={(e) =>
                                                            setEditModal({ ...editModal, four_m_etc: e.target.value })
                                                        }
                                                        placeholder="Jelaskan faktor 4M lainnya (Etc.)..."
                                                        className="mt-1 w-full rounded-xl border border-indigo-400 dark:border-indigo-600 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                                    />
                                                </motion.div>
                                            )}
                                        </AnimatePresence>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <label className="block space-y-1">
                                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                                                Akar Masalah (Root Cause)
                                            </span>
                                            <textarea
                                                rows={3}
                                                value={editModal.root_cause}
                                                onChange={(e) => setEditModal({ ...editModal, root_cause: e.target.value })}
                                                placeholder="Jelaskan hasil analisis penyebab terjadinya NG..."
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                            />
                                        </label>
                                        <label className="block space-y-1">
                                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                                                Tindakan Perbaikan (Countermeasure)
                                            </span>
                                            <textarea
                                                rows={3}
                                                value={editModal.countermeasure}
                                                onChange={(e) =>
                                                    setEditModal({ ...editModal, countermeasure: e.target.value })
                                                }
                                                placeholder="Tuliskan tindakan perbaikan & pencegahan agar tidak terulang..."
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                            />
                                        </label>
                                    </div>
                                </section>

                                {/* SECTION 3: Action Schedule (langsung di bawah 4M Analysis), Yokotenkai, Document Update, Effectiveness & Status */}
                                <section ref={secActionRef} className="space-y-4">
                                    <div className="border-b border-slate-200 dark:border-slate-800 pb-1.5">
                                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                                            3. Jadwal Tindakan (Auto-Target), Dokumen, Efektivitas &amp; Status
                                        </h3>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        {/* Containment 24H */}
                                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                                    Containment (24H)
                                                </span>
                                                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-teal-500/15 text-teal-700 dark:text-teal-300 font-bold">
                                                    Auto +24 Jam
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <span className="text-[10px] text-slate-500 block mb-0.5">Target (Otomatis)</span>
                                                    <input
                                                        type="date"
                                                        value={editModal.containment_target_date}
                                                        disabled
                                                        className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 px-2.5 py-1.5 text-slate-600 dark:text-slate-400 cursor-not-allowed"
                                                    />
                                                </div>
                                                <div>
                                                    <span className="text-[10px] text-slate-500 block mb-0.5">Actual (Manual)</span>
                                                    <input
                                                        type="date"
                                                        value={editModal.containment_actual_date}
                                                        onChange={(e) =>
                                                            setEditModal({ ...editModal, containment_actual_date: e.target.value })
                                                        }
                                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        {/* Document CARS Return 3 Days */}
                                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                                    Document CARS Return (3 Days)
                                                </span>
                                                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-teal-500/15 text-teal-700 dark:text-teal-300 font-bold">
                                                    Auto +3 Hari
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <span className="text-[10px] text-slate-500 block mb-0.5">Target (Otomatis)</span>
                                                    <input
                                                        type="date"
                                                        value={editModal.cars_return_target_date}
                                                        disabled
                                                        className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 px-2.5 py-1.5 text-slate-600 dark:text-slate-400 cursor-not-allowed"
                                                    />
                                                </div>
                                                <div>
                                                    <span className="text-[10px] text-slate-500 block mb-0.5">Actual (Manual)</span>
                                                    <input
                                                        type="date"
                                                        value={editModal.cars_return_actual_date}
                                                        onChange={(e) =>
                                                            setEditModal({ ...editModal, cars_return_actual_date: e.target.value })
                                                        }
                                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        {/* Countermeasure Adoption 3 Days */}
                                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                                    Countermeasure Adoption (3 Days)
                                                </span>
                                                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-teal-500/15 text-teal-700 dark:text-teal-300 font-bold">
                                                    Auto +3 Hari
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <span className="text-[10px] text-slate-500 block mb-0.5">Target (Otomatis)</span>
                                                    <input
                                                        type="date"
                                                        value={editModal.cm_adoption_target_date}
                                                        disabled
                                                        className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 px-2.5 py-1.5 text-slate-600 dark:text-slate-400 cursor-not-allowed"
                                                    />
                                                </div>
                                                <div>
                                                    <span className="text-[10px] text-slate-500 block mb-0.5">Actual (Manual)</span>
                                                    <input
                                                        type="date"
                                                        value={editModal.cm_adoption_actual_date}
                                                        onChange={(e) =>
                                                            setEditModal({ ...editModal, cm_adoption_actual_date: e.target.value })
                                                        }
                                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        {/* Lesson & Learned */}
                                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                                    Lesson &amp; Learned
                                                </span>
                                                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold">
                                                    Manual
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <span className="text-[10px] text-slate-500 block mb-0.5">Target</span>
                                                    <input
                                                        type="date"
                                                        value={editModal.lesson_learned_target_date}
                                                        onChange={(e) =>
                                                            setEditModal({ ...editModal, lesson_learned_target_date: e.target.value })
                                                        }
                                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
                                                    />
                                                </div>
                                                <div>
                                                    <span className="text-[10px] text-slate-500 block mb-0.5">Actual</span>
                                                    <input
                                                        type="date"
                                                        value={editModal.lesson_learned_actual_date}
                                                        onChange={(e) =>
                                                            setEditModal({ ...editModal, lesson_learned_actual_date: e.target.value })
                                                        }
                                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Yokotenkai */}
                                    <label className="block space-y-1">
                                        <span className="font-bold text-slate-700 dark:text-slate-200">
                                            Yokotenkai (Proses / Produk)
                                        </span>
                                        <textarea
                                            rows={2}
                                            value={editModal.yokotenkai_notes}
                                            onChange={(e) =>
                                                setEditModal({ ...editModal, yokotenkai_notes: e.target.value })
                                            }
                                            placeholder="Tuliskan horizontal deployment ke proses / produk sejenis..."
                                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                        />
                                    </label>

                                    {/* Review / Update Document */}
                                    <div className="space-y-2">
                                        <span className="font-bold text-slate-700 dark:text-slate-200 block">
                                            Review / Update Document
                                        </span>
                                        <div className="flex flex-wrap gap-2">
                                            {DOC_UPDATE_OPTIONS.map((opt) => {
                                                const checked = editModal.doc_updates.includes(opt.key);
                                                return (
                                                    <label
                                                        key={opt.key}
                                                        className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition ${
                                                            checked
                                                                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                                                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() => toggleChecklistValue('doc_updates', opt.key)}
                                                            className="rounded border-slate-400 text-amber-600 focus:ring-amber-500"
                                                        />
                                                        <span>{opt.label}</span>
                                                    </label>
                                                );
                                            })}
                                        </div>
                                        <AnimatePresence initial={false}>
                                            {editModal.doc_updates.includes('other') && (
                                                <motion.div
                                                    initial={prefersReduced ? false : { opacity: 0, height: 0 }}
                                                    animate={{ opacity: 1, height: 'auto' }}
                                                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                                                    className="overflow-hidden"
                                                >
                                                    <textarea
                                                        rows={2}
                                                        value={editModal.doc_updates_other}
                                                        onChange={(e) =>
                                                            setEditModal({ ...editModal, doc_updates_other: e.target.value })
                                                        }
                                                        placeholder="Sebutkan dokumen lainnya yang direview/diperbarui..."
                                                        className="mt-1 w-full rounded-xl border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                                    />
                                                </motion.div>
                                            )}
                                        </AnimatePresence>
                                    </div>

                                    {/* Effectiveness (After 3 Month) */}
                                    <div className="space-y-2">
                                        <span className="font-bold text-slate-700 dark:text-slate-200 block">
                                            Effectiveness (After 3 Month)
                                        </span>
                                        <div className="flex flex-wrap gap-2">
                                            {EFFECTIVENESS_OPTIONS.map((opt) => {
                                                const checked = editModal.effectiveness_checks.includes(opt.key);
                                                return (
                                                    <label
                                                        key={opt.key}
                                                        className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition ${
                                                            checked
                                                                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                                                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() =>
                                                                toggleChecklistValue('effectiveness_checks', opt.key)
                                                            }
                                                            className="rounded border-slate-400 text-emerald-600 focus:ring-emerald-500"
                                                        />
                                                        <span>{opt.label}</span>
                                                    </label>
                                                );
                                            })}
                                        </div>
                                        <input
                                            type="text"
                                            value={editModal.effectiveness_notes}
                                            onChange={(e) =>
                                                setEditModal({ ...editModal, effectiveness_notes: e.target.value })
                                            }
                                            placeholder="Catatan verifikasi efektivitas setelah 3 bulan (opsional)..."
                                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                        />
                                    </div>

                                    {/* PIC, Due Date, Severity & Status (renamed from Status Kasus -> Status) */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                                        <label className="space-y-1">
                                            <span className="font-bold text-slate-700 dark:text-slate-200">Status</span>
                                            <select
                                                value={editModal.status}
                                                onChange={(e) =>
                                                    setEditModal({ ...editModal, status: e.target.value as TroubleStatus })
                                                }
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-semibold text-slate-900 dark:text-white"
                                            >
                                                <option value="open">Open</option>
                                                <option value="investigating">Investigasi</option>
                                                <option value="countermeasure">Countermeasure</option>
                                                <option value="closed">Closed (Selesai)</option>
                                            </select>
                                        </label>
                                        <label className="space-y-1">
                                            <span className="font-bold text-slate-700 dark:text-slate-200">Severity</span>
                                            <select
                                                value={editModal.severity}
                                                onChange={(e) =>
                                                    setEditModal({
                                                        ...editModal,
                                                        severity: e.target.value as TroubleSeverity,
                                                    })
                                                }
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-semibold text-slate-900 dark:text-white"
                                            >
                                                <option value="low">Low</option>
                                                <option value="medium">Medium</option>
                                                <option value="high">High</option>
                                                <option value="critical">Critical</option>
                                            </select>
                                        </label>
                                        <label className="space-y-1">
                                            <span className="font-bold text-slate-700 dark:text-slate-200">PIC</span>
                                            <input
                                                type="text"
                                                maxLength={120}
                                                placeholder="Nama PIC"
                                                value={editModal.pic_name}
                                                onChange={(e) => setEditModal({ ...editModal, pic_name: e.target.value })}
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                            />
                                        </label>
                                        <label className="space-y-1">
                                            <span className="font-bold text-slate-700 dark:text-slate-200">Target Selesai</span>
                                            <input
                                                type="date"
                                                value={editModal.due_date}
                                                onChange={(e) => setEditModal({ ...editModal, due_date: e.target.value })}
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                                            />
                                        </label>
                                    </div>
                                </section>
                            </div>

                            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 shrink-0">
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => setEditModal(null)}
                                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-60 px-5 py-2 font-bold text-white shadow-sm cursor-pointer"
                                >
                                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                    Simpan Semua Tindak Lanjut
                                </button>
                            </div>
                        </form>
                    </motion.div>
                </motion.div>
            )}
            </AnimatePresence>

            {/* Hard Delete / Bulk Delete Confirmation */}
            {deleteConfirmIds && (
                <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
                    <div
                        ref={deleteRef}
                        role="dialog"
                        aria-modal="true"
                        tabIndex={-1}
                        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] p-5 shadow-2xl space-y-4 focus:outline-none"
                    >
                        <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                                <Trash2 className="w-5 h-5" />
                            </div>
                            <div className="space-y-1">
                                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                    Hapus {deleteConfirmIds.length} Data Trouble?
                                </h3>
                                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                    Tindakan ini akan menghapus permanen catatan dari daftar Trouble Registration. Data asli di Riwayat Input Inspeksi tetap aman dan tidak ikut terhapus.
                                </p>
                            </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={() => setDeleteConfirmIds(null)}
                                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                            >
                                Batal
                            </button>
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={() => void handleExecuteDelete()}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white"
                            >
                                {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                                Ya, Hapus Permanen
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
