import React, { useMemo, useRef, useState } from 'react';
import {
    AlertCircle,
    Loader2,
    Plus,
    Save,
    Send,
    Trash2,
    X,
} from 'lucide-react';
import { ApiError, apiRequest } from '../utils/api';
import { useDialogFocus } from '../hooks/useDialogFocus';
import {
    FieldErrorEntry,
    FormDefectDraft,
    FormLineDraft,
    IrqNgTypeOption,
    IrqOptionsPayload,
    PartSelectorField,
    createBlankDefect,
    createBlankLine,
} from '../pages/InspectionForm';

export interface InspectionDefectDetail {
    id: number;
    ng_type_id: number;
    ng_type_name: string;
    ng_qty: number;
    repair_ok_qty: number;
    specified_ng_part: string;
}

export interface InspectionLineDetail {
    id: number;
    line_order: number;
    method_id: number;
    method_name: string;
    part_variant_id: number;
    part_number: string;
    part_name: string;
    model: string;
    product_type: string;
    manufactured_by: string;
    customer: string;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    remarks: string;
    defects: InspectionDefectDetail[];
}

export interface InspectionEditRequestRecord {
    id: number;
    batch_id: number;
    receipt_code?: string;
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
    working_date: string;
    shift_id: number;
    shift_name: string;
    inspector_user_id: number | null;
    inspector_name: string;
    inspector_username: string | null;
    inspection_type_id: number;
    inspection_type_name: string;
    working_area_id: number;
    working_area_name: string;
    source_type: string;
    notes: string;
    status: 'active' | 'deleted';
    delete_reason: string | null;
    deleted_at: string | null;
    deleted_by: number | null;
    deleted_by_name: string | null;
    created_at: string;
    updated_at: string;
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
        can_delete: boolean;
        can_restore: boolean;
        edit_window_expires_at: string;
        edit_block_reason: string | null;
    };
}

function genKey(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `k_${Date.now()}_${Math.random().toString(36).slice(2)}`;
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
    const dialogRef = useRef<HTMLDivElement>(null);
    const [saving, setSaving] = useState(false);

    useDialogFocus(dialogRef, onClose, saving, true);

    const [operationId] = useState<string>(() => genKey());
    const [workingDate, setWorkingDate] = useState(batch.working_date);
    const [workingAreaId, setWorkingAreaId] = useState(String(batch.working_area_id));
    const [shiftId, setShiftId] = useState(String(batch.shift_id));
    const [inspectionTypeId, setInspectionTypeId] = useState(String(batch.inspection_type_id));
    const [notes, setNotes] = useState(batch.notes || '');
    const [reason, setReason] = useState('');
    const [lines, setLines] = useState<FormLineDraft[]>(() =>
        batch.lines.map((l) => ({
            localKey: genKey(),
            method_id: String(l.method_id),
            part_variant_id: l.part_variant_id,
            part_snapshot: {
                id: l.part_variant_id,
                part_number: l.part_number,
                check_area_code: '',
                material_description: l.part_name,
                model: l.model,
                product_type: l.product_type,
                manufactured_by: l.manufactured_by,
                customer: l.customer,
                unique_code: '',
            },
            total_ok: String(l.total_ok),
            total_ng: String(l.total_ng),
            total_instant_repair: String(l.total_instant_repair),
            remarks: l.remarks || '',
            defects: l.defects.map(
                (d): FormDefectDraft => ({
                    localKey: genKey(),
                    ng_type_id: String(d.ng_type_id),
                    ng_qty: String(d.ng_qty),
                    repair_ok_qty: String(d.repair_ok_qty),
                    specified_ng_part: d.specified_ng_part || '',
                })
            ),
        }))
    );
    const [fieldErrors, setFieldErrors] = useState<FieldErrorEntry[]>([]);
    const [errorBanner, setErrorBanner] = useState<string | null>(null);

    const groupedNgTypes = useMemo(() => {
        const groups = new Map<string, IrqNgTypeOption[]>();
        for (const ng of options.ng_types) {
            const g = ng.ng_group || 'Lainnya';
            const list = groups.get(g) || [];
            list.push(ng);
            groups.set(g, list);
        }
        return Array.from(groups.entries());
    }, [options.ng_types]);

    const getLineError = (lineIndex: number, field?: string, defectIndex?: number) =>
        fieldErrors.find(
            (e) =>
                e.lineIndex === lineIndex &&
                (!field || e.field === field) &&
                (defectIndex === undefined ? e.defectIndex === undefined : e.defectIndex === defectIndex)
        )?.message;

    const getHeaderError = (field: string) =>
        fieldErrors.find((e) => e.lineIndex === undefined && e.field === field)?.message;

    const updateLine = (index: number, updater: (prev: FormLineDraft) => FormLineDraft) => {
        setLines((prev) => prev.map((line, i) => (i === index ? updater(line) : line)));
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
            return;
        }

        const payloadBody = {
            working_date: workingDate,
            working_area_id: Number(workingAreaId),
            shift_id: Number(shiftId),
            inspection_type_id: Number(inspectionTypeId),
            notes: notes.trim(),
            lines: lines.map((line) => ({
                method_id: Number(line.method_id),
                part_variant_id: line.part_variant_id,
                total_ok: /^\d+$/.test(line.total_ok.trim()) ? Number(line.total_ok) : -1,
                total_ng: /^\d+$/.test(line.total_ng.trim()) ? Number(line.total_ng) : -1,
                total_instant_repair: /^\d+$/.test(line.total_instant_repair.trim())
                    ? Number(line.total_instant_repair)
                    : -1,
                remarks: line.remarks.trim(),
                defects:
                    Number(line.total_ng) > 0
                        ? line.defects.map((d) => ({
                              ng_type_id: d.ng_type_id ? Number(d.ng_type_id) : 0,
                              ng_qty: /^\d+$/.test(d.ng_qty.trim()) ? Number(d.ng_qty) : -1,
                              repair_ok_qty: /^\d+$/.test(d.repair_ok_qty.trim())
                                  ? Number(d.repair_ok_qty)
                                  : -1,
                              specified_ng_part: d.specified_ng_part.trim(),
                          }))
                        : [],
            })),
        };

        setSaving(true);
        try {
            if (mode === 'request_edit') {
                await apiRequest(`/inspections/${batch.id}/edit-requests`, {
                    method: 'POST',
                    body: JSON.stringify({
                        operation_id: operationId,
                        reason: reason.trim(),
                        proposed_payload: payloadBody,
                    }),
                });
                onSaved(
                    `Pengajuan perubahan untuk ${batch.receipt_code} dikirim ke antrean approval Supervisor. Data aktif tetap utuh hingga disetujui.`
                );
            } else {
                await apiRequest(`/inspections/${batch.id}`, {
                    method: 'PUT',
                    body: JSON.stringify({
                        ...payloadBody,
                        reason: reason.trim() || undefined,
                    }),
                });
                onSaved(`Data inspeksi ${batch.receipt_code} berhasil diperbarui langsung.`);
            }
        } catch (err) {
            if (err instanceof ApiError) {
                if (err.fieldErrors.length > 0) setFieldErrors(err.fieldErrors);
                setErrorBanner(err.message);
            } else {
                setErrorBanner(err instanceof Error ? err.message : 'Gagal memproses perubahan.');
            }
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
                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                            />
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
                                            part_snapshot: null,
                                        }))
                                    );
                                }}
                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                            >
                                {options.working_areas.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Shift Kerja
                            </label>
                            <select
                                value={shiftId}
                                onChange={(e) => setShiftId(e.target.value)}
                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                            >
                                {options.shifts.map((s) => (
                                    <option key={s.id} value={s.id}>
                                        {s.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                Jenis Inspeksi
                            </label>
                            <select
                                value={inspectionTypeId}
                                onChange={(e) => setInspectionTypeId(e.target.value)}
                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                            >
                                {options.inspection_types.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Catatan Batch
                        </label>
                        <input
                            type="text"
                            maxLength={1000}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                        />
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
                            const ngNum = toIntOrZero(line.total_ng);
                            const repairNum = toIntOrZero(line.total_instant_repair);
                            const sumNg = line.defects.reduce((s, d) => s + toIntOrZero(d.ng_qty), 0);
                            const sumRep = line.defects.reduce(
                                (s, d) => s + toIntOrZero(d.repair_ok_qty),
                                0
                            );
                            const balanced = ngNum === 0 ? line.defects.length === 0 : sumNg === ngNum && sumRep === repairNum;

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
                                                selectedPart={line.part_snapshot}
                                                errorMessage={getLineError(lineIndex, 'part_variant_id')}
                                                onSelect={(part) =>
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        part_variant_id: part.id,
                                                        part_snapshot: part,
                                                    }))
                                                }
                                                onClear={() =>
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        part_variant_id: null,
                                                        part_snapshot: null,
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
                                                onChange={(e) =>
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        method_id: e.target.value,
                                                    }))
                                                }
                                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                                            >
                                                {options.methods.map((m) => (
                                                    <option key={m.id} value={m.id}>
                                                        {m.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
                                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                                            />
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
                                                    const n = toIntOrZero(nextVal);
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        total_ng: nextVal,
                                                        defects:
                                                            n > 0 && prev.defects.length === 0
                                                                ? [createBlankDefect()]
                                                                : n === 0
                                                                  ? []
                                                                  : prev.defects,
                                                    }));
                                                }}
                                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                                            />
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
                                                    updateLine(lineIndex, (prev) => ({
                                                        ...prev,
                                                        total_instant_repair: e.target.value,
                                                    }))
                                                }
                                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                                Catatan Part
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
                                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                                            />
                                        </div>
                                    </div>

                                    {ngNum > 0 && (
                                        <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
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
                                                            defects: [...prev.defects, createBlankDefect()],
                                                        }))
                                                    }
                                                    className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 px-2 py-1 text-[11px] font-medium text-teal-600 dark:text-teal-300"
                                                >
                                                    <Plus className="w-3 h-3" /> Tambah Jenis NG
                                                </button>
                                            </div>
                                            {line.defects.map((def, dIdx) => (
                                                <div
                                                    key={def.localKey}
                                                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                                                >
                                                    <div className="sm:col-span-5">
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
                                                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                                                        >
                                                            <option value="">-- Jenis NG --</option>
                                                            {groupedNgTypes.map(([g, list]) => (
                                                                <optgroup key={g} label={g}>
                                                                    {list.map((ng) => (
                                                                        <option key={ng.id} value={ng.id}>
                                                                            {ng.name}
                                                                        </option>
                                                                    ))}
                                                                </optgroup>
                                                            ))}
                                                        </select>
                                                    </div>
                                                    <div className="sm:col-span-2">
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
                                                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div className="sm:col-span-2">
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            value={def.repair_ok_qty}
                                                            onChange={(e) =>
                                                                updateLine(lineIndex, (prev) => ({
                                                                    ...prev,
                                                                    defects: prev.defects.map((item, j) =>
                                                                        j === dIdx
                                                                            ? {
                                                                                  ...item,
                                                                                  repair_ok_qty: e.target.value,
                                                                              }
                                                                            : item
                                                                    ),
                                                                }))
                                                            }
                                                            placeholder="Repair OK"
                                                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div className="sm:col-span-2">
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
                                                            placeholder="Area NG"
                                                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                                                        />
                                                    </div>
                                                    <div className="sm:col-span-1 flex justify-end">
                                                        <button
                                                            type="button"
                                                            disabled={line.defects.length <= 1}
                                                            onClick={() =>
                                                                updateLine(lineIndex, (prev) => ({
                                                                    ...prev,
                                                                    defects: prev.defects.filter((_, j) => j !== dIdx),
                                                                }))
                                                            }
                                                            className="p-1 text-slate-400 hover:text-rose-500 disabled:opacity-30"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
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
