import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertCircle,
    Camera,
    ImagePlus,
    Loader2,
    Plus,
    Save,
    Send,
    Trash2,
    X,
} from 'lucide-react';
import { ApiError, apiRequest } from '../utils/api';
import { triggerNotificationsRefresh } from '../utils/notifications';
import { generateUuid } from '../utils/browser';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { toFriendlyErrorMessage } from '../utils/friendlyError';
import {
    MAX_INSPECTION_PHOTOS_PER_LINE,
    formatPhotoSizeKb,
    prepareInspectionPhoto,
} from '../utils/imageUpload';
import {
    FieldErrorEntry,
    FormDefectDraft,
    FormLineDraft,
    IrqOptionsPayload,
    LinePhotoDraft,
    LineReplacementDraft,
    PartSearchItem,
    PartSelectorField,
    applyDefectRepairChange,
    applyLineNgChange,
    applyLineRepairChange,
    buildGroupedNgTypesForPart,
    createBlankDefect,
    createBlankLine,
    isSmeMethodOption,
} from '../pages/InspectionForm';
import { useAuth } from '../context/AuthContext';

export interface InspectionDefectDetail {
    id: number;
    ng_type_id: number | null;
    ng_type_name: string;
    subpart_id?: number | null;
    subpart_name?: string;
    ng_qty: number;
    repair_ok_qty: number;
    specified_ng_part: string;
    photos?: InspectionLinePhotoDetail[];
}

export interface InspectionLinePhotoDetail {
    id: number;
    photo_order: number;
    filename: string;
    original_name: string;
    file_size: number;
    mime_type: string;
    view_url: string;
}

export interface InspectionLineDetail {
    id: number;
    line_order: number;
    method_id: number | null;
    method_name: string;
    is_sme_check?: boolean;
    part_variant_id: number | null;
    part_number: string;
    part_name: string;
    model: string;
    product_type: string;
    manufactured_by: string;
    customer: string;
    subpart_id?: number | null;
    subpart_name?: string;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    replacement?: LineReplacementDraft;
    remarks: string;
    defects: InspectionDefectDetail[];
    photos?: InspectionLinePhotoDetail[];
}

export interface InspectionEditRequestRecord {
    id: number;
    batch_id: number;
    receipt_code?: string;
    batch_plant?: 'KIIC' | 'GIIC' | 'CUSTOMER';
    batch_working_date?: string;
    batch_working_area_name?: string;
    batch_inspector_name?: string;
    batch_status?: string;
    requested_by: number;
    requester_name: string;
    requester_username?: string;
    status: 'pending' | 'approved' | 'rejected' | 'cancelled';
    reason: string;
    before_snapshot: Record<string, unknown>;
    proposed_payload: Record<string, unknown>;
    reviewed_by: number | null;
    reviewer_name: string | null;
    review_note: string | null;
    reviewed_at: string | null;
    created_at: string;
    can_review?: boolean;
    self_approval_blocked?: boolean;
}

export interface InspectionBatchDetail {
    id: number;
    receipt_code: string;
    operation_id: string;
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
    qgate_id?: number | null;
    qgate_name?: string;
    source_type: string;
    notes: string;
    status: 'active' | 'deleted';
    delete_reason: string | null;
    deleted_at: string | null;
    deleted_by: number | null;
    deleted_by_name: string | null;
    created_at: string;
    updated_at: string;
    client_submitted_at?: string | null;
    temporary_actions?: { id: number; part_number: string; part_name: string; total_ok: number; total_ng: number; total_repair_ok: number; remark: string; working_area_name_snapshot: string }[];
    trouble_registration?: {
        id: number;
        status: string;
        severity: string;
        title: string;
        pic_name: string;
        registered_at: string;
    } | null;
    totals: {
        line_count: number;
        total_ok: number;
        total_ng: number;
        total_instant_repair: number;
        total_checked: number;
    };
    lines: InspectionLineDetail[];
    pending_edit_request: InspectionEditRequestRecord | null;
    edit_requests_history: InspectionEditRequestRecord[];
    capabilities: {
        can_request_edit: boolean;
        can_edit_direct: boolean;
        can_approve?: boolean;
        can_delete: boolean;
        can_restore: boolean;
        edit_window_expires_at: string;
        edit_block_reason: string | null;
    };
}

function toIntOrZero(val: string): number {
    return /^\d+$/.test(val.trim()) ? Number(val.trim()) : 0;
}

interface InspectionEditModalProps {
    mode: 'request_edit' | 'direct_edit';
    batch: InspectionBatchDetail;
    options: IrqOptionsPayload;
    onClose: () => void;
    onSaved: (message: string) => void;
}

export const InspectionEditModal: React.FC<InspectionEditModalProps> = ({
    mode,
    batch,
    options,
    onClose,
    onSaved,
}) => {
    const { user } = useAuth();
    const dialogRef = useRef<HTMLDivElement>(null);
    const formRef = useRef<HTMLFormElement>(null);
    const [saving, setSaving] = useState(false);
    const canEditReplacement =
        mode === 'direct_edit' ||
        user?.role_name?.trim().toLowerCase() === 'super admin' ||
        user?.plant === 'CUSTOMER' ||
        batch.plant === 'CUSTOMER';

    useDialogFocus(dialogRef, onClose, saving, true);

    const [operationId] = useState<string>(() => generateUuid());
    const batchPlant = batch.plant || 'KIIC';
    const [workingDate, setWorkingDate] = useState(batch.working_date);
    const [workingAreaId, setWorkingAreaId] = useState(String(batch.working_area_id));
    const [shiftId, setShiftId] = useState(String(batch.shift_id));
    const [qgateId, setQgateId] = useState(batch.qgate_id ? String(batch.qgate_id) : '');
    const [inspectionTypeId, setInspectionTypeId] = useState(
        batch.inspection_type_id ? String(batch.inspection_type_id) : ''
    );
    const [notes, setNotes] = useState(batch.notes || '');
    const [reason, setReason] = useState('');
    const [keptPhotoIdsByLine, setKeptPhotoIdsByLine] = useState<Record<string, InspectionLinePhotoDetail[]>>(() => {
        const init: Record<string, InspectionLinePhotoDetail[]> = {};
        for (const l of batch.lines) {
            init[String(l.id)] = l.photos || [];
        }
        return init;
    });
    const [keptPhotosByDefect, setKeptPhotosByDefect] = useState<Record<string, InspectionLinePhotoDetail[]>>(() => {
        const init: Record<string, InspectionLinePhotoDetail[]> = {};
        for (const l of batch.lines) {
            for (const d of l.defects) {
                init[String(d.id)] = d.photos || [];
            }
        }
        return init;
    });
    const [lines, setLines] = useState<(FormLineDraft & { origLineId?: string })[]>(() =>
        batch.lines.map((l) => {
            const subpartsMap = new Map<number, { id: number; code: string; name: string }>();
            if (l.subpart_id) {
                subpartsMap.set(l.subpart_id, {
                    id: l.subpart_id,
                    code: '',
                    name: l.subpart_name || `#${l.subpart_id}`,
                });
            }
            for (const d of l.defects) {
                if (d.subpart_id) {
                    subpartsMap.set(d.subpart_id, {
                        id: d.subpart_id,
                        code: '',
                        name: d.subpart_name || `#${d.subpart_id}`,
                    });
                }
            }
            return {
                localKey: generateUuid(),
                origLineId: String(l.id),
                method_id: l.method_id ? String(l.method_id) : '',
                part_variant_id: l.part_variant_id ?? null,
                part_snapshot: l.part_variant_id
                    ? {
                          id: l.part_variant_id,
                          part_number: l.part_number,
                          check_area_code: '',
                          material_description: l.part_name,
                          model: l.model,
                          product_type: l.product_type,
                          manufactured_by: l.manufactured_by,
                          customer: l.customer,
                          unique_code: '',
                          subparts: Array.from(subpartsMap.values()),
                      }
                    : null,
                subpart_id: l.subpart_id ? String(l.subpart_id) : '',
                total_ok: String(l.total_ok),
                total_ng: String(l.total_ng),
                total_instant_repair: String(l.total_instant_repair),
                replacement: l.replacement,
                remarks: l.remarks || '',
                defects: l.defects.map(
                    (d): FormDefectDraft & { origDefectId?: string } => ({
                        localKey: generateUuid(),
                        origDefectId: String(d.id),
                        ng_type_id: d.ng_type_id ? String(d.ng_type_id) : '',
                        subpart_id: d.subpart_id ? String(d.subpart_id) : '',
                        ng_qty: String(d.ng_qty),
                        repair_ok_qty: String(d.repair_ok_qty),
                        specified_ng_part: d.specified_ng_part || '',
                        photos: [],
                    })
                ),
                photos: [],
            };
        })
    );
    const [fieldErrors, setFieldErrors] = useState<FieldErrorEntry[]>([]);
    const [errorBanner, setErrorBanner] = useState<string | null>(null);

    // Hydrate full Spesifik Part NG list for parts already present in this batch
    useEffect(() => {
        let cancelled = false;
        const catalogPlant = batchPlant === 'KIIC' || batchPlant === 'GIIC' ? batchPlant : undefined;
        const hydrate = async () => {
            const uniquePartNums = Array.from(
                new Set(batch.lines.map((l) => l.part_number).filter(Boolean))
            );
            for (const pn of uniquePartNums) {
                try {
                    const params = new URLSearchParams({ q: pn, limit: '5' });
                    if (catalogPlant) params.set('plant', catalogPlant);
                    const res = await apiRequest<{ items: PartSearchItem[] }>(
                        `/irq/parts/search?${params.toString()}`
                    );
                    if (cancelled) return;
                    const found = (res.items || []).find(
                        (item) => item.part_number.toLowerCase() === pn.toLowerCase()
                    );
                    if (found?.subparts?.length) {
                        setLines((prev) =>
                            prev.map((ln) =>
                                ln.part_snapshot && ln.part_snapshot.part_number === pn
                                    ? {
                                          ...ln,
                                          part_snapshot: {
                                              ...ln.part_snapshot,
                                              subparts: found.subparts,
                                          },
                                      }
                                    : ln
                            )
                        );
                    }
                } catch {
                    // non-fatal
                }
            }
        };
        void hydrate();
        return () => {
            cancelled = true;
        };
    }, [batch.lines, batchPlant]);

    const plantQgates = useMemo(
        () => (options.qgates || []).filter((qg) => batchPlant === 'CUSTOMER' || qg.plant === batchPlant),
        [options.qgates, batchPlant]
    );

    const getLineError = (lineIndex: number, field?: string, defectIndex?: number) =>
        fieldErrors.find(
            (e) =>
                e.lineIndex === lineIndex &&
                (!field || e.field === field) &&
                (defectIndex === undefined ? e.defectIndex === undefined : e.defectIndex === defectIndex)
        )?.message;

    const getHeaderError = (field: string) =>
        fieldErrors.find((e) => e.lineIndex === undefined && e.field === field)?.message;

    const updateLine = (
        index: number,
        updater: (prev: FormLineDraft & { origLineId?: string }) => FormLineDraft & { origLineId?: string }
    ) => {
        setLines((prev) => prev.map((line, i) => (i === index ? updater(line) : line)));
    };

    const handleEditLinePhotos = async (lineIndex: number, fileList: FileList | null) => {
        if (!fileList?.length) return;
        setErrorBanner(null);
        const line = lines[lineIndex];
        const keptCount = line.origLineId ? (keptPhotoIdsByLine[line.origLineId] || []).length : 0;
        const remaining = MAX_INSPECTION_PHOTOS_PER_LINE - (keptCount + line.photos.length);
        if (remaining <= 0) {
            setErrorBanner(`Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto per baris part.`);
            return;
        }
        const added: LinePhotoDraft[] = [];
        for (const f of Array.from(fileList).slice(0, remaining)) {
            try {
                const compressed = await prepareInspectionPhoto(f);
                added.push({
                    localKey: generateUuid(),
                    file: compressed,
                    previewUrl: URL.createObjectURL(compressed),
                    sizeBytes: compressed.size,
                });
            } catch (err) {
                setErrorBanner(toFriendlyErrorMessage(err, 'Gagal memproses foto pemeriksaan.'));
            }
        }
        if (added.length) {
            updateLine(lineIndex, (prev) => ({
                ...prev,
                photos: [...prev.photos, ...added],
            }));
        }
    };

    const handleEditDefectPhotos = async (
        lineIndex: number,
        defectIndex: number,
        fileList: FileList | null
    ) => {
        if (!fileList?.length) return;
        setErrorBanner(null);
        const line = lines[lineIndex];
        const defect = line.defects[defectIndex] as (FormDefectDraft & { origDefectId?: string }) | undefined;
        if (!defect) return;
        const keptCount = defect.origDefectId ? (keptPhotosByDefect[defect.origDefectId] || []).length : 0;
        const remaining = MAX_INSPECTION_PHOTOS_PER_LINE - (keptCount + defect.photos.length);
        if (remaining <= 0) {
            setErrorBanner(`Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto untuk setiap rincian NG.`);
            return;
        }
        const added: LinePhotoDraft[] = [];
        for (const f of Array.from(fileList).slice(0, remaining)) {
            try {
                const compressed = await prepareInspectionPhoto(f);
                added.push({
                    localKey: generateUuid(),
                    file: compressed,
                    previewUrl: URL.createObjectURL(compressed),
                    sizeBytes: compressed.size,
                });
            } catch (err) {
                setErrorBanner(toFriendlyErrorMessage(err, 'Gagal memproses foto NG.'));
            }
        }
        if (added.length) {
            updateLine(lineIndex, (prev) => ({
                ...prev,
                defects: prev.defects.map((item, j) =>
                    j === defectIndex ? { ...item, photos: [...item.photos, ...added] } : item
                ),
            }));
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (saving) return;
        setFieldErrors([]);
        setErrorBanner(null);

        if (mode === 'request_edit' && reason.trim().length < 5) {
            setFieldErrors([
                {
                    field: 'reason',
                    message: 'Alasan pengajuan edit wajib diisi minimal 5 karakter.',
                },
            ]);
            setErrorBanner('Alasan pengajuan edit wajib diisi minimal 5 karakter.');
            formRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
            return;
        }

        if (plantQgates.length > 0 && !qgateId) {
            setFieldErrors([{ field: 'qgate_id', message: 'Location wajib dipilih terlebih dahulu.' }]);
            setErrorBanner('Location wajib dipilih terlebih dahulu.');
            formRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
            return;
        }

        const methodMap = new Map(options.methods.map((m) => [String(m.id), m]));
        const payloadBody = {
            plant: batchPlant,
            working_date: workingDate,
            working_area_id: Number(workingAreaId),
            shift_id: Number(shiftId),
            qgate_id: qgateId ? Number(qgateId) : null,
            inspection_type_id: inspectionTypeId ? Number(inspectionTypeId) : null,
            notes: notes.trim(),
            lines: lines.map((line) => {
                const isSme = isSmeMethodOption(methodMap.get(line.method_id));
                const keepIds = line.origLineId
                    ? (keptPhotoIdsByLine[line.origLineId] || []).map((p) => p.id)
                    : [];
                return {
                    method_id: Number(line.method_id),
                    part_variant_id: line.part_variant_id,
                    subpart_id: line.subpart_id ? Number(line.subpart_id) : null,
                    keep_photo_ids: keepIds,
                    total_ok: isSme ? 0 : /^\d+$/.test(line.total_ok.trim()) ? Number(line.total_ok) : -1,
                    total_ng: isSme ? 0 : /^\d+$/.test(line.total_ng.trim()) ? Number(line.total_ng) : -1,
                    total_instant_repair: isSme
                        ? 0
                        : line.total_instant_repair.trim() === ''
                          ? 0
                          : /^\d+$/.test(line.total_instant_repair.trim())
                            ? Number(line.total_instant_repair)
                            : -1,
                    replacement:
                        canEditReplacement && !isSme && toIntOrZero(line.total_ng) > 0
                            ? line.replacement
                            : undefined,
                    remarks: line.remarks.trim(),
                    defects:
                        !isSme && toIntOrZero(line.total_ng) > 0
                            ? line.defects.map((d) => {
                                  const ext = d as FormDefectDraft & { origDefectId?: string };
                                  const keepDefectIds = ext.origDefectId
                                      ? (keptPhotosByDefect[ext.origDefectId] || []).map((p) => p.id)
                                      : [];
                                  return {
                                      ng_type_id: d.ng_type_id ? Number(d.ng_type_id) : 0,
                                      subpart_id: d.subpart_id ? Number(d.subpart_id) : null,
                                      ng_qty: /^\d+$/.test(d.ng_qty.trim()) ? Number(d.ng_qty) : -1,
                                      repair_ok_qty:
                                          d.repair_ok_qty.trim() === ''
                                              ? 0
                                              : /^\d+$/.test(d.repair_ok_qty.trim())
                                                ? Number(d.repair_ok_qty)
                                                : -1,
                                      specified_ng_part: d.specified_ng_part.trim(),
                                      keep_photo_ids: keepDefectIds,
                                  };
                              })
                            : [],
                };
            }),
        };

        const hasNewPhotos = lines.some(
            (l) => l.photos.length > 0 || l.defects.some((d) => d.photos.length > 0)
        );
        const buildMultipart = (jsonObj: Record<string, unknown>): FormData => {
            const fd = new FormData();
            fd.append('payload', JSON.stringify(jsonObj));
            lines.forEach((line, idx) => {
                for (const photo of line.photos) {
                    fd.append(`line_photos_${idx}`, photo.file, photo.file.name);
                }
                line.defects.forEach((def, dIdx) => {
                    for (const photo of def.photos) {
                        fd.append(`defect_photos_${idx}_${dIdx}`, photo.file, photo.file.name);
                    }
                });
            });
            return fd;
        };

        setSaving(true);
        try {
            if (mode === 'request_edit') {
                const reqPayload = {
                    operation_id: operationId,
                    reason: reason.trim(),
                    proposed_payload: payloadBody,
                };
                await apiRequest(`/inspections/${batch.id}/edit-requests`, {
                    method: 'POST',
                    body: hasNewPhotos ? buildMultipart(reqPayload) : JSON.stringify(reqPayload),
                });
                triggerNotificationsRefresh();
                onSaved(
                    `Pengajuan perubahan untuk ${batch.receipt_code} dikirim ke antrean approval Supervisor. Data aktif tetap utuh hingga disetujui.`
                );
            } else {
                const directPayload = {
                    ...payloadBody,
                    reason: reason.trim() || undefined,
                };
                await apiRequest(`/inspections/${batch.id}`, {
                    method: 'PUT',
                    body: hasNewPhotos ? buildMultipart(directPayload) : JSON.stringify(directPayload),
                });
                triggerNotificationsRefresh();
                onSaved(`Data inspeksi ${batch.receipt_code} berhasil diperbarui langsung.`);
            }
        } catch (err) {
            if (err instanceof ApiError && err.fieldErrors.length > 0) {
                setFieldErrors(err.fieldErrors);
            }
            setErrorBanner(toFriendlyErrorMessage(err, 'Gagal memproses perubahan data inspeksi.'));
            formRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-5">
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="edit-inspection-modal-title"
                tabIndex={-1}
                className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11192c] shadow-2xl focus:outline-none"
            >
                <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
                    <div>
                        <h2
                            id="edit-inspection-modal-title"
                            className="text-lg font-bold text-slate-900 dark:text-white"
                        >
                            {mode === 'request_edit'
                                ? `Ajukan Perubahan · ${batch.receipt_code}`
                                : `Edit Langsung · ${batch.receipt_code}`}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {mode === 'request_edit'
                                ? 'Data aktif & angka dashboard tidak akan berubah sebelum disetujui Supervisor.'
                                : 'Koreksi langsung oleh Supervisor / Super Admin dan tercatat pada audit log.'}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <form
                    ref={formRef}
                    onSubmit={(e) => void handleSubmit(e)}
                    className="flex-1 overflow-y-auto p-5 space-y-5"
                >
                    {errorBanner && (
                        <div className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span>{errorBanner}</span>
                        </div>
                    )}

                    {/* Reason */}
                    <div className="rounded-xl border border-amber-500/30 bg-amber-50/60 dark:bg-amber-950/20 p-4 space-y-1.5">
                        <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {mode === 'request_edit' ? (
                                <>
                                    Alasan Pengajuan Perubahan <span className="text-rose-500">*</span>
                                </>
                            ) : (
                                'Catatan Koreksi Audit (Opsional)'
                            )}
                        </label>
                        <input
                            type="text"
                            maxLength={500}
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder={
                                mode === 'request_edit'
                                    ? 'Contoh: Salah ketik jumlah Scratch dari 2 menjadi 3 pcs'
                                    : 'Catatan alasan perubahan langsung...'
                            }
                            className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                                getHeaderError('reason')
                                    ? 'border-rose-500'
                                    : 'border-slate-300 dark:border-slate-700'
                            }`}
                        />
                        {getHeaderError('reason') && (
                            <p className="text-xs text-rose-500">{getHeaderError('reason')}</p>
                        )}
                    </div>

                    {/* Header fields */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Tanggal Kerja
                            </label>
                            <input
                                type="date"
                                value={workingDate}
                                onChange={(e) => setWorkingDate(e.target.value)}
                                className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 ${
                                    getHeaderError('working_date')
                                        ? 'border-rose-500'
                                        : 'border-slate-300 dark:border-slate-700'
                                }`}
                            />
                            {getHeaderError('working_date') && (
                                <p className="text-[11px] text-rose-500">
                                    {getHeaderError('working_date')}
                                </p>
                            )}
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Location <span className="text-rose-500">*</span>
                            </label>
                            <select
                                required={plantQgates.length > 0}
                                value={qgateId}
                                onChange={(e) => {
                                    const nextId = e.target.value;
                                    setQgateId(nextId);
                                    const chosen = plantQgates.find((q) => String(q.id) === nextId);
                                    if (chosen?.working_area_id) {
                                        setWorkingAreaId(String(chosen.working_area_id));
                                    }
                                }}
                                className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 ${
                                    getHeaderError('qgate_id')
                                        ? 'border-rose-500'
                                        : 'border-slate-300 dark:border-slate-700'
                                }`}
                            >
                                <option value="">-- Pilih Location (Wajib) --</option>
                                {plantQgates.map((qg) => (
                                    <option key={qg.id} value={qg.id}>
                                        {qg.name}
                                    </option>
                                ))}
                            </select>
                            {getHeaderError('qgate_id') && (
                                <p className="text-[11px] text-rose-500">{getHeaderError('qgate_id')}</p>
                            )}
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Area Kerja
                            </label>
                            <select
                                value={workingAreaId}
                                onChange={(e) => {
                                    setWorkingAreaId(e.target.value);
                                    setLines((prev) =>
                                        prev.map((l) => ({
                                            ...l,
                                            part_variant_id: null,
                                            replacement: undefined,
                                            part_snapshot: null,
                                        }))
                                    );
                                }}
                                className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 ${
                                    getHeaderError('working_area_id')
                                        ? 'border-rose-500'
                                        : 'border-slate-300 dark:border-slate-700'
                                }`}
                            >
                                <option value="">-- Pilih Area --</option>
                                {options.working_areas.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.name}
                                    </option>
                                ))}
                            </select>
                            {getHeaderError('working_area_id') && (
                                <p className="text-[11px] text-rose-500">
                                    {getHeaderError('working_area_id')}
                                </p>
                            )}
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Shift Kerja
                            </label>
                            <select
                                value={shiftId}
                                onChange={(e) => setShiftId(e.target.value)}
                                className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 ${
                                    getHeaderError('shift_id')
                                        ? 'border-rose-500'
                                        : 'border-slate-300 dark:border-slate-700'
                                }`}
                            >
                                <option value="">-- Pilih Shift --</option>
                                {options.shifts.map((s) => (
                                    <option key={s.id} value={s.id}>
                                        {s.name}
                                    </option>
                                ))}
                            </select>
                            {getHeaderError('shift_id') && (
                                <p className="text-[11px] text-rose-500">
                                    {getHeaderError('shift_id')}
                                </p>
                            )}
                        </div>
                        <input type="hidden" value={inspectionTypeId} onChange={(e) => setInspectionTypeId(e.target.value)} />
                        <input type="hidden" value={notes} onChange={(e) => setNotes(e.target.value)} />
                    </div>

                    {/* Lines */}
                    <div className="space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                Daftar Part ({lines.length})
                            </h3>
                            <button
                                type="button"
                                onClick={() =>
                                    setLines((prev) => [
                                        ...prev,
                                        createBlankLine(
                                            options.methods[0]?.id ? String(options.methods[0].id) : ''
                                        ),
                                    ])
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 px-3 py-1.5 text-xs font-semibold text-white"
                            >
                                <Plus className="w-3.5 h-3.5" /> Tambah Part
                            </button>
                        </div>

                        {lines.map((line, lineIndex) => {
                            const selectedMethod = options.methods.find((m) => String(m.id) === line.method_id);
                            const isSme = isSmeMethodOption(selectedMethod);
                            const keptPhotos = line.origLineId ? keptPhotoIdsByLine[line.origLineId] || [] : [];
                            const ngNum = isSme ? 0 : toIntOrZero(line.total_ng);
                            const repairNum = isSme ? 0 : toIntOrZero(line.total_instant_repair);
                            const sumNg = line.defects.reduce((s, d) => s + toIntOrZero(d.ng_qty), 0);
                            const sumRep = line.defects.reduce(
                                (s, d) => s + toIntOrZero(d.repair_ok_qty),
                                0
                            );
                            const balanced = ngNum === 0 ? line.defects.length === 0 : sumNg === ngNum && sumRep === repairNum;
                            const usedNgPairs = new Set(
                                line.defects
                                    .filter((d) => d.ng_type_id)
                                    .map((d) => `${d.ng_type_id}:${d.subpart_id || '0'}`)
                            );
                            const lineDefectsError = getLineError(lineIndex, 'defects');
                            const photoErr = getLineError(lineIndex, 'photos');
                            const showDefects =
                                !isSme && (ngNum > 0 || (line.total_ng.trim() === '' && line.defects.length > 0));
                            const lineSubparts = line.part_snapshot?.subparts || [];
                            const catalogPlant =
                                batchPlant === 'KIIC' || batchPlant === 'GIIC' ? batchPlant : undefined;
                            const groupedNgForPart = buildGroupedNgTypesForPart(
                                options.ng_types,
                                line.part_variant_id,
                                catalogPlant
                            );

                            return (
                                <div
                                    key={line.localKey}
                                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-teal-600 dark:text-teal-300">
                                            Baris #{lineIndex + 1}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={lines.length <= 1}
                                            onClick={() =>
                                                setLines((prev) => prev.filter((_, idx) => idx !== lineIndex))
                                            }
                                            className="inline-flex items-center gap-1 text-xs text-rose-500 disabled:opacity-40"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" /> Hapus
                                        </button>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                        <div className="md:col-span-2">
                                            <PartSelectorField
                                                areaId={workingAreaId}
                                                plant={catalogPlant}
                                                selectedPart={line.part_snapshot}
                                                errorMessage={getLineError(lineIndex, 'part_variant_id')}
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
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        part_variant_id: null,
                                                        replacement: undefined,
                                                        part_snapshot: null,
                                                        subpart_id: '',
                                                    }))
                                                }
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                                Cara Pemeriksaan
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
                                                            ? { total_ok: '0', total_ng: '0', total_instant_repair: '0', defects: [] }
                                                            : {}),
                                                    }));
                                                }}
                                                className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 ${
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
                                                <p className="text-[11px] text-rose-500">
                                                    {getLineError(lineIndex, 'method_id')}
                                                </p>
                                            )}
                                        </div>
                                    </div>

                                    {isSme ? (
                                        <div className="rounded-xl border border-amber-500/30 bg-amber-50/70 dark:bg-amber-950/20 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-2">
                                            <Camera className="w-3.5 h-3.5 shrink-0" />
                                            <span>Mode SME Check: cukup unggah 1–3 foto (maks. 1 MB/foto), Qty OK/NG bernilai 0.</span>
                                        </div>
                                    ) : (
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        <div className="space-y-1">
                                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                                Total OK
                                            </label>
                                            <input
                                                type="number"
                                                min={0}
                                                value={line.total_ok}
                                                onChange={(e) =>
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        total_ok: e.target.value,
                                                    }))
                                                }
                                                className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 ${
                                                    getLineError(lineIndex, 'total_ok')
                                                        ? 'border-rose-500'
                                                        : 'border-slate-300 dark:border-slate-700'
                                                }`}
                                            />
                                            {getLineError(lineIndex, 'total_ok') && (
                                                <p className="text-[11px] text-rose-500">
                                                    {getLineError(lineIndex, 'total_ok')}
                                                </p>
                                            )}
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                                Total NG
                                            </label>
                                            <input
                                                type="number"
                                                min={0}
                                                value={line.total_ng}
                                                onChange={(e) => {
                                                    const nextVal = e.target.value;
                                                    updateLine(lineIndex, (prev) =>
                                                        applyLineNgChange(prev, nextVal)
                                                    );
                                                }}
                                                className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 ${
                                                    getLineError(lineIndex, 'total_ng')
                                                        ? 'border-rose-500'
                                                        : 'border-slate-300 dark:border-slate-700'
                                                }`}
                                            />
                                            {getLineError(lineIndex, 'total_ng') && (
                                                <p className="text-[11px] text-rose-500">
                                                    {getLineError(lineIndex, 'total_ng')}
                                                </p>
                                            )}
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                                Repair OK
                                            </label>
                                            <input
                                                type="number"
                                                min={0}
                                                value={line.total_instant_repair}
                                                onChange={(e) =>
                                                    updateLine(lineIndex, (prev) =>
                                                        applyLineRepairChange(prev, e.target.value)
                                                    )
                                                }
                                                className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 ${
                                                    getLineError(lineIndex, 'total_instant_repair')
                                                        ? 'border-rose-500'
                                                        : 'border-slate-300 dark:border-slate-700'
                                                }`}
                                            />
                                            {getLineError(lineIndex, 'total_instant_repair') && (
                                                <p className="text-[11px] text-rose-500">
                                                    {getLineError(lineIndex, 'total_instant_repair')}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    )}

                                    {/* Foto SME Check (level part) — untuk non-SME foto berada di tiap Detail NG */}
                                    {(isSme || keptPhotos.length > 0 || line.photos.length > 0) && (
                                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-950/40 p-3 space-y-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                                {isSme
                                                    ? `Foto SME Check (${keptPhotos.length + line.photos.length}/${MAX_INSPECTION_PHOTOS_PER_LINE})`
                                                    : `Foto Tambahan Part (${keptPhotos.length + line.photos.length}/${MAX_INSPECTION_PHOTOS_PER_LINE})`}
                                            </span>
                                            {isSme && keptPhotos.length + line.photos.length < MAX_INSPECTION_PHOTOS_PER_LINE && (
                                                <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 px-2.5 py-1 text-[11px] font-semibold text-white">
                                                    <ImagePlus className="w-3 h-3" />
                                                    Tambah Foto
                                                    <input
                                                        type="file"
                                                        accept="image/*"
                                                        multiple
                                                        className="sr-only"
                                                        onChange={(e) => {
                                                            void handleEditLinePhotos(lineIndex, e.target.files);
                                                            e.target.value = '';
                                                        }}
                                                    />
                                                </label>
                                            )}
                                        </div>
                                        {photoErr && <p className="text-[11px] text-rose-500">{photoErr}</p>}
                                        {(keptPhotos.length > 0 || line.photos.length > 0) && (
                                            <div className="flex flex-wrap gap-2">
                                                {keptPhotos.map((kp) => (
                                                    <div key={kp.id} className="w-24 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900">
                                                        <img src={kp.view_url} alt={kp.original_name} className="w-full h-14 object-cover" />
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setKeptPhotoIdsByLine((prev) => ({
                                                                    ...prev,
                                                                    [line.origLineId!]: (prev[line.origLineId!] || []).filter((x) => x.id !== kp.id),
                                                                }))
                                                            }
                                                            className="w-full text-[10px] py-0.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                                        >
                                                            Hapus
                                                        </button>
                                                    </div>
                                                ))}
                                                {line.photos.map((np) => (
                                                    <div key={np.localKey} className="w-24 rounded-lg border border-teal-500/40 overflow-hidden bg-white dark:bg-slate-900">
                                                        <img src={np.previewUrl} alt={np.file.name} className="w-full h-14 object-cover" />
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                URL.revokeObjectURL(np.previewUrl);
                                                                updateLine(lineIndex, (prev) => ({
                                                                    ...prev,
                                                                    photos: prev.photos.filter((x) => x.localKey !== np.localKey),
                                                                }));
                                                            }}
                                                            className="w-full text-[10px] py-0.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                                        >
                                                            {formatPhotoSizeKb(np.sizeBytes)} · Hapus
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    )}

                                    {showDefects && (
                                        <div className="space-y-2.5 border-t border-slate-200 dark:border-slate-800 pt-3">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span
                                                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                                        balanced
                                                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                                    }`}
                                                >
                                                    {balanced
                                                        ? `✓ Rincian NG cocok (${sumNg}/${ngNum})`
                                                        : `Rincian NG ${sumNg}/${ngNum} · Repair ${sumRep}/${repairNum}`}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateLine(lineIndex, (prev) => ({
                                                            ...prev,
                                                            defects: [
                                                                ...prev.defects,
                                                                createBlankDefect(
                                                                    String(Math.max(1, ngNum - sumNg))
                                                                ),
                                                            ],
                                                        }))
                                                    }
                                                    className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 px-2 py-1 text-[11px] font-medium text-teal-600 dark:text-teal-300"
                                                >
                                                    <Plus className="w-3 h-3" /> Tambah Jenis NG
                                                </button>
                                            </div>
                                            {lineDefectsError && (
                                                <p className="text-[11px] text-rose-500">
                                                    {lineDefectsError}
                                                </p>
                                            )}
                                            {line.defects.map((def, dIdx) => {
                                                const extDef = def as FormDefectDraft & { origDefectId?: string };
                                                const keptDefPhotos = extDef.origDefectId
                                                    ? keptPhotosByDefect[extDef.origDefectId] || []
                                                    : [];
                                                const totalDefPhotos = keptDefPhotos.length + def.photos.length;
                                                return (
                                                <div
                                                    key={def.localKey}
                                                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 p-3 space-y-2.5"
                                                >
                                                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
                                                        <div className="sm:col-span-4 space-y-1">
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
                                                                className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 ${
                                                                    getLineError(lineIndex, 'ng_type_id', dIdx)
                                                                        ? 'border-rose-500'
                                                                        : 'border-slate-300 dark:border-slate-700'
                                                                }`}
                                                            >
                                                                <option value="">-- Pilih Jenis NG --</option>
                                                                {groupedNgForPart.map(([g, list]) => (
                                                                    <optgroup key={g} label={g}>
                                                                        {list.map((ng) => {
                                                                            const pairKey = `${ng.id}:${def.subpart_id || '0'}`;
                                                                            const isDup =
                                                                                usedNgPairs.has(pairKey) &&
                                                                                def.ng_type_id !== String(ng.id);
                                                                            return (
                                                                                <option
                                                                                    key={ng.id}
                                                                                    value={ng.id}
                                                                                    disabled={isDup}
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
                                                        <div className="sm:col-span-3 space-y-1">
                                                            <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                                Spesifik Part NG
                                                            </label>
                                                            <select
                                                                value={def.subpart_id}
                                                                disabled={!line.part_variant_id || lineSubparts.length === 0}
                                                                onChange={(e) =>
                                                                    updateLine(lineIndex, (prev) => ({
                                                                        ...prev,
                                                                        defects: prev.defects.map((item, j) =>
                                                                            j === dIdx
                                                                                ? { ...item, subpart_id: e.target.value }
                                                                                : item
                                                                        ),
                                                                    }))
                                                                }
                                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60"
                                                            >
                                                                <option value="">
                                                                    {lineSubparts.length ? '-- Pilih Spesifik Part NG --' : 'Tidak ada master spesifik'}
                                                                </option>
                                                                {lineSubparts.map((sp) => (
                                                                    <option key={sp.id} value={sp.id}>
                                                                        {sp.name}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                        <div className="sm:col-span-2 space-y-1">
                                                            <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                                Qty NG <span className="text-rose-500">*</span>
                                                            </label>
                                                            <input
                                                                type="number"
                                                                min={1}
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
                                                                placeholder="Qty NG"
                                                                className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 ${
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
                                                        <div className="sm:col-span-2 space-y-1">
                                                            <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                                Repair OK
                                                            </label>
                                                            <input
                                                                type="number"
                                                                min={0}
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
                                                                placeholder="Repair OK"
                                                                className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 ${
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
                                                        <div className="sm:col-span-1 flex sm:justify-end sm:pt-5">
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
                                                                className="p-1 text-slate-400 hover:text-rose-500 disabled:opacity-30"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                        </div>
                                                    </div>

                                                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                                        <div className="sm:col-span-5">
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
                                                                placeholder="Remark (opsional)..."
                                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                                                            />
                                                        </div>
                                                        <div className="sm:col-span-7 flex flex-wrap items-center justify-between gap-2">
                                                            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                                Foto NG #{dIdx + 1} ({totalDefPhotos}/{MAX_INSPECTION_PHOTOS_PER_LINE})
                                                            </span>
                                                            {totalDefPhotos < MAX_INSPECTION_PHOTOS_PER_LINE && (
                                                                <div className="flex items-center gap-1.5">
                                                                    <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 px-2.5 py-1 text-[11px] font-semibold text-white">
                                                                        <Camera className="w-3 h-3" />
                                                                        Kamera
                                                                        <input
                                                                            type="file"
                                                                            accept="image/*"
                                                                            capture="environment"
                                                                            className="sr-only"
                                                                            onChange={(e) => {
                                                                                void handleEditDefectPhotos(lineIndex, dIdx, e.target.files);
                                                                                e.target.value = '';
                                                                            }}
                                                                        />
                                                                    </label>
                                                                    <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                                                        <ImagePlus className="w-3 h-3" />
                                                                        Galeri
                                                                        <input
                                                                            type="file"
                                                                            accept="image/*"
                                                                            multiple
                                                                            className="sr-only"
                                                                            onChange={(e) => {
                                                                                void handleEditDefectPhotos(lineIndex, dIdx, e.target.files);
                                                                                e.target.value = '';
                                                                            }}
                                                                        />
                                                                    </label>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {totalDefPhotos > 0 && (
                                                        <div className="flex flex-wrap gap-2 pt-1">
                                                            {keptDefPhotos.map((kp) => (
                                                                <div key={kp.id} className="w-24 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900">
                                                                    <img src={kp.view_url} alt={kp.original_name} className="w-full h-14 object-cover" />
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setKeptPhotosByDefect((prev) => ({
                                                                                ...prev,
                                                                                [extDef.origDefectId!]: (prev[extDef.origDefectId!] || []).filter((x) => x.id !== kp.id),
                                                                            }))
                                                                        }
                                                                        className="w-full text-[10px] py-0.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                                                    >
                                                                        Hapus
                                                                    </button>
                                                                </div>
                                                            ))}
                                                            {def.photos.map((np) => (
                                                                <div key={np.localKey} className="w-24 rounded-lg border border-teal-500/40 overflow-hidden bg-white dark:bg-slate-900">
                                                                    <img src={np.previewUrl} alt={np.file.name} className="w-full h-14 object-cover" />
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            URL.revokeObjectURL(np.previewUrl);
                                                                            updateLine(lineIndex, (prev) => ({
                                                                                ...prev,
                                                                                defects: prev.defects.map((item, j) =>
                                                                                    j === dIdx
                                                                                        ? {
                                                                                              ...item,
                                                                                              photos: item.photos.filter((x) => x.localKey !== np.localKey),
                                                                                          }
                                                                                        : item
                                                                                ),
                                                                            }));
                                                                        }}
                                                                        className="w-full text-[10px] py-0.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                                                    >
                                                                        {formatPhotoSizeKb(np.sizeBytes)} · Hapus
                                                                    </button>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {/* Form C: Permintaan Part Pengganti (bisa diedit dari Riwayat Input, termasuk Qty > Total NG dan saat Repair OK == Total NG) */}
                                    {canEditReplacement && !isSme && ngNum > 0 && (
                                        <div className="rounded-xl border border-amber-300/70 dark:border-amber-500/35 bg-amber-50/40 dark:bg-amber-950/15 p-3.5 space-y-2.5">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="text-xs font-bold text-slate-900 dark:text-white">
                                                    Form C · Permintaan Part Pengganti
                                                </span>
                                                {line.replacement?.approval_status && line.replacement.requested && (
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
                                                            ? `Disetujui: ${line.replacement.approved_by_name || '-'}`
                                                            : line.replacement.approval_status === 'rejected'
                                                              ? `Ditolak: ${line.replacement.approved_by_name || '-'}`
                                                              : 'Menunggu Approval'}
                                                    </span>
                                                )}
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                                                <div className="sm:col-span-7 space-y-1">
                                                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                        Status Pengganti
                                                    </label>
                                                    <select
                                                        value={line.replacement?.decision ?? ''}
                                                        onChange={(e) => {
                                                            const decision = e.target.value as
                                                                | LineReplacementDraft['decision']
                                                                | '';
                                                            updateLine(lineIndex, (prev) => ({
                                                                ...prev,
                                                                replacement: decision
                                                                    ? {
                                                                          ...(prev.replacement || {}),
                                                                          decision,
                                                                          requested: decision !== 'no',
                                                                          qty:
                                                                              decision === 'no'
                                                                                  ? 0
                                                                                  : prev.replacement?.qty &&
                                                                                      prev.replacement.qty > 0
                                                                                    ? prev.replacement.qty
                                                                                    : ngNum,
                                                                          types: prev.replacement?.types ?? [],
                                                                      }
                                                                    : undefined,
                                                            }));
                                                        }}
                                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                                                    >
                                                        <option value="">Lewati / Tidak diisi</option>
                                                        <option value="no">Tidak perlu pengganti</option>
                                                        <option value="yes">Ya, perlu part pengganti</option>
                                                        <option value="irreparable">
                                                            Rusak parah, tidak bisa diperbaiki
                                                        </option>
                                                    </select>
                                                </div>

                                                {line.replacement?.requested && (
                                                    <div className="sm:col-span-5 space-y-1">
                                                        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                            Qty Pengganti (pcs) <span className="text-rose-500">*</span>
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min={1}
                                                            step={1}
                                                            value={line.replacement.qty || ''}
                                                            onChange={(e) => {
                                                                const raw = e.target.value;
                                                                const parsed = /^\d+$/.test(raw) ? Number(raw) : 0;
                                                                updateLine(lineIndex, (prev) => ({
                                                                    ...prev,
                                                                    replacement: prev.replacement
                                                                        ? { ...prev.replacement, qty: parsed }
                                                                        : undefined,
                                                                }));
                                                            }}
                                                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 dark:text-slate-100"
                                                        />
                                                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                                            Aman diisi lebih besar dari NG ({ngNum}) jika pengiriman pengganti lebih banyak.
                                                        </p>
                                                    </div>
                                                )}
                                            </div>

                                            {line.replacement && (
                                                <div className="space-y-1.5">
                                                    {line.replacement.types.map((val, tIdx) => (
                                                        <div key={tIdx} className="flex items-center gap-1.5">
                                                            <input
                                                                type="text"
                                                                maxLength={100}
                                                                value={val}
                                                                placeholder="Keterangan jenis NG pengganti..."
                                                                onChange={(e) =>
                                                                    updateLine(lineIndex, (prev) => ({
                                                                        ...prev,
                                                                        replacement: prev.replacement
                                                                            ? {
                                                                                  ...prev.replacement,
                                                                                  types: prev.replacement.types.map(
                                                                                      (it, j) =>
                                                                                          j === tIdx
                                                                                              ? e.target.value
                                                                                              : it
                                                                                  ),
                                                                              }
                                                                            : undefined,
                                                                    }))
                                                                }
                                                                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    updateLine(lineIndex, (prev) => ({
                                                                        ...prev,
                                                                        replacement: prev.replacement
                                                                            ? {
                                                                                  ...prev.replacement,
                                                                                  types: prev.replacement.types.filter(
                                                                                      (_, j) => j !== tIdx
                                                                                  ),
                                                                              }
                                                                            : undefined,
                                                                    }))
                                                                }
                                                                className="rounded-lg border border-rose-500/40 px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                                                            >
                                                                Hapus
                                                            </button>
                                                        </div>
                                                    ))}
                                                    {line.replacement.types.length < 100 && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                updateLine(lineIndex, (prev) => ({
                                                                    ...prev,
                                                                    replacement: prev.replacement
                                                                        ? {
                                                                              ...prev.replacement,
                                                                              types: [...prev.replacement.types, ''],
                                                                          }
                                                                        : undefined,
                                                                }))
                                                            }
                                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                                                        >
                                                            <Plus className="w-3 h-3" /> Tambah keterangan jenis NG
                                                        </button>
                                                    )}
                                                </div>
                                            )}

                                            {getLineError(lineIndex, 'replacement') && (
                                                <p className="text-[11px] font-semibold text-rose-500">
                                                    {getLineError(lineIndex, 'replacement')}
                                                </p>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    <div className="flex items-center justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                            Batal
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="inline-flex items-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-60 px-5 py-2 text-xs font-semibold text-white"
                        >
                            {saving ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : mode === 'request_edit' ? (
                                <Send className="w-4 h-4" />
                            ) : (
                                <Save className="w-4 h-4" />
                            )}
                            {mode === 'request_edit' ? 'Kirim Pengajuan Perubahan' : 'Simpan Perubahan'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
