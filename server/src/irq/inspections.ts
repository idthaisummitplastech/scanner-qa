import type { Pool, PoolClient } from 'pg';
import ExcelJS from 'exceljs';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileTypeFromBuffer } from 'file-type';
import { pool as defaultPool, UPLOAD_DIR } from '../db';
import type { AccessUser } from '../access/repository';
import { audit, fail as adminFail } from '../access/administration';
import { generateSignedPhotoUrl, verifyInspectionPhotoToken } from '../utils/signedUrl';
import { hasSimplificationSchema, normalizePlacementPlantFilter, PlacementPlant } from './masters';
import { getReoccurrenceAlerts, invalidateReoccurrenceAlertsCache, isNonOperatorActor } from './reoccurrence';
import { runWithDeadlockRetry } from '../utils/dbResilience';

function fail(status: number, message: string): never {
    adminFail(status, message);
    throw new Error(message);
}
import { hasPermission } from '../access/catalog';
import {
    InspectionFieldError,
    InspectionValidationError,
    LineReplacement,
    LineReplacementDocument,
    MAX_INSPECTION_PHOTOS_PER_DEFECT,
    MAX_INSPECTION_PHOTOS_PER_LINE,
    MAX_INSPECTION_PHOTO_BYTES,
    MAX_REPLACEMENT_DOCUMENTS,
    MAX_REPLACEMENT_DOC_BYTES,
    StagedPhotoMeta,
    ValidatedInspectionPayload,
    actorCanAccessAreaId,
    canonicalInspectionHash,
    cleanText,
    getActorScopeConstraint,
    isSmeCheckMethod,
    isSystemSuperAdmin,
    parseStrictPositiveInt,
    validateAndResolveInspectionPayload,
    validateIsoDateString,
    validateReason,
    validateUuid,
} from './validation';

let cachedReplacementSchema: { value: boolean; expiresAt: number } | null = null;
let cachedDefectPhotoTroubleSchema: { value: boolean; expiresAt: number } | null = null;

async function hasReplacementSchema(db: Pick<PoolClient, 'query'>): Promise<boolean> {
    const canCache = process.env.NODE_ENV !== 'test';
    if (canCache && cachedReplacementSchema) {
        if (cachedReplacementSchema.value || cachedReplacementSchema.expiresAt > Date.now()) {
            return cachedReplacementSchema.value;
        }
    }
    const res = await db.query(
        `SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name = 'inspection_lines'
              AND column_name = 'replacement'
         ) AS ok`
    );
    const ok = Boolean(res.rows[0]?.ok);
    if (canCache) {
        cachedReplacementSchema = { value: ok, expiresAt: Date.now() + 30000 };
    }
    return ok;
}

function normalizeStoredReplacement(
    raw: unknown,
    fallbackNgQty: number
): LineReplacement | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const obj = raw as Record<string, unknown>;
    const decision = obj.decision;
    if (decision !== 'yes' && decision !== 'no' && decision !== 'irreparable') return undefined;
    const requested = Boolean(obj.requested ?? decision !== 'no');
    const rawQty = Number(obj.qty);
    const qty = requested
        ? Number.isSafeInteger(rawQty) && rawQty > 0
            ? rawQty
            : Math.max(1, fallbackNgQty || 1)
        : 0;
    const types = Array.isArray(obj.types)
        ? obj.types.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : [];
    const parsedSubpartId =
        requested && obj.subpart_id !== undefined && obj.subpart_id !== null && obj.subpart_id !== ''
            ? parseStrictPositiveInt(obj.subpart_id)
            : null;
    const specificNgPart =
        requested && typeof obj.specific_ng_part === 'string' && obj.specific_ng_part.trim()
            ? obj.specific_ng_part.trim().slice(0, 150)
            : null;
    const rawItems = requested && Array.isArray(obj.items) ? obj.items : [];
    const normalizedItems = rawItems
        .map((it) => {
            if (!it || typeof it !== 'object') return null;
            const rec = it as Record<string, unknown>;
            const target: 'part' | 'subpart' | null =
                rec.target === 'subpart' ? 'subpart' : rec.target === 'part' ? 'part' : null;
            const itemQty = parseStrictPositiveInt(rec.qty);
            if (!target || !itemQty) return null;
            const itemSpId =
                rec.subpart_id !== undefined && rec.subpart_id !== null && rec.subpart_id !== ''
                    ? parseStrictPositiveInt(rec.subpart_id)
                    : null;
            const itemSpName =
                typeof rec.specific_ng_part === 'string' && rec.specific_ng_part.trim()
                    ? rec.specific_ng_part.trim().slice(0, 150)
                    : null;
            const ngTypeName =
                typeof rec.ng_type_name === 'string' ? rec.ng_type_name.trim().slice(0, 100) : '';
            return {
                ng_type_name: ngTypeName,
                target,
                ...(itemSpId !== null ? { subpart_id: itemSpId } : {}),
                ...(itemSpName ? { specific_ng_part: itemSpName } : {}),
                qty: itemQty,
            };
        })
        .filter((it): it is NonNullable<typeof it> => it !== null);
    const rawDocs = requested && Array.isArray(obj.documents) ? obj.documents : [];
    const normalizedDocs: LineReplacementDocument[] = rawDocs
        .map((doc): LineReplacementDocument | null => {
            if (!doc || typeof doc !== 'object') return null;
            const rec = doc as Record<string, unknown>;
            const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : '';
            const originalName =
                typeof rec.original_name === 'string' && rec.original_name.trim()
                    ? rec.original_name.trim().slice(0, 240)
                    : '';
            const storagePath =
                typeof rec.storage_path === 'string' && rec.storage_path.trim()
                    ? rec.storage_path.trim()
                    : '';
            if (!id || !originalName || !storagePath) return null;
            return {
                id,
                original_name: originalName,
                mime_type:
                    typeof rec.mime_type === 'string' && rec.mime_type.trim()
                        ? rec.mime_type.trim()
                        : 'application/octet-stream',
                file_size: Number.isFinite(Number(rec.file_size)) ? Math.max(0, Number(rec.file_size)) : 0,
                storage_path: storagePath,
                uploaded_by: rec.uploaded_by != null ? Number(rec.uploaded_by) : 0,
                uploaded_by_name:
                    typeof rec.uploaded_by_name === 'string' && rec.uploaded_by_name.trim()
                        ? rec.uploaded_by_name.trim()
                        : '-',
                uploaded_at:
                    typeof rec.uploaded_at === 'string' && rec.uploaded_at.trim()
                        ? rec.uploaded_at.trim()
                        : new Date().toISOString(),
                note:
                    typeof rec.note === 'string' && rec.note.trim()
                        ? rec.note.trim().slice(0, 300)
                        : null,
            };
        })
        .filter((d): d is LineReplacementDocument => d !== null)
        .slice(0, MAX_REPLACEMENT_DOCUMENTS);
    const deliveryStatus: 'not_shipped' | 'shipped' | undefined = requested
        ? obj.delivery_status === 'shipped'
            ? 'shipped'
            : 'not_shipped'
        : undefined;
    const statusRaw = obj.approval_status;
    const approvalStatus = requested
        ? statusRaw === 'approved' || statusRaw === 'rejected' || statusRaw === 'pending'
            ? statusRaw
            : 'pending'
        : undefined;
    return {
        decision,
        requested,
        qty,
        ...(parsedSubpartId !== null ? { subpart_id: parsedSubpartId } : {}),
        ...(specificNgPart ? { specific_ng_part: specificNgPart } : {}),
        ...(normalizedItems.length > 0 ? { items: normalizedItems } : {}),
        types,
        ...(approvalStatus ? { approval_status: approvalStatus } : {}),
        approved_by: obj.approved_by != null ? Number(obj.approved_by) : null,
        approved_by_name:
            typeof obj.approved_by_name === 'string' && obj.approved_by_name.trim()
                ? obj.approved_by_name.trim()
                : null,
        approved_at:
            typeof obj.approved_at === 'string' && obj.approved_at.trim()
                ? obj.approved_at.trim()
                : null,
        approval_note:
            typeof obj.approval_note === 'string' && obj.approval_note.trim()
                ? obj.approval_note.trim()
                : null,
        ...(deliveryStatus ? { delivery_status: deliveryStatus } : {}),
        shipped_by: obj.shipped_by != null ? Number(obj.shipped_by) : null,
        shipped_by_name:
            typeof obj.shipped_by_name === 'string' && obj.shipped_by_name.trim()
                ? obj.shipped_by_name.trim()
                : null,
        shipped_at:
            typeof obj.shipped_at === 'string' && obj.shipped_at.trim()
                ? obj.shipped_at.trim()
                : null,
        delivery_note:
            typeof obj.delivery_note === 'string' && obj.delivery_note.trim()
                ? obj.delivery_note.trim().slice(0, 500)
                : null,
        ...(requested ? { documents: normalizedDocs } : {}),
    };
}

function stampReplacementOnCreate(rep?: LineReplacement): LineReplacement | undefined {
    if (!rep) return undefined;
    if (!rep.requested) {
        return { decision: 'no', requested: false, qty: 0, types: rep.types };
    }
    return {
        ...rep,
        approval_status: 'pending',
        approved_by: null,
        approved_by_name: null,
        approved_at: null,
        approval_note: null,
        delivery_status: 'not_shipped',
        shipped_by: null,
        shipped_by_name: null,
        shipped_at: null,
        delivery_note: null,
        documents: [],
    };
}

function reconcileReplacementOnUpdate(
    nextRep: LineReplacement | undefined,
    prevRep: LineReplacement | undefined,
    mode: 'approve_edit' | 'direct_edit',
    reviewer: AccessUser,
    reviewNote?: string | null
): LineReplacement | undefined {
    if (!nextRep) return undefined;
    if (!nextRep.requested) {
        return { decision: 'no', requested: false, qty: 0, types: nextRep.types };
    }
    const preservedDelivery = {
        delivery_status: (prevRep?.delivery_status === 'shipped' ? 'shipped' : 'not_shipped') as
            | 'not_shipped'
            | 'shipped',
        shipped_by: prevRep?.shipped_by ?? null,
        shipped_by_name: prevRep?.shipped_by_name ?? null,
        shipped_at: prevRep?.shipped_at ?? null,
        delivery_note: prevRep?.delivery_note ?? null,
        documents: Array.isArray(prevRep?.documents) ? prevRep.documents : [],
    };
    const unchanged =
        Boolean(prevRep?.requested) &&
        prevRep?.decision === nextRep.decision &&
        (prevRep?.qty ?? 0) === nextRep.qty &&
        (prevRep?.subpart_id ?? null) === (nextRep.subpart_id ?? null) &&
        (prevRep?.specific_ng_part ?? '') === (nextRep.specific_ng_part ?? '') &&
        JSON.stringify(prevRep?.items || []) === JSON.stringify(nextRep.items || []) &&
        JSON.stringify(prevRep?.types || []) === JSON.stringify(nextRep.types || []);

    if (unchanged && prevRep?.approval_status) {
        if (mode === 'approve_edit' && prevRep.approval_status === 'pending') {
            return {
                ...nextRep,
                ...preservedDelivery,
                approval_status: 'approved',
                approved_by: reviewer.id,
                approved_by_name: cleanText(reviewer.name || reviewer.username, 150) || reviewer.username,
                approved_at: new Date().toISOString(),
                approval_note: reviewNote ? cleanText(reviewNote, 500) : null,
            };
        }
        return {
            ...nextRep,
            ...preservedDelivery,
            approval_status: prevRep.approval_status,
            approved_by: prevRep.approved_by ?? null,
            approved_by_name: prevRep.approved_by_name ?? null,
            approved_at: prevRep.approved_at ?? null,
            approval_note: prevRep.approval_note ?? null,
        };
    }

    return {
        ...nextRep,
        ...preservedDelivery,
        approval_status: 'approved',
        approved_by: reviewer.id,
        approved_by_name: cleanText(reviewer.name || reviewer.username, 150) || reviewer.username,
        approved_at: new Date().toISOString(),
        approval_note: reviewNote ? cleanText(reviewNote, 500) : null,
    };
}

async function hasDefectPhotoTroubleSchema(db: Pick<PoolClient, 'query'>): Promise<boolean> {
    const canCache = process.env.NODE_ENV !== 'test';
    if (canCache && cachedDefectPhotoTroubleSchema) {
        if (cachedDefectPhotoTroubleSchema.value || cachedDefectPhotoTroubleSchema.expiresAt > Date.now()) {
            return cachedDefectPhotoTroubleSchema.value;
        }
    }
    const res = await db.query(
        `SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name = 'inspection_line_photos'
              AND column_name = 'defect_id'
         ) AND to_regclass(quote_ident(current_schema()) || '.trouble_registrations') IS NOT NULL AS ok`
    );
    const ok = Boolean(res.rows[0]?.ok);
    if (canCache) {
        cachedDefectPhotoTroubleSchema = { value: ok, expiresAt: Date.now() + 30000 };
    }
    return ok;
}

const OPERATOR_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;
const PHOTO_MIME_TO_EXT: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
};

export interface UploadedPhotoInput {
    buffer: Buffer;
    originalname: string;
    mimetype?: string;
    size?: number;
}

interface ValidatedPhotoInput {
    buffer: Buffer;
    original_name: string;
    mime_type: string;
    ext: string;
    file_size: number;
}

async function prepareValidatedPhotos(
    rawMap?: Map<number, UploadedPhotoInput[]>
): Promise<Map<number, ValidatedPhotoInput[]>> {
    const out = new Map<number, ValidatedPhotoInput[]>();
    if (!rawMap || rawMap.size === 0) return out;
    const errors: InspectionFieldError[] = [];

    for (const [lineIndex, files] of rawMap.entries()) {
        if (files.length > MAX_INSPECTION_PHOTOS_PER_LINE) {
            errors.push({
                field: 'photos',
                lineIndex,
                message: `Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto per baris part.`,
            });
            continue;
        }
        const validatedList: ValidatedPhotoInput[] = [];
        for (const file of files) {
            if (!file.buffer || file.buffer.length === 0) {
                errors.push({ field: 'photos', lineIndex, message: 'File foto kosong tidak valid.' });
                continue;
            }
            if (file.buffer.length > MAX_INSPECTION_PHOTO_BYTES) {
                errors.push({
                    field: 'photos',
                    lineIndex,
                    message: `Ukuran foto "${file.originalname || 'lampiran'}" melebihi batas 1 MB.`,
                });
                continue;
            }
            const detected = await fileTypeFromBuffer(file.buffer);
            const ext = detected ? PHOTO_MIME_TO_EXT[detected.mime] : undefined;
            if (!detected || !ext) {
                errors.push({
                    field: 'photos',
                    lineIndex,
                    message: `File "${file.originalname || 'lampiran'}" bukan gambar JPG, PNG, atau WebP yang valid.`,
                });
                continue;
            }
            validatedList.push({
                buffer: file.buffer,
                original_name: cleanText(file.originalname || `photo.${ext}`, 255) || `photo.${ext}`,
                mime_type: detected.mime,
                ext,
                file_size: file.buffer.length,
            });
        }
        if (validatedList.length) out.set(lineIndex, validatedList);
    }

    if (errors.length) {
        throw new InspectionValidationError(errors[0].message, errors);
    }
    return out;
}

async function prepareValidatedDefectPhotos(
    rawMap?: Map<string, UploadedPhotoInput[]>
): Promise<Map<string, ValidatedPhotoInput[]>> {
    const out = new Map<string, ValidatedPhotoInput[]>();
    if (!rawMap || rawMap.size === 0) return out;
    const errors: InspectionFieldError[] = [];

    for (const [key, files] of rawMap.entries()) {
        const [lStr, dStr] = key.split(':');
        const lineIndex = Number(lStr);
        const defectIndex = Number(dStr);
        if (files.length > MAX_INSPECTION_PHOTOS_PER_DEFECT) {
            errors.push({
                field: 'photos',
                lineIndex,
                defectIndex,
                message: `Maksimal ${MAX_INSPECTION_PHOTOS_PER_DEFECT} foto untuk setiap detail NG.`,
            });
            continue;
        }
        const validatedList: ValidatedPhotoInput[] = [];
        for (const file of files) {
            if (!file.buffer || file.buffer.length === 0) {
                errors.push({ field: 'photos', lineIndex, defectIndex, message: 'File foto kosong tidak valid.' });
                continue;
            }
            if (file.buffer.length > MAX_INSPECTION_PHOTO_BYTES) {
                errors.push({
                    field: 'photos',
                    lineIndex,
                    defectIndex,
                    message: `Ukuran foto "${file.originalname || 'lampiran'}" melebihi batas 1 MB.`,
                });
                continue;
            }
            const detected = await fileTypeFromBuffer(file.buffer);
            const ext = detected ? PHOTO_MIME_TO_EXT[detected.mime] : undefined;
            if (!detected || !ext) {
                errors.push({
                    field: 'photos',
                    lineIndex,
                    defectIndex,
                    message: `File "${file.originalname || 'lampiran'}" bukan gambar JPG, PNG, atau WebP yang valid.`,
                });
                continue;
            }
            validatedList.push({
                buffer: file.buffer,
                original_name: cleanText(file.originalname || `photo.${ext}`, 255) || `photo.${ext}`,
                mime_type: detected.mime,
                ext,
                file_size: file.buffer.length,
            });
        }
        if (validatedList.length) out.set(key, validatedList);
    }

    if (errors.length) {
        throw new InspectionValidationError(errors[0].message, errors);
    }
    return out;
}

function countMapFromDefectPhotos(map: Map<string, ValidatedPhotoInput[]>): Map<string, number> {
    const counts = new Map<string, number>();
    for (const [key, list] of map.entries()) counts.set(key, list.length);
    return counts;
}

function resolveUploadSubpath(relOrAbsPath: string): string | null {
    if (!relOrAbsPath) return null;
    const root = path.resolve(UPLOAD_DIR);
    const resolved = path.isAbsolute(relOrAbsPath)
        ? path.resolve(relOrAbsPath)
        : path.resolve(root, relOrAbsPath);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
    return resolved;
}

async function unlinkFilesQuietly(paths: string[]) {
    await Promise.all(
        paths.map((p) => {
            const safe = resolveUploadSubpath(p);
            if (!safe) return Promise.resolve();
            return fs.promises.unlink(safe).catch(() => undefined);
        })
    );
}

function collectStagedPhotoPaths(proposedPayload: unknown): string[] {
    if (!proposedPayload || typeof proposedPayload !== 'object') return [];
    const lines = (proposedPayload as { lines?: unknown }).lines;
    if (!Array.isArray(lines)) return [];
    const paths: string[] = [];
    for (const line of lines) {
        if (!line || typeof line !== 'object') continue;
        const staged = (line as { staged_photos?: unknown }).staged_photos;
        if (Array.isArray(staged)) {
            for (const item of staged) {
                if (item && typeof item === 'object' && typeof (item as StagedPhotoMeta).staged_rel_path === 'string') {
                    paths.push((item as StagedPhotoMeta).staged_rel_path);
                }
            }
        }
        const defects = (line as { defects?: unknown }).defects;
        if (Array.isArray(defects)) {
            for (const def of defects) {
                if (!def || typeof def !== 'object') continue;
                const dStaged = (def as { staged_photos?: unknown }).staged_photos;
                if (Array.isArray(dStaged)) {
                    for (const item of dStaged) {
                        if (item && typeof item === 'object' && typeof (item as StagedPhotoMeta).staged_rel_path === 'string') {
                            paths.push((item as StagedPhotoMeta).staged_rel_path);
                        }
                    }
                }
            }
        }
    }
    return paths;
}

function countMapFromValidatedPhotos(map: Map<number, ValidatedPhotoInput[]>): Map<number, number> {
    const counts = new Map<number, number>();
    for (const [idx, list] of map.entries()) counts.set(idx, list.length);
    return counts;
}

export interface InspectionDefectRecord {
    id: number;
    ng_type_id: number;
    ng_type_name: string;
    ng_qty: number;
    repair_ok_qty: number;
    subpart_id: number | null;
    subpart_name: string;
    specified_ng_part: string;
    photos: InspectionPhotoRecord[];
}

export interface InspectionPhotoRecord {
    id: number;
    photo_order: number;
    filename: string;
    original_name: string;
    file_size: number;
    mime_type: string;
    view_url: string;
    created_at: string;
}

export interface InspectionLineRecord {
    id: number;
    line_order: number;
    method_id: number;
    method_name: string;
    is_sme_check: boolean;
    part_variant_id: number;
    part_number: string;
    part_name: string;
    model: string;
    product_type: string;
    manufactured_by: string;
    customer: string;
    subpart_id: number | null;
    subpart_name: string;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    replacement?: LineReplacement;
    remarks: string;
    defects: InspectionDefectRecord[];
    photos: InspectionPhotoRecord[];
}

export interface InspectionEditRequestSummary {
    id: number;
    batch_id: number;
    receipt_code?: string;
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
}

export interface InspectionBatchDetail {
    id: number;
    receipt_code: string;
    operation_id: string;
    plant: PlacementPlant;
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
    qgate_id: number | null;
    qgate_name: string;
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
    lines: InspectionLineRecord[];
    pending_edit_request: InspectionEditRequestSummary | null;
    edit_requests_history: InspectionEditRequestSummary[];
    capabilities: {
        can_request_edit: boolean;
        can_edit_direct: boolean;
        can_approve?: boolean;
        can_delete: boolean;
        can_restore: boolean;
        can_register_trouble?: boolean;
        edit_window_expires_at: string;
        edit_block_reason: string | null;
    };
}

function toNormalizedInputPayload(validated: ValidatedInspectionPayload) {
    return {
        plant: validated.plant,
        working_date: validated.working_date,
        shift_id: validated.shift_id,
        inspection_type_id: validated.inspection_type_id,
        working_area_id: validated.working_area_id,
        qgate_id: validated.qgate_id,
        client_submitted_at: validated.client_submitted_at,
        notes: validated.notes,
        lines: validated.lines.map((line) => ({
            method_id: line.method_id,
            part_variant_id: line.part_variant_id,
            subpart_id: line.subpart_id,
            total_ok: line.total_ok,
            total_ng: line.total_ng,
            total_instant_repair: line.total_instant_repair,
            replacement: line.replacement,
            remarks: line.remarks,
            keep_photo_ids: line.keep_photo_ids,
            staged_photos: line.staged_photos,
            defects: line.defects.map((d) => ({
                ng_type_id: d.ng_type_id,
                ng_qty: d.ng_qty,
                repair_ok_qty: d.repair_ok_qty,
                subpart_id: d.subpart_id,
                specified_ng_part: d.specified_ng_part,
                keep_photo_ids: d.keep_photo_ids,
                staged_photos: d.staged_photos,
            })),
        })),
        resolved_preview: {
            ...validated,
            totals: summarizeLines(validated.lines),
        },
    };
}

function summarizeLines(
    lines: { total_ok: number; total_ng: number; total_instant_repair: number }[]
) {
    let total_ok = 0;
    let total_ng = 0;
    let total_instant_repair = 0;
    for (const l of lines) {
        total_ok += Number(l.total_ok) || 0;
        total_ng += Number(l.total_ng) || 0;
        total_instant_repair += Number(l.total_instant_repair) || 0;
    }
    return {
        line_count: lines.length,
        total_ok,
        total_ng,
        total_instant_repair,
        total_checked: total_ok + total_ng,
    };
}

async function fetchBatchSnapshotForAudit(batchId: number, db: Pick<PoolClient, 'query'>) {
    const hasExt = await hasSimplificationSchema(db);
    const hasReplacement = await hasReplacementSchema(db);
    const batchRes = await db.query(
        `SELECT b.id, b.receipt_code, ${hasExt ? 'b.plant, b.qgate_id, b.qgate_name_snapshot,' : ''}
                to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
                b.shift_id, b.shift_name_snapshot, b.inspector_user_id, b.inspector_name_snapshot,
                b.inspection_type_id, b.inspection_type_name_snapshot,
                b.working_area_id, b.working_area_name_snapshot, b.notes, b.status,
                b.delete_reason, b.deleted_at, b.deleted_by, b.created_at, b.updated_at
         FROM inspection_batches b WHERE b.id = $1`,
        [batchId]
    );
    if (!batchRes.rowCount) return null;
    const b = batchRes.rows[0];
    const linesRes = await db.query(
        `SELECT l.id, l.line_order, l.method_id, l.method_name_snapshot,
                l.part_variant_id, l.part_number, l.part_name, l.model,
                l.product_type, l.manufactured_by, l.customer,
                ${hasExt ? 'l.subpart_id, l.subpart_name_snapshot,' : ''}
                l.total_ok, l.total_ng, l.total_instant_repair, l.remarks${hasReplacement ? ', l.replacement' : ''}
         FROM inspection_lines l
         WHERE l.batch_id = $1
         ORDER BY l.line_order ASC, l.id ASC`,
        [batchId]
    );
    const lineIds = linesRes.rows.map((l: { id: number }) => l.id);
    const defectsByLine = new Map<number, unknown[]>();
    if (lineIds.length) {
        const defRes = await db.query(
            `SELECT d.line_id, d.ng_type_id, d.ng_type_name_snapshot, d.ng_qty, d.repair_ok_qty, d.specified_ng_part
             FROM inspection_line_defects d
             WHERE d.line_id = ANY($1::int[])
             ORDER BY d.id ASC`,
            [lineIds]
        );
        for (const d of defRes.rows) {
            const list = defectsByLine.get(d.line_id) || [];
            list.push({
                ng_type_id: d.ng_type_id,
                ng_type_name_snapshot: d.ng_type_name_snapshot,
                ng_qty: d.ng_qty,
                repair_ok_qty: d.repair_ok_qty,
                specified_ng_part: d.specified_ng_part,
            });
            defectsByLine.set(d.line_id, list);
        }
    }

    const lines = linesRes.rows.map((l: Record<string, unknown>) => ({
        line_order: l.line_order,
        method_id: l.method_id,
        method_name_snapshot: l.method_name_snapshot,
        part_variant_id: l.part_variant_id,
        part_number: l.part_number,
        part_name: l.part_name,
        model: l.model,
        product_type: l.product_type,
        manufactured_by: l.manufactured_by,
        customer: l.customer,
        ...(hasExt
            ? {
                  subpart_id: l.subpart_id ?? null,
                  subpart_name_snapshot: l.subpart_name_snapshot || '',
              }
            : {}),
        total_ok: l.total_ok,
        total_ng: l.total_ng,
        total_instant_repair: l.total_instant_repair,
        replacement: normalizeStoredReplacement(l.replacement, Number(l.total_ng) || 0),
        remarks: l.remarks,
        defects: defectsByLine.get(l.id as number) || [],
    }));

    return {
        ...b,
        totals: summarizeLines(linesRes.rows as { total_ok: number; total_ng: number; total_instant_repair: number }[]),
        lines,
    };
}

interface ExistingPhotoRow {
    id: number;
    line_id: number;
    filename: string;
    original_name: string;
    file_size: number;
    mime_type: string;
    storage_path: string;
    uploaded_by: number | null;
}

async function persistLinePhotos(
    db: Pick<PoolClient, 'query'>,
    opts: {
        batchId: number;
        lineId: number;
        defectId?: number | null;
        hasDefectCol?: boolean;
        lineIndex: number;
        plant: PlacementPlant;
        actorId: number;
        keepPhotoIds: number[];
        keepPhotoMap: Map<number, ExistingPhotoRow>;
        stagedPhotos: StagedPhotoMeta[];
        newFiles: ValidatedPhotoInput[];
        writtenPaths: string[];
        filesToDeleteAfterCommit: string[];
    }
) {
    const subDir = opts.defectId ? `${opts.lineId}_def_${opts.defectId}` : String(opts.lineId);
    const destDir = path.join(UPLOAD_DIR, 'inspection-photos', opts.plant, String(opts.batchId), subDir);
    let photoOrder = 0;
    const maxAllowed = opts.defectId ? MAX_INSPECTION_PHOTOS_PER_DEFECT : MAX_INSPECTION_PHOTOS_PER_LINE;

    const addRow = async (
        filename: string,
        originalName: string,
        fileSize: number,
        mimeType: string,
        storagePath: string,
        uploadedBy: number | null
    ) => {
        photoOrder += 1;
        if (photoOrder > maxAllowed) {
            throw new InspectionValidationError(
                opts.defectId
                    ? `Maksimal ${MAX_INSPECTION_PHOTOS_PER_DEFECT} foto untuk setiap detail NG.`
                    : `Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto per baris part.`
            );
        }
        if (opts.hasDefectCol) {
            await db.query(
                `INSERT INTO inspection_line_photos (
                    batch_id, line_id, defect_id, photo_order, filename, original_name,
                    file_size, mime_type, storage_path, uploaded_by
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
                [
                    opts.batchId,
                    opts.lineId,
                    opts.defectId ?? null,
                    photoOrder,
                    filename,
                    originalName,
                    fileSize,
                    mimeType,
                    storagePath,
                    uploadedBy,
                ]
            );
        } else {
            await db.query(
                `INSERT INTO inspection_line_photos (
                    batch_id, line_id, photo_order, filename, original_name,
                    file_size, mime_type, storage_path, uploaded_by
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
                [opts.batchId, opts.lineId, photoOrder, filename, originalName, fileSize, mimeType, storagePath, uploadedBy]
            );
        }
    };

    for (const keepId of opts.keepPhotoIds) {
        const existing = opts.keepPhotoMap.get(keepId);
        if (!existing) continue;
        await addRow(
            existing.filename,
            existing.original_name,
            existing.file_size,
            existing.mime_type,
            existing.storage_path,
            existing.uploaded_by
        );
    }

    for (const staged of opts.stagedPhotos) {
        const srcAbs = resolveUploadSubpath(staged.staged_rel_path);
        if (!srcAbs || !fs.existsSync(srcAbs)) continue;
        await fs.promises.mkdir(destDir, { recursive: true });
        const ext = PHOTO_MIME_TO_EXT[staged.mime_type] || 'jpg';
        const filename = `${randomUUID()}.${ext}`;
        const destAbs = path.join(destDir, filename);
        opts.writtenPaths.push(destAbs);
        await fs.promises.copyFile(srcAbs, destAbs);
        opts.filesToDeleteAfterCommit.push(srcAbs);
        const relPath = path.relative(UPLOAD_DIR, destAbs);
        await addRow(filename, staged.original_name, staged.file_size, staged.mime_type, relPath, opts.actorId);
    }

    for (const newFile of opts.newFiles) {
        await fs.promises.mkdir(destDir, { recursive: true });
        const filename = `${randomUUID()}.${newFile.ext}`;
        const destAbs = path.join(destDir, filename);
        opts.writtenPaths.push(destAbs);
        await fs.promises.writeFile(destAbs, newFile.buffer);
        const relPath = path.relative(UPLOAD_DIR, destAbs);
        await addRow(filename, newFile.original_name, newFile.file_size, newFile.mime_type, relPath, opts.actorId);
    }
}

async function insertValidatedLines(
    batchId: number,
    validated: ValidatedInspectionPayload,
    db: Pick<PoolClient, 'query'>,
    options: {
        hasExt: boolean;
        hasDefectExt: boolean;
        hasReplacement?: boolean;
        actorId: number;
        newPhotosByLine?: Map<number, ValidatedPhotoInput[]>;
        newPhotosByDefect?: Map<string, ValidatedPhotoInput[]>;
        keepPhotoMap?: Map<number, ExistingPhotoRow>;
        writtenPaths: string[];
        filesToDeleteAfterCommit: string[];
    }
) {
    for (let idx = 0; idx < validated.lines.length; idx++) {
        const line = validated.lines[idx];
        const lineRes = options.hasExt
            ? await db.query(
                  `INSERT INTO inspection_lines (
                      batch_id, line_order, method_id, method_name_snapshot,
                      part_variant_id, part_number, part_name, model,
                      product_type, manufactured_by, customer,
                      subpart_id, subpart_name_snapshot,
                      total_ok, total_ng, total_instant_repair, remarks
                   ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
                   RETURNING id`,
                  [
                      batchId,
                      line.line_order,
                      line.method_id,
                      line.method_name_snapshot,
                      line.part_variant_id,
                      line.part_number,
                      line.part_name,
                      line.model,
                      line.product_type,
                      line.manufactured_by,
                      line.customer,
                      line.subpart_id,
                      line.subpart_name_snapshot,
                      line.total_ok,
                      line.total_ng,
                      line.total_instant_repair,
                      line.remarks,
                  ]
              )
            : await db.query(
                  `INSERT INTO inspection_lines (
                      batch_id, line_order, method_id, method_name_snapshot,
                      part_variant_id, part_number, part_name, model,
                      product_type, manufactured_by, customer,
                      total_ok, total_ng, total_instant_repair, remarks
                   ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
                   RETURNING id`,
                  [
                      batchId,
                      line.line_order,
                      line.method_id,
                      line.method_name_snapshot,
                      line.part_variant_id,
                      line.part_number,
                      line.part_name,
                      line.model,
                      line.product_type,
                      line.manufactured_by,
                      line.customer,
                      line.total_ok,
                      line.total_ng,
                      line.total_instant_repair,
                      line.remarks,
                  ]
              );
        const lineId = lineRes.rows[0].id as number;
        if (options.hasReplacement && line.replacement) {
            await db.query('UPDATE inspection_lines SET replacement = $1::jsonb WHERE id = $2', [
                JSON.stringify(line.replacement),
                lineId,
            ]);
        }
        const hasLineChainData =
            line.is_first_pass === false ||
            Boolean(line.lot_no) ||
            Boolean(line.kanban_id) ||
            Boolean(line.do_number);
        if (hasLineChainData) {
            try {
                await db.query(
                    `UPDATE inspection_lines
                     SET is_first_pass = $1, lot_no = $2, kanban_id = $3, do_number = $4
                     WHERE id = $5`,
                    [
                        line.is_first_pass !== false,
                        line.lot_no || '',
                        line.kanban_id || '',
                        line.do_number || '',
                        lineId,
                    ]
                );
            } catch {
                // Backward-compatible: ignore if pre-023 schema in isolated tests
            }
        }
        for (let dIdx = 0; dIdx < line.defects.length; dIdx++) {
            const defect = line.defects[dIdx];
            const defRes = options.hasDefectExt
                ? await db.query(
                      `INSERT INTO inspection_line_defects (
                          line_id, ng_type_id, ng_type_name_snapshot,
                          ng_qty, repair_ok_qty, subpart_id, subpart_name_snapshot, specified_ng_part
                       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
                       RETURNING id`,
                      [
                          lineId,
                          defect.ng_type_id,
                          defect.ng_type_name_snapshot,
                          defect.ng_qty,
                          defect.repair_ok_qty,
                          defect.subpart_id,
                          defect.subpart_name_snapshot,
                          defect.specified_ng_part,
                      ]
                  )
                : await db.query(
                      `INSERT INTO inspection_line_defects (
                          line_id, ng_type_id, ng_type_name_snapshot,
                          ng_qty, repair_ok_qty, specified_ng_part
                       ) VALUES ($1,$2,$3,$4,$5,$6)
                       RETURNING id`,
                      [
                          lineId,
                          defect.ng_type_id,
                          defect.ng_type_name_snapshot,
                          defect.ng_qty,
                          defect.repair_ok_qty,
                          defect.specified_ng_part,
                      ]
                  );
            const defectId = defRes.rows[0].id as number;
            const hasDefChainData =
                defect.origin_area_id != null ||
                (defect.disposition && defect.disposition !== 'UNSPECIFIED');
            if (hasDefChainData) {
                try {
                    await db.query(
                        `UPDATE inspection_line_defects
                         SET origin_area_id = $1,
                             origin_area_name_snapshot = $2,
                             disposition = $3
                         WHERE id = $4`,
                        [
                            defect.origin_area_id ?? null,
                            defect.origin_area_name_snapshot || '',
                            defect.disposition || 'UNSPECIFIED',
                            defectId,
                        ]
                    );
                } catch {
                    // Backward-compatible: ignore if pre-023 schema in isolated tests
                }
            }
            if (options.hasExt && options.hasDefectExt) {
                const defKey = `${idx}:${dIdx}`;
                const defFiles = options.newPhotosByDefect?.get(defKey) || [];
                if (defect.keep_photo_ids.length || defect.staged_photos.length || defFiles.length) {
                    await persistLinePhotos(db, {
                        batchId,
                        lineId,
                        defectId,
                        hasDefectCol: true,
                        lineIndex: idx,
                        plant: validated.plant,
                        actorId: options.actorId,
                        keepPhotoIds: defect.keep_photo_ids,
                        keepPhotoMap: options.keepPhotoMap || new Map(),
                        stagedPhotos: defect.staged_photos,
                        newFiles: defFiles,
                        writtenPaths: options.writtenPaths,
                        filesToDeleteAfterCommit: options.filesToDeleteAfterCommit,
                    });
                }
            }
        }
        if (options.hasExt) {
            await persistLinePhotos(db, {
                batchId,
                lineId,
                defectId: null,
                hasDefectCol: options.hasDefectExt,
                lineIndex: idx,
                plant: validated.plant,
                actorId: options.actorId,
                keepPhotoIds: line.keep_photo_ids,
                keepPhotoMap: options.keepPhotoMap || new Map(),
                stagedPhotos: line.staged_photos,
                newFiles: options.newPhotosByLine?.get(idx) || [],
                writtenPaths: options.writtenPaths,
                filesToDeleteAfterCommit: options.filesToDeleteAfterCommit,
            });
        }
    }
}

async function applyValidatedPayloadToBatch(
    batchId: number,
    validated: ValidatedInspectionPayload,
    db: Pick<PoolClient, 'query'>,
    options: {
        actorId: number;
        replacementMode?: 'approve_edit' | 'direct_edit';
        reviewer?: AccessUser;
        reviewNote?: string | null;
        newPhotosByLine?: Map<number, ValidatedPhotoInput[]>;
        newPhotosByDefect?: Map<string, ValidatedPhotoInput[]>;
        writtenPaths: string[];
        filesToDeleteAfterCommit: string[];
    }
) {
    const hasExt = await hasSimplificationSchema(db);
    const hasDefectExt = await hasDefectPhotoTroubleSchema(db);
    const hasReplacement = await hasReplacementSchema(db);
    const prevReplacementByKey = new Map<string, LineReplacement>();
    const prevReplacementByOrder = new Map<number, LineReplacement>();
    if (hasReplacement) {
        const oldLinesRes = await db.query(
            'SELECT line_order, part_variant_id, total_ng, replacement FROM inspection_lines WHERE batch_id = $1 ORDER BY line_order ASC',
            [batchId]
        );
        for (const r of oldLinesRes.rows) {
            const norm = normalizeStoredReplacement(r.replacement, Number(r.total_ng) || 0);
            if (!norm) continue;
            prevReplacementByOrder.set(Number(r.line_order), norm);
            prevReplacementByKey.set(`${r.line_order}:${r.part_variant_id}`, norm);
        }
    }
    if (options.replacementMode && options.reviewer) {
        for (const line of validated.lines) {
            const prev =
                prevReplacementByKey.get(`${line.line_order}:${line.part_variant_id}`) ||
                prevReplacementByOrder.get(line.line_order);
            line.replacement = reconcileReplacementOnUpdate(
                line.replacement,
                prev,
                options.replacementMode,
                options.reviewer,
                options.reviewNote
            );
        }
    }
    const keepPhotoMap = new Map<number, ExistingPhotoRow>();
    const keptIdsAll = new Set<number>([
        ...validated.lines.flatMap((l) => l.keep_photo_ids),
        ...validated.lines.flatMap((l) => l.defects.flatMap((d) => d.keep_photo_ids)),
    ]);

    if (hasExt) {
        const oldPhotosRes = await db.query(
            `SELECT id, line_id, filename, original_name, file_size, mime_type, storage_path, uploaded_by
             FROM inspection_line_photos WHERE batch_id = $1`,
            [batchId]
        );
        for (const row of oldPhotosRes.rows as ExistingPhotoRow[]) {
            if (keptIdsAll.has(row.id)) {
                keepPhotoMap.set(row.id, row);
            } else if (row.storage_path) {
                options.filesToDeleteAfterCommit.push(row.storage_path);
            }
        }
    }

    if (hasExt) {
        await db.query(
            `UPDATE inspection_batches
             SET plant = $1,
                 working_date = $2,
                 shift_id = $3,
                 shift_name_snapshot = $4,
                 inspection_type_id = $5,
                 inspection_type_name_snapshot = $6,
                 working_area_id = $7,
                 working_area_name_snapshot = $8,
                 qgate_id = $9,
                 qgate_name_snapshot = $10,
                 notes = $11,
                 updated_at = now()
             WHERE id = $12`,
            [
                validated.plant,
                validated.working_date,
                validated.shift_id,
                validated.shift_name_snapshot,
                validated.inspection_type_id,
                validated.inspection_type_name_snapshot,
                validated.working_area_id,
                validated.working_area_name_snapshot,
                validated.qgate_id,
                validated.qgate_name_snapshot,
                validated.notes,
                batchId,
            ]
        );
    } else {
        await db.query(
            `UPDATE inspection_batches
             SET working_date = $1,
                 shift_id = $2,
                 shift_name_snapshot = $3,
                 inspection_type_id = $4,
                 inspection_type_name_snapshot = $5,
                 working_area_id = $6,
                 working_area_name_snapshot = $7,
                 notes = $8,
                 updated_at = now()
             WHERE id = $9`,
            [
                validated.working_date,
                validated.shift_id,
                validated.shift_name_snapshot,
                validated.inspection_type_id,
                validated.inspection_type_name_snapshot,
                validated.working_area_id,
                validated.working_area_name_snapshot,
                validated.notes,
                batchId,
            ]
        );
    }
    await db.query('DELETE FROM inspection_lines WHERE batch_id = $1', [batchId]);
    await insertValidatedLines(batchId, validated, db, {
        hasExt,
        hasDefectExt,
        hasReplacement,
        actorId: options.actorId,
        newPhotosByLine: options.newPhotosByLine,
        newPhotosByDefect: options.newPhotosByDefect,
        keepPhotoMap,
        writtenPaths: options.writtenPaths,
        filesToDeleteAfterCommit: options.filesToDeleteAfterCommit,
    });
}

async function loadBatchDetailInternal(
    batchId: number,
    actor: AccessUser,
    db: Pick<PoolClient, 'query'>,
    isSuper: boolean
): Promise<InspectionBatchDetail | null> {
    const hasExt = await hasSimplificationSchema(db);
    const hasDefectExt = await hasDefectPhotoTroubleSchema(db);
    const hasReplacement = await hasReplacementSchema(db);
    const batchRes = await db.query(
        `SELECT b.id, b.receipt_code, b.operation_id::text AS operation_id,
                ${hasExt ? 'b.plant, b.qgate_id, b.qgate_name_snapshot AS qgate_name,' : ''}
                ${hasDefectExt ? 'b.client_submitted_at,' : ''}
                to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
                b.shift_id, b.shift_name_snapshot AS shift_name,
                b.inspector_user_id, b.inspector_name_snapshot AS inspector_name,
                u.username AS inspector_username,
                b.inspection_type_id, b.inspection_type_name_snapshot AS inspection_type_name,
                b.working_area_id, b.working_area_name_snapshot AS working_area_name,
                b.source_type, b.notes, b.status, b.delete_reason, b.deleted_at,
                b.deleted_by, du.name AS deleted_by_name,
                b.created_at, b.updated_at
         FROM inspection_batches b
         LEFT JOIN users u ON u.id = b.inspector_user_id
         LEFT JOIN users du ON du.id = b.deleted_by
         WHERE b.id = $1`,
        [batchId]
    );
    if (!batchRes.rowCount) return null;
    const b = batchRes.rows[0];

    if (b.status === 'deleted' && !isSuper) {
        return null;
    }

    const linesRes = await db.query(
        `SELECT l.id, l.line_order, l.method_id, l.method_name_snapshot AS method_name,
                m.code AS method_code,
                l.part_variant_id, l.part_number, l.part_name, l.model,
                l.product_type, l.manufactured_by, l.customer,
                ${hasExt ? 'l.subpart_id, l.subpart_name_snapshot AS subpart_name,' : ''}
                l.total_ok, l.total_ng, l.total_instant_repair, l.remarks${hasReplacement ? ', l.replacement' : ''}
         FROM inspection_lines l
         LEFT JOIN inspection_methods m ON m.id = l.method_id
         WHERE l.batch_id = $1
         ORDER BY l.line_order ASC, l.id ASC`,
        [batchId]
    );
    const lineIds = linesRes.rows.map((l: { id: number }) => l.id);
    const defectsByLine = new Map<number, InspectionDefectRecord[]>();
    const photosByLine = new Map<number, InspectionPhotoRecord[]>();
    const photosByDefect = new Map<number, InspectionPhotoRecord[]>();
    if (lineIds.length) {
        if (hasExt) {
            const photoRes = await db.query(
                `SELECT id, line_id, ${hasDefectExt ? 'defect_id,' : 'NULL::int AS defect_id,'} photo_order, filename, original_name, file_size, mime_type, created_at
                 FROM inspection_line_photos
                 WHERE line_id = ANY($1::int[])
                 ORDER BY photo_order ASC, id ASC`,
                [lineIds]
            );
            for (const p of photoRes.rows) {
                const photoObj: InspectionPhotoRecord = {
                    id: p.id,
                    photo_order: p.photo_order,
                    filename: p.filename,
                    original_name: p.original_name,
                    file_size: p.file_size,
                    mime_type: p.mime_type,
                    view_url: generateSignedPhotoUrl(p.id),
                    created_at: p.created_at,
                };
                if (p.defect_id) {
                    const dArr = photosByDefect.get(p.defect_id) || [];
                    dArr.push(photoObj);
                    photosByDefect.set(p.defect_id, dArr);
                } else {
                    const arr = photosByLine.get(p.line_id) || [];
                    arr.push(photoObj);
                    photosByLine.set(p.line_id, arr);
                }
            }
        }
        const defRes = await db.query(
            `SELECT d.id, d.line_id, d.ng_type_id, d.ng_type_name_snapshot AS ng_type_name,
                    d.ng_qty, d.repair_ok_qty,
                    ${hasDefectExt ? "d.subpart_id, d.subpart_name_snapshot AS subpart_name," : "NULL::int AS subpart_id, ''::text AS subpart_name,"}
                    d.specified_ng_part
             FROM inspection_line_defects d
             WHERE d.line_id = ANY($1::int[])
             ORDER BY d.id ASC`,
            [lineIds]
        );
        for (const d of defRes.rows) {
            const arr = defectsByLine.get(d.line_id) || [];
            arr.push({
                id: d.id,
                ng_type_id: d.ng_type_id,
                ng_type_name: d.ng_type_name,
                ng_qty: d.ng_qty,
                repair_ok_qty: d.repair_ok_qty,
                subpart_id: d.subpart_id ?? null,
                subpart_name: d.subpart_name || '',
                specified_ng_part: d.specified_ng_part,
                photos: photosByDefect.get(d.id) || [],
            });
            defectsByLine.set(d.line_id, arr);
        }
    }

    const lines: InspectionLineRecord[] = linesRes.rows.map((l: Record<string, unknown>) => ({
        id: l.id as number,
        line_order: l.line_order as number,
        method_id: l.method_id as number,
        method_name: l.method_name as string,
        is_sme_check: isSmeCheckMethod({
            code: (l.method_code as string) || '',
            name: (l.method_name as string) || '',
        }),
        part_variant_id: l.part_variant_id as number,
        part_number: l.part_number as string,
        part_name: l.part_name as string,
        model: l.model as string,
        product_type: l.product_type as string,
        manufactured_by: l.manufactured_by as string,
        customer: l.customer as string,
        subpart_id: (l.subpart_id as number | null | undefined) ?? null,
        subpart_name: (l.subpart_name as string | undefined) || '',
        total_ok: l.total_ok as number,
        total_ng: l.total_ng as number,
        total_instant_repair: l.total_instant_repair as number,
        replacement: normalizeStoredReplacement(l.replacement, Number(l.total_ng) || 0),
        remarks: l.remarks as string,
        defects: defectsByLine.get(l.id as number) || [],
        photos: photosByLine.get(l.id as number) || [],
    }));

    const reqRes = await db.query(
        `SELECT r.id, r.batch_id, r.requested_by, ru.name AS requester_name, ru.username AS requester_username,
                r.status, r.reason, r.before_snapshot, r.proposed_payload,
                r.reviewed_by, vu.name AS reviewer_name, r.review_note, r.reviewed_at, r.created_at
         FROM inspection_edit_requests r
         JOIN users ru ON ru.id = r.requested_by
         LEFT JOIN users vu ON vu.id = r.reviewed_by
         WHERE r.batch_id = $1
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT 10`,
        [batchId]
    );
    const reqHistory = reqRes.rows as InspectionEditRequestSummary[];
    const pendingReq = reqHistory.find((r) => r.status === 'pending') || null;

    const createdMs = new Date(b.created_at).getTime();
    const expiresAt = new Date(createdMs + OPERATOR_EDIT_WINDOW_MS).toISOString();
    const within24h = Date.now() - createdMs <= OPERATOR_EDIT_WINDOW_MS;
    const isOwner = b.inspector_user_id === actor.id;
    const canDirect = isSuper || hasPermission(actor.permissions, 'inspection.edit_all');
    const hasEditOwn = hasPermission(actor.permissions, 'inspection.edit_own');

    let canRequestEdit = false;
    let editBlockReason: string | null = null;

    if (b.status === 'deleted') {
        editBlockReason = 'Data inspeksi berstatus terhapus.';
    } else if (pendingReq) {
        editBlockReason = 'Sedang menunggu persetujuan Supervisor untuk pengajuan edit sebelumnya.';
    } else if (!canDirect && hasEditOwn) {
        if (!isOwner) {
            editBlockReason = 'Anda hanya dapat mengajukan perubahan untuk inspeksi milik Anda sendiri.';
        } else if (!within24h) {
            editBlockReason = 'Batas waktu pengajuan edit mandiri (24 jam) telah berakhir.';
        } else {
            canRequestEdit = true;
        }
    }

    const troubleRes = hasDefectExt
        ? await db.query(
              `SELECT id, status, severity, title, pic_name, registered_at
               FROM trouble_registrations WHERE batch_id = $1 LIMIT 1`,
              [batchId]
          )
        : { rows: [] };
    const troubleReg = troubleRes.rows[0] || null;
    const actions = await db.query(
        `SELECT id, part_number, part_name, total_ok, total_ng, total_repair_ok, remark, working_area_name_snapshot
         FROM inspection_temporary_actions WHERE batch_id = $1 ORDER BY id`, [batchId]);

    return {
        id: b.id,
        receipt_code: b.receipt_code,
        operation_id: b.operation_id,
        plant: (b.plant === 'GIIC' || b.plant === 'CUSTOMER' ? b.plant : 'KIIC') as PlacementPlant,
        working_date: b.working_date,
        shift_id: b.shift_id,
        shift_name: b.shift_name,
        inspector_user_id: b.inspector_user_id,
        inspector_name: b.inspector_name,
        inspector_username: b.inspector_username,
        inspection_type_id: b.inspection_type_id ?? null,
        inspection_type_name: b.inspection_type_name || '',
        working_area_id: b.working_area_id,
        working_area_name: b.working_area_name,
        qgate_id: b.qgate_id ?? null,
        qgate_name: b.qgate_name || '',
        source_type: b.source_type,
        notes: b.notes,
        status: b.status,
        delete_reason: b.delete_reason,
        deleted_at: b.deleted_at,
        deleted_by: b.deleted_by,
        deleted_by_name: b.deleted_by_name,
        created_at: b.created_at,
        updated_at: b.updated_at,
        client_submitted_at: b.client_submitted_at || null,
        temporary_actions: actions.rows,
        trouble_registration: troubleReg,
        totals: summarizeLines(lines),
        lines,
        pending_edit_request: pendingReq,
        edit_requests_history: reqHistory,
        capabilities: {
            can_request_edit: canRequestEdit,
            can_edit_direct: b.status === 'active' && canDirect,
            can_approve: b.status === 'active' && (isSuper || hasPermission(actor.permissions, 'inspection.approve')),
            can_delete: b.status === 'active' && hasPermission(actor.permissions, 'inspection.delete'),
            can_restore: b.status === 'deleted' && isSuper,
            can_register_trouble: b.status === 'active' && (isSuper || hasPermission(actor.permissions, 'trouble.manage')),
            edit_window_expires_at: expiresAt,
            edit_block_reason: editBlockReason,
        },
    };
}

export async function createInspectionBatch(
    actor: AccessUser,
    rawBody: unknown,
    pool: Pool = defaultPool,
    photosByLine?: Map<number, UploadedPhotoInput[]>,
    photosByDefect?: Map<string, UploadedPhotoInput[]>
) {
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        throw new InspectionValidationError('Payload inspeksi harus berupa objek JSON.');
    }
    const body = rawBody as Record<string, unknown>;
    const operationId = validateUuid(body.operation_id, 'operation_id');
    const validatedPhotos = await prepareValidatedPhotos(photosByLine);
    const validatedDefectPhotos = await prepareValidatedDefectPhotos(photosByDefect);
    const writtenPaths: string[] = [];
    const filesToDeleteAfterCommit: string[] = [];

    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        const hasExt = await hasSimplificationSchema(db);
        const hasDefectExt = await hasDefectPhotoTroubleSchema(db);
        const validated = await validateAndResolveInspectionPayload(actor, body, db, {
            enforceAreaScope: true,
            uploadedPhotoCountsByLine: countMapFromValidatedPhotos(validatedPhotos),
            uploadedPhotoCountsByDefect: countMapFromDefectPhotos(validatedDefectPhotos),
        });
        const requestHash = canonicalInspectionHash(validated);
        const isSuper = await isSystemSuperAdmin(actor.role_id, db);

        const datePrefix = validated.working_date.replace(/-/g, '');
        const inspectorName = cleanText(actor.name || actor.username, 150) || actor.username;

        const insertRes = hasExt && hasDefectExt
            ? await db.query(
                  `INSERT INTO inspection_batches (
                      receipt_code, operation_id, request_hash, actor_user_id,
                      plant, working_date, shift_id, shift_name_snapshot,
                      inspector_user_id, inspector_name_snapshot,
                      inspection_type_id, inspection_type_name_snapshot,
                      working_area_id, working_area_name_snapshot,
                      qgate_id, qgate_name_snapshot,
                      client_submitted_at, created_at,
                      source_type, notes, status
                   ) VALUES (
                      'INSP-' || $1 || '-' || lpad(nextval('inspection_receipt_seq')::text, 4, '0'),
                      $2::uuid, $3, $4,
                      $5, $6::date, $7, $8,
                      $9, $10,
                      $11, $12,
                      $13, $14,
                      $15, $16,
                      $17::timestamptz, COALESCE($17::timestamptz, now()),
                      'form', $18, 'active'
                   )
                   ON CONFLICT (actor_user_id, operation_id) DO NOTHING
                   RETURNING id`,
                  [
                      datePrefix,
                      operationId,
                      requestHash,
                      actor.id,
                      validated.plant,
                      validated.working_date,
                      validated.shift_id,
                      validated.shift_name_snapshot,
                      actor.id,
                      inspectorName,
                      validated.inspection_type_id,
                      validated.inspection_type_name_snapshot,
                      validated.working_area_id,
                      validated.working_area_name_snapshot,
                      validated.qgate_id,
                      validated.qgate_name_snapshot,
                      validated.client_submitted_at,
                      validated.notes,
                  ]
              )
            : hasExt
            ? await db.query(
                  `INSERT INTO inspection_batches (
                      receipt_code, operation_id, request_hash, actor_user_id,
                      plant, working_date, shift_id, shift_name_snapshot,
                      inspector_user_id, inspector_name_snapshot,
                      inspection_type_id, inspection_type_name_snapshot,
                      working_area_id, working_area_name_snapshot,
                      qgate_id, qgate_name_snapshot,
                      source_type, notes, status
                   ) VALUES (
                      'INSP-' || $1 || '-' || lpad(nextval('inspection_receipt_seq')::text, 4, '0'),
                      $2::uuid, $3, $4,
                      $5, $6::date, $7, $8,
                      $9, $10,
                      $11, $12,
                      $13, $14,
                      $15, $16,
                      'form', $17, 'active'
                   )
                   ON CONFLICT (actor_user_id, operation_id) DO NOTHING
                   RETURNING id`,
                  [
                      datePrefix,
                      operationId,
                      requestHash,
                      actor.id,
                      validated.plant,
                      validated.working_date,
                      validated.shift_id,
                      validated.shift_name_snapshot,
                      actor.id,
                      inspectorName,
                      validated.inspection_type_id,
                      validated.inspection_type_name_snapshot,
                      validated.working_area_id,
                      validated.working_area_name_snapshot,
                      validated.qgate_id,
                      validated.qgate_name_snapshot,
                      validated.notes,
                  ]
              )
            : await db.query(
                  `INSERT INTO inspection_batches (
                      receipt_code, operation_id, request_hash, actor_user_id,
                      working_date, shift_id, shift_name_snapshot,
                      inspector_user_id, inspector_name_snapshot,
                      inspection_type_id, inspection_type_name_snapshot,
                      working_area_id, working_area_name_snapshot,
                      source_type, notes, status
                   ) VALUES (
                      'INSP-' || $1 || '-' || lpad(nextval('inspection_receipt_seq')::text, 4, '0'),
                      $2::uuid, $3, $4,
                      $5::date, $6, $7,
                      $8, $9,
                      $10, $11,
                      $12, $13,
                      'form', $14, 'active'
                   )
                   ON CONFLICT (actor_user_id, operation_id) DO NOTHING
                   RETURNING id`,
                  [
                      datePrefix,
                      operationId,
                      requestHash,
                      actor.id,
                      validated.working_date,
                      validated.shift_id,
                      validated.shift_name_snapshot,
                      actor.id,
                      inspectorName,
                      validated.inspection_type_id,
                      validated.inspection_type_name_snapshot,
                      validated.working_area_id,
                      validated.working_area_name_snapshot,
                      validated.notes,
                  ]
              );

        if (!insertRes.rowCount) {
            const existingRes = await db.query(
                'SELECT id, request_hash FROM inspection_batches WHERE actor_user_id = $1 AND operation_id = $2::uuid',
                [actor.id, operationId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
                throw new Error('Gagal memeriksa idempotensi operasi inspeksi.');
            }
            if (existing.request_hash !== requestHash) {
                await db.query('ROLLBACK');
                return fail(409, 'operation_id sudah digunakan untuk data inspeksi yang berbeda.');
            }
            const replayBatch = await loadBatchDetailInternal(existing.id, actor, db, isSuper);
            await db.query('ROLLBACK');
            return { idempotent_replay: true, batch: replayBatch };
        }

        const batchId = insertRes.rows[0].id as number;
        const hasReplacement = await hasReplacementSchema(db);
        for (const line of validated.lines) {
            line.replacement = stampReplacementOnCreate(line.replacement);
        }
        await insertValidatedLines(batchId, validated, db, {
            hasExt,
            hasDefectExt,
            hasReplacement,
            actorId: actor.id,
            newPhotosByLine: validatedPhotos,
            newPhotosByDefect: validatedDefectPhotos,
            writtenPaths,
            filesToDeleteAfterCommit,
        });
        const afterSnap = await fetchBatchSnapshotForAudit(batchId, db);
        await audit(db, actor.id, 'inspection.create', 'inspection_batch', batchId, null, afterSnap, validated.plant);

        const detail = await loadBatchDetailInternal(batchId, actor, db, isSuper);
        await db.query('COMMIT');
        invalidateReoccurrenceAlertsCache();
        await unlinkFilesQuietly(filesToDeleteAfterCommit);
        return { idempotent_replay: false, batch: detail };
    } catch (error) {
        try {
            await db.query('ROLLBACK');
        } catch {
            // ignore rollback error after closed tx
        }
        await unlinkFilesQuietly(writtenPaths);
        throw error;
    } finally {
        db.release();
    }
}

export async function getInspectionOperationStatus(
    actor: AccessUser,
    rawOperationId: unknown,
    pool: Pool = defaultPool
) {
    const operationId = validateUuid(rawOperationId, 'operation_id');
    const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
    const res = await pool.query(
        'SELECT id FROM inspection_batches WHERE actor_user_id = $1 AND operation_id = $2::uuid',
        [actor.id, operationId]
    );
    if (!res.rowCount) {
        return { exists: false, batch: null };
    }
    const batch = await loadBatchDetailInternal(res.rows[0].id, actor, pool, isSuper);
    if (!batch) {
        return { exists: false, batch: null };
    }
    return { exists: true, batch };
}

export async function listInspections(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool = defaultPool
) {
    const page = parseStrictPositiveInt(query.page) || 1;
    const rawLimit = parseStrictPositiveInt(query.limit) || 20;
    const limit = Math.min(100, Math.max(1, rawLimit));
    const offset = (page - 1) * limit;

    const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
    const canViewAll = isSuper || hasPermission(actor.permissions, 'inspection.view_all');
    const scope = await getActorScopeConstraint(actor, pool);
    const hasExt = await hasSimplificationSchema(pool);

    const conditions: string[] = [];
    const params: unknown[] = [];

    const plantFilter = normalizePlacementPlantFilter(query.plant);
    if (plantFilter) {
        params.push(plantFilter);
        if (hasExt) {
            conditions.push(`b.plant = $${params.length}`);
        } else {
            conditions.push(`EXISTS (SELECT 1 FROM inspection_working_areas a WHERE a.id = b.working_area_id AND upper(a.plant) = $${params.length})`);
        }
    }

    if (isSuper) {
        const requestedStatus = typeof query.status === 'string' ? query.status.trim() : '';
        if (requestedStatus === 'deleted') {
            conditions.push("b.status = 'deleted'");
        } else if (requestedStatus === 'all' || query.include_deleted === 'true') {
            conditions.push("b.status IN ('active', 'deleted')");
        } else {
            conditions.push("b.status = 'active'");
        }
    } else {
        conditions.push("b.status = 'active'");
    }

    if (!canViewAll) {
        params.push(actor.id);
        conditions.push(`b.inspector_user_id = $${params.length}`);
    }

    if (!scope.unrestricted) {
        if (!scope.allowedAreaIds.length) {
            conditions.push('1 = 0');
        } else {
            params.push(scope.allowedAreaIds);
            conditions.push(`b.working_area_id = ANY($${params.length}::int[])`);
        }
    }

    if (query.working_area_id) {
        const areaId = parseStrictPositiveInt(query.working_area_id);
        if (!areaId) fail(400, 'working_area_id tidak valid.');
        if (!scope.unrestricted && !scope.allowedAreaIds.includes(areaId)) {
            fail(403, 'Anda tidak memiliki izin akses untuk area kerja tersebut.');
        }
        params.push(areaId);
        conditions.push(`b.working_area_id = $${params.length}`);
    }

    if (query.shift_id) {
        const shiftId = parseStrictPositiveInt(query.shift_id);
        if (!shiftId) fail(400, 'shift_id tidak valid.');
        params.push(shiftId);
        conditions.push(`b.shift_id = $${params.length}`);
    }

    if (query.inspection_type_id) {
        const typeId = parseStrictPositiveInt(query.inspection_type_id);
        if (!typeId) fail(400, 'inspection_type_id tidak valid.');
        params.push(typeId);
        conditions.push(`b.inspection_type_id = $${params.length}`);
    }

    if (query.from_date) {
        const d = validateIsoDateString(query.from_date);
        if (!d) fail(400, 'from_date harus berformat YYYY-MM-DD.');
        params.push(d);
        conditions.push(`b.working_date >= $${params.length}::date`);
    }

    if (query.to_date) {
        const d = validateIsoDateString(query.to_date);
        if (!d) fail(400, 'to_date harus berformat YYYY-MM-DD.');
        params.push(d);
        conditions.push(`b.working_date <= $${params.length}::date`);
    }

    const inspectorQ = cleanText(query.inspector_q, 100);
    if (inspectorQ) {
        params.push(`%${inspectorQ}%`);
        conditions.push(
            `(b.inspector_name_snapshot ILIKE $${params.length} OR COALESCE(u.username, '') ILIKE $${params.length})`
        );
    }

    const partQ = cleanText(query.part_q, 120);
    if (partQ) {
        params.push(`%${partQ}%`);
        conditions.push(
            `(b.receipt_code ILIKE $${params.length} OR EXISTS (SELECT 1 FROM inspection_lines l WHERE l.batch_id = b.id AND (l.part_number ILIKE $${params.length} OR l.part_name ILIKE $${params.length} OR l.model ILIKE $${params.length})))`
        );
    }

    if (query.has_ng === 'true') {
        conditions.push('EXISTS (SELECT 1 FROM inspection_lines l WHERE l.batch_id = b.id AND l.total_ng > 0)');
    } else if (query.has_ng === 'false') {
        conditions.push(
            'NOT EXISTS (SELECT 1 FROM inspection_lines l WHERE l.batch_id = b.id AND l.total_ng > 0)'
        );
    }

    if (query.pending_approval === 'true') {
        conditions.push(
            "EXISTS (SELECT 1 FROM inspection_edit_requests r WHERE r.batch_id = b.id AND r.status = 'pending')"
        );
    }

    const hasDefectExt = await hasDefectPhotoTroubleSchema(pool);
    if (hasDefectExt) {
        if (query.trouble_filter === 'registered') {
            conditions.push('EXISTS (SELECT 1 FROM trouble_registrations trf WHERE trf.batch_id = b.id)');
        } else if (query.trouble_filter === 'unregistered') {
            conditions.push('NOT EXISTS (SELECT 1 FROM trouble_registrations trf WHERE trf.batch_id = b.id)');
        }
    }

    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await pool.query(
        `SELECT COUNT(*)::int AS total
         FROM inspection_batches b
         LEFT JOIN users u ON u.id = b.inspector_user_id
         ${whereSql}`,
        params
    );
    const total = countRes.rows[0].total as number;

    const hasReplacement = await hasReplacementSchema(pool);
    const hasTempTable = Boolean(
        (
            await pool.query(
                "SELECT to_regclass(quote_ident(current_schema()) || '.inspection_temporary_actions') AS tbl"
            )
        ).rows[0]?.tbl
    );
    const listParams = [...params, limit, offset];
    const rowsRes = await pool.query(
        `SELECT b.id, b.receipt_code, ${hasExt ? "b.plant, b.qgate_name_snapshot AS qgate_name," : "'KIIC'::text AS plant, ''::text AS qgate_name,"}
                ${hasDefectExt ? 'b.client_submitted_at,' : 'NULL::timestamptz AS client_submitted_at,'}
                to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
                b.shift_id, b.shift_name_snapshot AS shift_name,
                b.inspector_user_id, b.inspector_name_snapshot AS inspector_name,
                u.username AS inspector_username,
                b.inspection_type_id, b.inspection_type_name_snapshot AS inspection_type_name,
                b.working_area_id, b.working_area_name_snapshot AS working_area_name,
                b.status, b.delete_reason, b.deleted_at, b.created_at, b.updated_at,
                COALESCE(agg.line_count, 0)::int AS line_count,
                COALESCE(agg.total_ok, 0)::int AS total_ok,
                COALESCE(agg.total_ng, 0)::int AS total_ng,
                COALESCE(agg.total_instant_repair, 0)::int AS total_instant_repair,
                COALESCE(agg.part_summary, '') AS part_summary,
                COALESCE(agg.replacement_count, 0)::int AS replacement_count,
                COALESCE(agg.pending_replacement_count, 0)::int AS pending_replacement_count,
                ${hasExt ? '(SELECT COUNT(*)::int FROM inspection_line_photos p WHERE p.batch_id = b.id)' : '0'} AS photo_count,
                ${hasTempTable ? '(SELECT COUNT(*)::int FROM inspection_temporary_actions ta WHERE ta.batch_id = b.id)' : '0'} AS temp_action_count,
                ${hasDefectExt ? 'tr.id AS trouble_registration_id, tr.status AS trouble_status, tr.severity AS trouble_severity,' : 'NULL::int AS trouble_registration_id, NULL::text AS trouble_status, NULL::text AS trouble_severity,'}
                req.id AS pending_edit_request_id,
                req.created_at AS pending_edit_requested_at
         FROM inspection_batches b
         LEFT JOIN users u ON u.id = b.inspector_user_id
         ${hasDefectExt ? 'LEFT JOIN trouble_registrations tr ON tr.batch_id = b.id' : ''}
         LEFT JOIN LATERAL (
            SELECT COUNT(*)::int AS line_count,
                   COALESCE(SUM(l.total_ok), 0)::int AS total_ok,
                   COALESCE(SUM(l.total_ng), 0)::int AS total_ng,
                   COALESCE(SUM(l.total_instant_repair), 0)::int AS total_instant_repair,
                   string_agg(l.part_number, ', ' ORDER BY l.line_order ASC) AS part_summary,
                   ${hasReplacement ? "COUNT(*) FILTER (WHERE (l.replacement->>'requested') = 'true')::int" : '0'} AS replacement_count,
                   ${hasReplacement ? "COUNT(*) FILTER (WHERE (l.replacement->>'requested') = 'true' AND COALESCE(l.replacement->>'approval_status', 'pending') = 'pending')::int" : '0'} AS pending_replacement_count
            FROM inspection_lines l
            WHERE l.batch_id = b.id
         ) agg ON true
         LEFT JOIN LATERAL (
            SELECT r.id, r.created_at
            FROM inspection_edit_requests r
            WHERE r.batch_id = b.id AND r.status = 'pending'
            ORDER BY r.created_at DESC
            LIMIT 1
         ) req ON true
         ${whereSql}
         ORDER BY b.working_date DESC, b.created_at DESC, b.id DESC
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams
    );

    const canDirect = isSuper || hasPermission(actor.permissions, 'inspection.edit_all');
    const canDelete = hasPermission(actor.permissions, 'inspection.delete');
    const canEditOwn = hasPermission(actor.permissions, 'inspection.edit_own');
    const canRegisterTrouble = isSuper || hasPermission(actor.permissions, 'trouble.manage');
    const canTempAction = isSuper || isNonOperatorActor(actor);

    const items = rowsRes.rows.map((r: Record<string, unknown>) => {
        const createdMs = new Date(r.created_at as string).getTime();
        const within24h = Date.now() - createdMs <= OPERATOR_EDIT_WINDOW_MS;
        const isOwner = r.inspector_user_id === actor.id;
        return {
            ...r,
            total_checked: ((r.total_ok as number) || 0) + ((r.total_ng as number) || 0),
            can_request_edit:
                r.status === 'active' &&
                !canDirect &&
                canEditOwn &&
                isOwner &&
                within24h &&
                !r.pending_edit_request_id,
            can_edit_direct: r.status === 'active' && canDirect,
            can_delete: r.status === 'active' && canDelete,
            can_restore: r.status === 'deleted' && isSuper,
            can_register_trouble: r.status === 'active' && canRegisterTrouble,
            can_temp_action: r.status === 'active' && canTempAction,
        };
    });

    return {
        items,
        pagination: {
            page,
            limit,
            total,
            total_pages: Math.max(1, Math.ceil(total / limit)),
        },
        actor_capabilities: {
            is_super_admin: isSuper,
            can_view_all: canViewAll,
            can_approve: isSuper || hasPermission(actor.permissions, 'inspection.approve'),
            can_delete: canDelete,
            can_edit_all: canDirect,
            can_edit_own: canEditOwn,
            can_register_trouble: canRegisterTrouble,
            can_temp_action: canTempAction,
        },
    };
}

export async function getInspectionDetail(
    actor: AccessUser,
    rawBatchId: unknown,
    pool: Pool = defaultPool
): Promise<InspectionBatchDetail> {
    const batchId = parseStrictPositiveInt(rawBatchId);
    if (!batchId) fail(400, 'ID batch inspeksi tidak valid.');

    const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
    const detail = await loadBatchDetailInternal(batchId, actor, pool, isSuper);
    if (!detail) fail(404, 'Data inspeksi tidak ditemukan.');

    const canViewAll = isSuper || hasPermission(actor.permissions, 'inspection.view_all');
    if (!canViewAll && detail.inspector_user_id !== actor.id) {
        fail(403, 'Anda hanya memiliki akses melihat data inspeksi milik Anda sendiri.');
    }

    if (!isSuper) {
        const allowed = await actorCanAccessAreaId(actor, detail.working_area_id, pool);
        if (!allowed) {
            fail(403, 'Anda tidak memiliki izin akses untuk area kerja pada data ini.');
        }
    }

    return detail;
}

export async function createEditRequest(
    actor: AccessUser,
    rawBatchId: unknown,
    rawBody: unknown,
    pool: Pool = defaultPool,
    photosByLine?: Map<number, UploadedPhotoInput[]>,
    photosByDefect?: Map<string, UploadedPhotoInput[]>
) {
    const batchId = parseStrictPositiveInt(rawBatchId);
    if (!batchId) fail(400, 'ID batch inspeksi tidak valid.');
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        throw new InspectionValidationError('Payload pengajuan edit harus berupa objek JSON.');
    }
    const body = rawBody as Record<string, unknown>;
    const reason = validateReason(body.reason, 'reason', 'Alasan pengajuan edit', 5);
    const operationId = body.operation_id ? validateUuid(body.operation_id, 'operation_id') : null;
    const rawProposed =
        body.proposed_payload && typeof body.proposed_payload === 'object'
            ? body.proposed_payload
            : body;
    const validatedPhotos = await prepareValidatedPhotos(photosByLine);
    const validatedDefectPhotos = await prepareValidatedDefectPhotos(photosByDefect);
    const stagedWrittenPaths: string[] = [];

    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        const batchRes = await db.query(
            'SELECT * FROM inspection_batches WHERE id = $1 FOR UPDATE',
            [batchId]
        );
        if (!batchRes.rowCount) {
            fail(404, 'Data inspeksi tidak ditemukan.');
        }
        const batch = batchRes.rows[0];
        if (batch.status !== 'active') {
            fail(409, 'Data inspeksi berstatus terhapus dan tidak dapat diubah.');
        }

        const isSuper = await isSystemSuperAdmin(actor.role_id, db);
        const canEditAll = isSuper || hasPermission(actor.permissions, 'inspection.edit_all');
        if (!canEditAll && batch.inspector_user_id !== actor.id) {
            fail(403, 'Anda hanya dapat mengajukan perubahan untuk inspeksi milik Anda sendiri.');
        }

        if (!isSuper) {
            const areaAllowed = await actorCanAccessAreaId(actor, batch.working_area_id, db);
            if (!areaAllowed) {
                fail(403, 'Anda tidak memiliki izin akses untuk area kerja pada data ini.');
            }
            if (!canEditAll) {
                const ageMs = Date.now() - new Date(batch.created_at).getTime();
                if (ageMs > OPERATOR_EDIT_WINDOW_MS) {
                    fail(
                        403,
                        'Batas waktu pengajuan edit Operator (24 jam) telah berakhir. Hubungi Supervisor untuk koreksi data.'
                    );
                }
            }
        }

        if (operationId) {
            const existingOpRes = await db.query(
                `SELECT id, batch_id, status, reason, created_at
                 FROM inspection_edit_requests
                 WHERE requested_by = $1 AND operation_id = $2::uuid`,
                [actor.id, operationId]
            );
            if (existingOpRes.rowCount) {
                const existingReq = existingOpRes.rows[0];
                if (existingReq.batch_id !== batchId) {
                    fail(409, 'operation_id sudah digunakan pada batch inspeksi lain.');
                }
                await db.query('ROLLBACK');
                return { idempotent_replay: true, edit_request: existingReq };
            }
        }

        const pendingRes = await db.query(
            "SELECT id FROM inspection_edit_requests WHERE batch_id = $1 AND status = 'pending'",
            [batchId]
        );
        if (pendingRes.rowCount) {
            fail(409, 'Sudah ada pengajuan perubahan yang menunggu persetujuan Supervisor untuk batch ini.');
        }

        const validated = await validateAndResolveInspectionPayload(actor, rawProposed, db, {
            enforceAreaScope: true,
            uploadedPhotoCountsByLine: countMapFromValidatedPhotos(validatedPhotos),
            uploadedPhotoCountsByDefect: countMapFromDefectPhotos(validatedDefectPhotos),
        });
        const pendingDir = path.join(UPLOAD_DIR, 'inspection-photos', 'pending', String(batchId));
        for (let idx = 0; idx < validated.lines.length; idx++) {
            const files = validatedPhotos.get(idx) || [];
            if (files.length) {
                await fs.promises.mkdir(pendingDir, { recursive: true });
                for (const file of files) {
                    const filename = `${randomUUID()}.${file.ext}`;
                    const destAbs = path.join(pendingDir, filename);
                    stagedWrittenPaths.push(destAbs);
                    await fs.promises.writeFile(destAbs, file.buffer);
                    validated.lines[idx].staged_photos.push({
                        staged_rel_path: path.relative(UPLOAD_DIR, destAbs),
                        original_name: file.original_name,
                        mime_type: file.mime_type,
                        file_size: file.file_size,
                    });
                }
            }
            for (let dIdx = 0; dIdx < validated.lines[idx].defects.length; dIdx++) {
                const dFiles = validatedDefectPhotos.get(`${idx}:${dIdx}`) || [];
                if (!dFiles.length) continue;
                await fs.promises.mkdir(pendingDir, { recursive: true });
                for (const file of dFiles) {
                    const filename = `${randomUUID()}.${file.ext}`;
                    const destAbs = path.join(pendingDir, filename);
                    stagedWrittenPaths.push(destAbs);
                    await fs.promises.writeFile(destAbs, file.buffer);
                    validated.lines[idx].defects[dIdx].staged_photos.push({
                        staged_rel_path: path.relative(UPLOAD_DIR, destAbs),
                        original_name: file.original_name,
                        mime_type: file.mime_type,
                        file_size: file.file_size,
                    });
                }
            }
        }

        const beforeSnap = await fetchBatchSnapshotForAudit(batchId, db);
        const storedProposed = toNormalizedInputPayload(validated);

        const insRes = await db.query(
            `INSERT INTO inspection_edit_requests (
                batch_id, operation_id, requested_by, reason, before_snapshot, proposed_payload, status
             ) VALUES ($1, $2::uuid, $3, $4, $5::jsonb, $6::jsonb, 'pending')
             RETURNING id, batch_id, requested_by, status, reason, before_snapshot, proposed_payload, created_at`,
            [
                batchId,
                operationId,
                actor.id,
                reason,
                JSON.stringify(beforeSnap),
                JSON.stringify(storedProposed),
            ]
        );

        const reqRow = insRes.rows[0];
        await audit(
            db,
            actor.id,
            'inspection.edit_request.create',
            'inspection_edit_request',
            reqRow.id,
            null,
            { batch_id: batchId, receipt_code: batch.receipt_code, reason },
            validated.plant
        );
        await db.query('COMMIT');
        return { idempotent_replay: false, edit_request: reqRow };
    } catch (error) {
        try {
            await db.query('ROLLBACK');
        } catch {
            // ignore rollback error
        }
        await unlinkFilesQuietly(stagedWrittenPaths);
        throw error;
    } finally {
        db.release();
    }
}

export async function listEditRequests(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool = defaultPool
) {
    const page = parseStrictPositiveInt(query.page) || 1;
    const rawLimit = parseStrictPositiveInt(query.limit) || 20;
    const limit = Math.min(100, Math.max(1, rawLimit));
    const offset = (page - 1) * limit;

    const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
    const canApprove = isSuper || hasPermission(actor.permissions, 'inspection.approve');
    const canViewAll = isSuper || canApprove || hasPermission(actor.permissions, 'inspection.view_all');
    const scope = await getActorScopeConstraint(actor, pool);
    const hasExt = await hasSimplificationSchema(pool);

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!isSuper) {
        conditions.push("b.status = 'active'");
    }

    const plantFilter = normalizePlacementPlantFilter(query.plant);
    if (plantFilter) {
        params.push(plantFilter);
        if (hasExt) {
            conditions.push(`b.plant = $${params.length}`);
        } else {
            conditions.push(`EXISTS (SELECT 1 FROM inspection_working_areas a WHERE a.id = b.working_area_id AND upper(a.plant) = $${params.length})`);
        }
    }

    if (!canViewAll) {
        params.push(actor.id);
        conditions.push(`r.requested_by = $${params.length}`);
    }

    if (!scope.unrestricted) {
        if (!scope.allowedAreaIds.length) {
            conditions.push('1 = 0');
        } else {
            params.push(scope.allowedAreaIds);
            conditions.push(`b.working_area_id = ANY($${params.length}::int[])`);
        }
    }

    const status = typeof query.status === 'string' ? query.status.trim() : 'pending';
    if (['pending', 'approved', 'rejected', 'cancelled'].includes(status)) {
        params.push(status);
        conditions.push(`r.status = $${params.length}`);
    } else if (status !== 'all') {
        conditions.push("r.status = 'pending'");
    }

    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await pool.query(
        `SELECT COUNT(*)::int AS total
         FROM inspection_edit_requests r
         JOIN inspection_batches b ON b.id = r.batch_id
         ${whereSql}`,
        params
    );
    const total = countRes.rows[0].total as number;

    const listParams = [...params, limit, offset];
    const rowsRes = await pool.query(
        `SELECT r.id, r.batch_id, b.receipt_code,
                ${hasExt ? 'b.plant AS batch_plant,' : "'KIIC'::text AS batch_plant,"}
                to_char(b.working_date, 'YYYY-MM-DD') AS batch_working_date,
                b.working_area_name_snapshot AS batch_working_area_name,
                b.inspector_name_snapshot AS batch_inspector_name,
                b.status AS batch_status,
                r.requested_by, ru.name AS requester_name, ru.username AS requester_username,
                r.status, r.reason, r.before_snapshot, r.proposed_payload,
                r.reviewed_by, vu.name AS reviewer_name, r.review_note, r.reviewed_at, r.created_at
         FROM inspection_edit_requests r
         JOIN inspection_batches b ON b.id = r.batch_id
         JOIN users ru ON ru.id = r.requested_by
         LEFT JOIN users vu ON vu.id = r.reviewed_by
         ${whereSql}
         ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC, r.id DESC
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams
    );

    const items = rowsRes.rows.map((row: Record<string, unknown>) => ({
        ...row,
        can_review:
            row.status === 'pending' &&
            row.batch_status === 'active' &&
            canApprove &&
            (isSuper || row.requested_by !== actor.id),
        self_approval_blocked: !isSuper && row.requested_by === actor.id,
    }));

    return {
        items,
        pagination: {
            page,
            limit,
            total,
            total_pages: Math.max(1, Math.ceil(total / limit)),
        },
    };
}

export async function approveEditRequest(
    actor: AccessUser,
    rawReqId: unknown,
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    const reqId = parseStrictPositiveInt(rawReqId);
    if (!reqId) fail(400, 'ID pengajuan perubahan tidak valid.');
    const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
    const reviewNote = cleanText(body.review_note, 500);
    return runWithDeadlockRetry(async () => {
        const writtenPaths: string[] = [];
        const filesToDeleteAfterCommit: string[] = [];
        const db = await pool.connect();
        try {
            await db.query('BEGIN');
            // Canonical parent-first lock order: resolve batch_id without lock, then lock inspection_batches BEFORE inspection_edit_requests
            const reqLookup = await db.query(
                'SELECT id, batch_id FROM inspection_edit_requests WHERE id = $1',
                [reqId]
            );
            if (!reqLookup.rowCount) {
                fail(404, 'Pengajuan perubahan tidak ditemukan.');
            }
            const targetBatchId = reqLookup.rows[0].batch_id as number;

            const batchRes = await db.query(
                'SELECT * FROM inspection_batches WHERE id = $1 FOR UPDATE',
                [targetBatchId]
            );
            if (!batchRes.rowCount) {
                fail(404, 'Batch inspeksi tidak ditemukan.');
            }
            const batch = batchRes.rows[0];

            const reqRes = await db.query(
                'SELECT * FROM inspection_edit_requests WHERE id = $1 FOR UPDATE',
                [reqId]
            );
            if (!reqRes.rowCount) {
                fail(404, 'Pengajuan perubahan tidak ditemukan.');
            }
            const reqRow = reqRes.rows[0];
            if (reqRow.status !== 'pending') {
                fail(409, 'Pengajuan perubahan ini sudah diproses sebelumnya.');
            }
            if (batch.status !== 'active') {
                fail(409, 'Data inspeksi sudah berstatus terhapus dan tidak dapat diperbarui.');
            }

            const isSuper = await isSystemSuperAdmin(actor.role_id, db);
            if (!isSuper && reqRow.requested_by === actor.id) {
                fail(403, 'Pemohon tidak diperbolehkan menyetujui pengajuan perubahan milik sendiri.');
            }

            if (!isSuper) {
                const currentAreaOk = await actorCanAccessAreaId(actor, batch.working_area_id, db);
                if (!currentAreaOk) {
                    fail(403, 'Anda tidak memiliki izin akses untuk area kerja pada data ini.');
                }
            }

            const validated = await validateAndResolveInspectionPayload(actor, reqRow.proposed_payload, db, {
                enforceAreaScope: !isSuper,
                allowReplacementByReviewer: true,
            });

            const beforeBatch = await fetchBatchSnapshotForAudit(batch.id, db);
            await applyValidatedPayloadToBatch(batch.id, validated, db, {
                actorId: reqRow.requested_by || actor.id,
                replacementMode: 'approve_edit',
                reviewer: actor,
                reviewNote: reviewNote || null,
                writtenPaths,
                filesToDeleteAfterCommit,
            });
            const afterBatch = await fetchBatchSnapshotForAudit(batch.id, db);

            await db.query(
                `UPDATE inspection_edit_requests
                 SET status = 'approved',
                     reviewed_by = $1,
                     review_note = $2,
                     reviewed_at = now(),
                     updated_at = now()
                 WHERE id = $3`,
                [actor.id, reviewNote || null, reqId]
            );

            await audit(
                db,
                actor.id,
                'inspection.edit_request.approve',
                'inspection_batch',
                batch.id,
                {
                    request_id: reqId,
                    requested_by: reqRow.requested_by,
                    reason: reqRow.reason,
                    batch: beforeBatch,
                },
                {
                    request_id: reqId,
                    reviewed_by: actor.id,
                    review_note: reviewNote || null,
                    batch: afterBatch,
                },
                validated.plant
            );

            const updatedDetail = await loadBatchDetailInternal(batch.id, actor, db, isSuper);
            await db.query('COMMIT');
            invalidateReoccurrenceAlertsCache();
            await unlinkFilesQuietly(filesToDeleteAfterCommit);
            return { approved: true, request_id: reqId, batch: updatedDetail };
        } catch (error) {
            try {
                await db.query('ROLLBACK');
            } catch {
                // ignore rollback error
            }
            await unlinkFilesQuietly(writtenPaths);
            throw error;
        } finally {
            db.release();
        }
    }, { label: 'approveEditRequest' });
}

export async function rejectEditRequest(
    actor: AccessUser,
    rawReqId: unknown,
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    const reqId = parseStrictPositiveInt(rawReqId);
    if (!reqId) fail(400, 'ID pengajuan perubahan tidak valid.');
    const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
    const reviewNote = validateReason(body.review_note, 'review_note', 'Catatan penolakan', 5);
    return runWithDeadlockRetry(async () => {
        let stagedToClean: string[];
        const db = await pool.connect();
        try {
            await db.query('BEGIN');
            // Canonical parent-first lock order: inspection_batches BEFORE inspection_edit_requests
            const reqLookup = await db.query(
                'SELECT id, batch_id FROM inspection_edit_requests WHERE id = $1',
                [reqId]
            );
            if (!reqLookup.rowCount) {
                fail(404, 'Pengajuan perubahan tidak ditemukan.');
            }
            const targetBatchId = reqLookup.rows[0].batch_id as number;

            const batchRes = await db.query(
                'SELECT * FROM inspection_batches WHERE id = $1 FOR UPDATE',
                [targetBatchId]
            );
            if (!batchRes.rowCount) {
                fail(404, 'Batch inspeksi tidak ditemukan.');
            }
            const batch = batchRes.rows[0];

            const reqRes = await db.query(
                'SELECT * FROM inspection_edit_requests WHERE id = $1 FOR UPDATE',
                [reqId]
            );
            if (!reqRes.rowCount) {
                fail(404, 'Pengajuan perubahan tidak ditemukan.');
            }
            const reqRow = reqRes.rows[0];
            if (reqRow.status !== 'pending') {
                fail(409, 'Pengajuan perubahan ini sudah diproses sebelumnya.');
            }
            const isSuper = await isSystemSuperAdmin(actor.role_id, db);
            if (!isSuper && reqRow.requested_by === actor.id) {
                fail(403, 'Pemohon tidak diperbolehkan memproses pengajuan perubahan milik sendiri.');
            }
            if (!isSuper) {
                const areaAllowed = await actorCanAccessAreaId(actor, batch.working_area_id, db);
                if (!areaAllowed) {
                    fail(403, 'Anda tidak memiliki izin akses untuk area kerja pada data ini.');
                }
            }

            stagedToClean = collectStagedPhotoPaths(reqRow.proposed_payload);

            await db.query(
                `UPDATE inspection_edit_requests
                 SET status = 'rejected',
                     reviewed_by = $1,
                     review_note = $2,
                     reviewed_at = now(),
                     updated_at = now()
                 WHERE id = $3`,
                [actor.id, reviewNote, reqId]
            );

            await audit(
                db,
                actor.id,
                'inspection.edit_request.reject',
                'inspection_edit_request',
                reqId,
                { batch_id: batch.id, status: 'pending', reason: reqRow.reason },
                { batch_id: batch.id, status: 'rejected', review_note: reviewNote },
                normalizePlacementPlantFilter(batch.plant) || null
            );
            await db.query('COMMIT');
            await unlinkFilesQuietly(stagedToClean);
            return { rejected: true, request_id: reqId, batch_id: batch.id, review_note: reviewNote };
        } catch (error) {
            try {
                await db.query('ROLLBACK');
            } catch {
                // ignore rollback error
            }
            throw error;
        } finally {
            db.release();
        }
    }, { label: 'rejectEditRequest' });
}

export async function updateInspectionDirect(
    actor: AccessUser,
    rawBatchId: unknown,
    rawBody: unknown,
    pool: Pool = defaultPool,
    photosByLine?: Map<number, UploadedPhotoInput[]>,
    photosByDefect?: Map<string, UploadedPhotoInput[]>
) {
    const batchId = parseStrictPositiveInt(rawBatchId);
    if (!batchId) fail(400, 'ID batch inspeksi tidak valid.');
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        throw new InspectionValidationError('Payload edit inspeksi harus berupa objek JSON.');
    }
    const body = rawBody as Record<string, unknown>;
    const editNote = cleanText(body.reason || body.notes, 500);
    const validatedPhotos = await prepareValidatedPhotos(photosByLine);
    const validatedDefectPhotos = await prepareValidatedDefectPhotos(photosByDefect);
    const writtenPaths: string[] = [];
    const filesToDeleteAfterCommit: string[] = [];

    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        const batchRes = await db.query(
            'SELECT * FROM inspection_batches WHERE id = $1 FOR UPDATE',
            [batchId]
        );
        if (!batchRes.rowCount) {
            fail(404, 'Data inspeksi tidak ditemukan.');
        }
        const batch = batchRes.rows[0];
        if (batch.status !== 'active') {
            fail(409, 'Data inspeksi berstatus terhapus dan tidak dapat diedit.');
        }

        const isSuper = await isSystemSuperAdmin(actor.role_id, db);
        if (!isSuper) {
            const currentAreaOk = await actorCanAccessAreaId(actor, batch.working_area_id, db);
            if (!currentAreaOk) {
                fail(403, 'Anda tidak memiliki izin akses untuk area kerja pada data ini.');
            }
        }

        const validated = await validateAndResolveInspectionPayload(actor, body, db, {
            enforceAreaScope: !isSuper,
            allowReplacementByReviewer: true,
            uploadedPhotoCountsByLine: countMapFromValidatedPhotos(validatedPhotos),
            uploadedPhotoCountsByDefect: countMapFromDefectPhotos(validatedDefectPhotos),
        });
        const beforeBatch = await fetchBatchSnapshotForAudit(batchId, db);
        await applyValidatedPayloadToBatch(batchId, validated, db, {
            actorId: actor.id,
            replacementMode: 'direct_edit',
            reviewer: actor,
            reviewNote: editNote || null,
            newPhotosByLine: validatedPhotos,
            newPhotosByDefect: validatedDefectPhotos,
            writtenPaths,
            filesToDeleteAfterCommit,
        });

        const cancelledRes = await db.query(
            `UPDATE inspection_edit_requests
             SET status = 'cancelled',
                 reviewed_by = $1,
                 review_note = 'Dibatalkan otomatis karena data diubah langsung oleh Supervisor/Admin.',
                 reviewed_at = now(),
                 updated_at = now()
             WHERE batch_id = $2 AND status = 'pending'
             RETURNING proposed_payload`,
            [actor.id, batchId]
        );
        for (const r of cancelledRes.rows) {
            filesToDeleteAfterCommit.push(...collectStagedPhotoPaths(r.proposed_payload));
        }

        const afterBatch = await fetchBatchSnapshotForAudit(batchId, db);
        await audit(
            db,
            actor.id,
            'inspection.update_direct',
            'inspection_batch',
            batchId,
            beforeBatch,
            { edit_note: editNote || null, batch: afterBatch },
            validated.plant
        );

        const updatedDetail = await loadBatchDetailInternal(batchId, actor, db, isSuper);
        await db.query('COMMIT');
        invalidateReoccurrenceAlertsCache();
        await unlinkFilesQuietly(filesToDeleteAfterCommit);
        return { updated: true, batch: updatedDetail };
    } catch (error) {
        try {
            await db.query('ROLLBACK');
        } catch {
            // ignore rollback error
        }
        await unlinkFilesQuietly(writtenPaths);
        throw error;
    } finally {
        db.release();
    }
}

export async function softDeleteInspection(
    actor: AccessUser,
    rawBatchId: unknown,
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    const batchId = parseStrictPositiveInt(rawBatchId);
    if (!batchId) fail(400, 'ID batch inspeksi tidak valid.');
    const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
    const reason = validateReason(body.reason, 'reason', 'Alasan penghapusan', 5);
    const stagedToClean: string[] = [];

    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        const batchRes = await db.query(
            'SELECT * FROM inspection_batches WHERE id = $1 FOR UPDATE',
            [batchId]
        );
        if (!batchRes.rowCount) {
            fail(404, 'Data inspeksi tidak ditemukan.');
        }
        const batch = batchRes.rows[0];
        if (batch.status === 'deleted') {
            fail(409, 'Data inspeksi ini sudah berstatus terhapus.');
        }

        const isSuper = await isSystemSuperAdmin(actor.role_id, db);
        if (!isSuper) {
            const areaAllowed = await actorCanAccessAreaId(actor, batch.working_area_id, db);
            if (!areaAllowed) {
                fail(403, 'Anda tidak memiliki izin akses menghapus data pada area kerja tersebut.');
            }
        }

        const beforeSnap = await fetchBatchSnapshotForAudit(batchId, db);
        await db.query(
            `UPDATE inspection_batches
             SET status = 'deleted',
                 delete_reason = $1,
                 deleted_at = now(),
                 deleted_by = $2,
                 updated_at = now()
             WHERE id = $3`,
            [reason, actor.id, batchId]
        );

        const cancelledRes = await db.query(
            `UPDATE inspection_edit_requests
             SET status = 'cancelled',
                 reviewed_by = $1,
                 review_note = 'Dibatalkan otomatis karena batch inspeksi dihapus.',
                 reviewed_at = now(),
                 updated_at = now()
             WHERE batch_id = $2 AND status = 'pending'
             RETURNING proposed_payload`,
            [actor.id, batchId]
        );
        for (const r of cancelledRes.rows) {
            stagedToClean.push(...collectStagedPhotoPaths(r.proposed_payload));
        }

        await audit(
            db,
            actor.id,
            'inspection.delete',
            'inspection_batch',
            batchId,
            beforeSnap,
            { status: 'deleted', deleted_by: actor.id, delete_reason: reason },
            normalizePlacementPlantFilter(batch.plant) || null
        );
        await db.query('COMMIT');
        invalidateReoccurrenceAlertsCache();
        await unlinkFilesQuietly(stagedToClean);
        return { deleted: true, batch_id: batchId, delete_reason: reason };
    } catch (error) {
        try {
            await db.query('ROLLBACK');
        } catch {
            // ignore rollback error
        }
        throw error;
    } finally {
        db.release();
    }
}

export async function restoreInspection(
    actor: AccessUser,
    rawBatchId: unknown,
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    const batchId = parseStrictPositiveInt(rawBatchId);
    if (!batchId) fail(400, 'ID batch inspeksi tidak valid.');
    const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
    const restoreNote = cleanText(body.reason, 500);

    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        const isSuper = await isSystemSuperAdmin(actor.role_id, db);
        if (!isSuper) {
            fail(403, 'Hanya Super Admin yang berhak memulihkan data inspeksi terhapus.');
        }

        const batchRes = await db.query(
            'SELECT * FROM inspection_batches WHERE id = $1 FOR UPDATE',
            [batchId]
        );
        if (!batchRes.rowCount) {
            fail(404, 'Data inspeksi tidak ditemukan.');
        }
        const batch = batchRes.rows[0];
        if (batch.status === 'active') {
            fail(409, 'Data inspeksi masih berstatus aktif.');
        }

        const beforeSnap = await fetchBatchSnapshotForAudit(batchId, db);
        await db.query(
            `UPDATE inspection_batches
             SET status = 'active',
                 delete_reason = NULL,
                 deleted_at = NULL,
                 deleted_by = NULL,
                 updated_at = now()
             WHERE id = $1`,
            [batchId]
        );
        const afterSnap = await fetchBatchSnapshotForAudit(batchId, db);
        await audit(
            db,
            actor.id,
            'inspection.restore',
            'inspection_batch',
            batchId,
            beforeSnap,
            { restore_note: restoreNote || null, batch: afterSnap },
            normalizePlacementPlantFilter(batch.plant) || null
        );

        const detail = await loadBatchDetailInternal(batchId, actor, db, isSuper);
        await db.query('COMMIT');
        invalidateReoccurrenceAlertsCache();
        return { restored: true, batch: detail };
    } catch (error) {
        try {
            await db.query('ROLLBACK');
        } catch {
            // ignore rollback error
        }
        throw error;
    } finally {
        db.release();
    }
}

export async function getSupervisorNotifications(
    actor: AccessUser,
    query: Record<string, unknown> = {},
    pool: Pool = defaultPool
) {
    const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
    const nonOperator = isSuper || isNonOperatorActor(actor);
    const canApprove =
        isSuper ||
        hasPermission(actor.permissions, 'inspection.approve') ||
        hasPermission(actor.permissions, 'inspection.edit_all');
    if (!canApprove && !nonOperator) {
        return {
            enabled: false,
            pending_count: 0,
            reoccurrence_count: 0,
            replacement_count: 0,
            total_badge_count: 0,
            items: [],
            reoccurrence_items: [],
            replacement_items: [],
        };
    }

    const reoccPromise = nonOperator
        ? getReoccurrenceAlerts(actor, query, pool).catch(() => ({
              enabled: true,
              count: 0,
              working_date: '',
              items: [],
          }))
        : Promise.resolve({ enabled: false, count: 0, working_date: '', items: [] });

    let pendingCount = 0;
    let editItems: unknown[] = [];
    let replacementCount = 0;
    let replacementItems: unknown[] = [];

    if (canApprove || nonOperator) {
        const scope = await getActorScopeConstraint(actor, pool);
        if (scope.unrestricted || scope.allowedAreaIds.length) {
            const hasExt = await hasSimplificationSchema(pool);
            const hasReplacement = await hasReplacementSchema(pool);
            if (canApprove) {
            const conditions: string[] = ["r.status = 'pending'", "b.status = 'active'"];
            const params: unknown[] = [];

            if (!scope.unrestricted) {
                params.push(scope.allowedAreaIds);
                conditions.push(`b.working_area_id = ANY($${params.length}::int[])`);
            }
            const plantFilter = normalizePlacementPlantFilter(query.plant);
            if (plantFilter) {
                params.push(plantFilter);
                if (hasExt) {
                    conditions.push(`b.plant = $${params.length}`);
                } else {
                    conditions.push(
                        `EXISTS (SELECT 1 FROM inspection_working_areas a WHERE a.id = b.working_area_id AND upper(a.plant) = $${params.length})`
                    );
                }
            }

            const whereSql = `WHERE ${conditions.join(' AND ')}`;
            const [countRes, itemsRes] = await Promise.all([
                pool.query(
                    `SELECT COUNT(*)::int AS total
                     FROM inspection_edit_requests r
                     JOIN inspection_batches b ON b.id = r.batch_id
                     ${whereSql}`,
                    params
                ),
                pool.query(
                    `SELECT r.id, r.batch_id, b.receipt_code,
                            ${hasExt ? 'b.plant,' : "'KIIC'::text AS plant,"}
                            to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
                            b.working_area_name_snapshot AS working_area_name,
                            ru.name AS requester_name,
                            r.reason,
                            r.created_at
                     FROM inspection_edit_requests r
                     JOIN inspection_batches b ON b.id = r.batch_id
                     JOIN users ru ON ru.id = r.requested_by
                     ${whereSql}
                     ORDER BY r.created_at DESC, r.id DESC
                     LIMIT 10`,
                    params
                ),
            ]);
            pendingCount = countRes.rows[0]?.total || 0;
            editItems = itemsRes.rows;
            }
            if (hasReplacement) {
                const repConds: string[] = [
                    "b.status = 'active'",
                    "(l.replacement->>'requested') = 'true'",
                    "COALESCE(l.replacement->>'approval_status', 'pending') = 'pending'",
                ];
                const repParams: unknown[] = [];
                // All non-operator roles (Super Admin, Admin QC, Supervisor, Leader, etc.) must receive
                // Form C replacement notifications across all areas/vendors without being hidden by internal area scopes.
                if (!nonOperator && !scope.unrestricted) {
                    repParams.push(scope.allowedAreaIds);
                    repConds.push(`b.working_area_id = ANY($${repParams.length}::int[])`);
                }
                const plantFilter = normalizePlacementPlantFilter(query.plant);
                if (plantFilter) {
                    repParams.push(plantFilter);
                    if (hasExt) {
                        repConds.push(`b.plant = $${repParams.length}`);
                    } else {
                        repConds.push(
                            `EXISTS (SELECT 1 FROM inspection_working_areas a WHERE a.id = b.working_area_id AND upper(a.plant) = $${repParams.length})`
                        );
                    }
                }
                const repWhere = `WHERE ${repConds.join(' AND ')}`;
                const [repCountRes, repItemsRes] = await Promise.all([
                    pool.query(
                        `SELECT COUNT(*)::int AS total
                         FROM inspection_lines l
                         JOIN inspection_batches b ON b.id = l.batch_id
                         ${repWhere}`,
                        repParams
                    ),
                    pool.query(
                        `SELECT l.id AS line_id, b.id AS batch_id, b.receipt_code,
                                ${hasExt ? 'b.plant,' : "'KIIC'::text AS plant,"}
                                to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
                                b.working_area_name_snapshot AS working_area_name,
                                b.inspector_name_snapshot AS inspector_name,
                                l.part_number, l.part_name,
                                l.total_ng, l.total_instant_repair,
                                l.replacement,
                                b.created_at
                         FROM inspection_lines l
                         JOIN inspection_batches b ON b.id = l.batch_id
                         ${repWhere}
                         ORDER BY b.created_at DESC, l.id DESC
                         LIMIT 10`,
                        repParams
                    ),
                ]);
                replacementCount = repCountRes.rows[0]?.total || 0;
                replacementItems = repItemsRes.rows.map((row: Record<string, unknown>) => {
                    const rep = normalizeStoredReplacement(row.replacement, Number(row.total_ng) || 0);
                    return {
                        line_id: row.line_id,
                        batch_id: row.batch_id,
                        receipt_code: row.receipt_code,
                        plant: row.plant,
                        working_date: row.working_date,
                        working_area_name: row.working_area_name,
                        inspector_name: row.inspector_name,
                        part_number: row.part_number,
                        part_name: row.part_name,
                        total_ng: row.total_ng,
                        total_instant_repair: row.total_instant_repair,
                        replacement_qty: rep?.qty ?? (Number(row.total_ng) || 1),
                        decision: rep?.decision ?? 'yes',
                        specific_ng_part: rep?.specific_ng_part ?? null,
                        items: rep?.items ?? [],
                        types: rep?.types ?? [],
                        created_at: row.created_at,
                    };
                });
            }
        }
    }

    const reocc = await reoccPromise;

    return {
        enabled: true,
        can_approve: canApprove,
        pending_count: pendingCount,
        reoccurrence_count: reocc.count,
        replacement_count: replacementCount,
        reoccurrence_working_date: reocc.working_date,
        total_badge_count: pendingCount + reocc.count + replacementCount,
        items: editItems,
        reoccurrence_items: reocc.items,
        replacement_items: replacementItems,
    };
}

export async function listReplacementRequests(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool = defaultPool
) {
    const page = parseStrictPositiveInt(query.page) || 1;
    const rawLimit = parseStrictPositiveInt(query.limit) || 20;
    const limit = Math.min(100, Math.max(1, rawLimit));
    const offset = (page - 1) * limit;

    const hasReplacement = await hasReplacementSchema(pool);
    if (!hasReplacement) {
        return {
            items: [],
            pending_total: 0,
            pagination: { page, limit, total: 0, total_pages: 1 },
        };
    }

    const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
    const nonOperator = isSuper || isNonOperatorActor(actor);
    const canApprove = isSuper || hasPermission(actor.permissions, 'inspection.approve');
    const canViewAll = isSuper || nonOperator || canApprove || hasPermission(actor.permissions, 'inspection.view_all');
    const scope = await getActorScopeConstraint(actor, pool);
    const hasExt = await hasSimplificationSchema(pool);

    const baseConds: string[] = ["(l.replacement->>'requested') = 'true'"];
    const baseParams: unknown[] = [];

    if (!isSuper) {
        baseConds.push("b.status = 'active'");
    }
    const plantFilter = normalizePlacementPlantFilter(query.plant);
    if (plantFilter) {
        baseParams.push(plantFilter);
        if (hasExt) {
            baseConds.push(`b.plant = $${baseParams.length}`);
        } else {
            baseConds.push(
                `EXISTS (SELECT 1 FROM inspection_working_areas a WHERE a.id = b.working_area_id AND upper(a.plant) = $${baseParams.length})`
            );
        }
    }
    if (query.batch_id) {
        const bId = parseStrictPositiveInt(query.batch_id);
        if (bId) {
            baseParams.push(bId);
            baseConds.push(`b.id = $${baseParams.length}`);
        }
    }
    if (!canViewAll) {
        baseParams.push(actor.id);
        baseConds.push(`b.inspector_user_id = $${baseParams.length}`);
    }
    if (!nonOperator && !scope.unrestricted) {
        if (!scope.allowedAreaIds.length) {
            baseConds.push('1 = 0');
        } else {
            baseParams.push(scope.allowedAreaIds);
            baseConds.push(`b.working_area_id = ANY($${baseParams.length}::int[])`);
        }
    }

    const pendingConds = [
        ...baseConds,
        "b.status = 'active'",
        "COALESCE(l.replacement->>'approval_status', 'pending') = 'pending'",
    ];

    const status = typeof query.status === 'string' ? query.status.trim() : 'pending';
    const filterConds = [...baseConds];
    const filterParams = [...baseParams];
    if (status === 'pending') {
        filterConds.push("COALESCE(l.replacement->>'approval_status', 'pending') = 'pending'");
    } else if (status === 'approved' || status === 'rejected') {
        filterParams.push(status);
        filterConds.push(`COALESCE(l.replacement->>'approval_status', 'pending') = $${filterParams.length}`);
    }

    const deliveryStatusFilter =
        typeof query.delivery_status === 'string' ? query.delivery_status.trim() : '';
    if (deliveryStatusFilter === 'not_shipped') {
        filterConds.push("COALESCE(l.replacement->>'delivery_status', 'not_shipped') <> 'shipped'");
    } else if (deliveryStatusFilter === 'shipped') {
        filterConds.push("COALESCE(l.replacement->>'delivery_status', 'not_shipped') = 'shipped'");
    }

    const whereSql = `WHERE ${filterConds.join(' AND ')}`;
    const pendingWhereSql = `WHERE ${pendingConds.join(' AND ')}`;

    const [countRes, pendingCountRes] = await Promise.all([
        pool.query(
            `SELECT COUNT(*)::int AS total
             FROM inspection_lines l
             JOIN inspection_batches b ON b.id = l.batch_id
             ${whereSql}`,
            filterParams
        ),
        pool.query(
            `SELECT COUNT(*)::int AS total
             FROM inspection_lines l
             JOIN inspection_batches b ON b.id = l.batch_id
             ${pendingWhereSql}`,
            baseParams
        ),
    ]);

    const total = countRes.rows[0]?.total || 0;
    const pendingTotal = pendingCountRes.rows[0]?.total || 0;

    const listParams = [...filterParams, limit, offset];
    const rowsRes = await pool.query(
        `SELECT l.id AS line_id, l.line_order, b.id AS batch_id, b.receipt_code,
                ${hasExt ? 'b.plant,' : "'KIIC'::text AS plant,"}
                to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
                b.shift_name_snapshot AS shift_name,
                b.working_area_id, b.working_area_name_snapshot AS working_area_name,
                b.inspector_user_id, b.inspector_name_snapshot AS inspector_name,
                b.status AS batch_status,
                l.part_number, l.part_name, l.model,
                l.total_ok, l.total_ng, l.total_instant_repair,
                l.replacement, l.remarks,
                b.created_at, b.updated_at
         FROM inspection_lines l
         JOIN inspection_batches b ON b.id = l.batch_id
         ${whereSql}
         ORDER BY CASE WHEN COALESCE(l.replacement->>'approval_status', 'pending') = 'pending' THEN 0 ELSE 1 END,
                  b.created_at DESC, l.id DESC
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams
    );

    const canDirect = isSuper || hasPermission(actor.permissions, 'inspection.edit_all');
    const canEditOwn = hasPermission(actor.permissions, 'inspection.edit_own');

    const items = rowsRes.rows.map((row: Record<string, unknown>) => {
        const rep = normalizeStoredReplacement(row.replacement, Number(row.total_ng) || 0)!;
        const createdMs = new Date(row.created_at as string).getTime();
        const within24h = Date.now() - createdMs <= OPERATOR_EDIT_WINDOW_MS;
        const isOwner = row.inspector_user_id === actor.id;
        return {
            line_id: row.line_id,
            line_order: row.line_order,
            batch_id: row.batch_id,
            receipt_code: row.receipt_code,
            plant: row.plant,
            working_date: row.working_date,
            shift_name: row.shift_name,
            working_area_id: row.working_area_id,
            working_area_name: row.working_area_name,
            inspector_user_id: row.inspector_user_id,
            inspector_name: row.inspector_name,
            batch_status: row.batch_status,
            part_number: row.part_number,
            part_name: row.part_name,
            model: row.model,
            total_ok: row.total_ok,
            total_ng: row.total_ng,
            total_instant_repair: row.total_instant_repair,
            replacement: rep,
            remarks: row.remarks,
            created_at: row.created_at,
            updated_at: row.updated_at,
            can_review:
                rep.approval_status === 'pending' &&
                row.batch_status === 'active' &&
                canApprove &&
                (isSuper || row.inspector_user_id !== actor.id),
            can_manage_delivery: row.batch_status === 'active' && canApprove,
            self_approval_blocked: !isSuper && row.inspector_user_id === actor.id,
            can_edit_direct: row.batch_status === 'active' && canDirect,
            can_request_edit:
                row.batch_status === 'active' && !canDirect && canEditOwn && isOwner && within24h,
        };
    });

    return {
        items,
        pending_total: pendingTotal,
        pagination: {
            page,
            limit,
            total,
            total_pages: Math.max(1, Math.ceil(total / limit)),
        },
    };
}

export async function approveReplacementRequest(
    actor: AccessUser,
    rawLineId: unknown,
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    const lineId = parseStrictPositiveInt(rawLineId);
    if (!lineId) fail(400, 'ID baris permintaan pengganti tidak valid.');
    const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
    const reviewNote = cleanText(body.review_note, 500);
    const hasQtyOverride = body.qty !== undefined && body.qty !== null && body.qty !== '';
    const overrideQty = hasQtyOverride ? parseStrictPositiveInt(body.qty) : null;
    if (hasQtyOverride && !overrideQty) {
        fail(400, 'Jumlah part pengganti (Qty) harus berupa bilangan bulat minimal 1.');
    }

    return runWithDeadlockRetry(async () => {
        const db = await pool.connect();
        try {
            await db.query('BEGIN');
            // Canonical parent-first lock order: resolve batch_id, lock inspection_batches BEFORE inspection_lines
            const lineLookup = await db.query(
                'SELECT id, batch_id FROM inspection_lines WHERE id = $1',
                [lineId]
            );
            if (!lineLookup.rowCount) {
                fail(404, 'Data permintaan pengganti tidak ditemukan.');
            }
            const targetBatchId = lineLookup.rows[0].batch_id as number;

            const batchRes = await db.query(
                `SELECT id, status AS batch_status, plant, working_area_id, inspector_user_id, receipt_code
                 FROM inspection_batches
                 WHERE id = $1
                 FOR UPDATE`,
                [targetBatchId]
            );
            if (!batchRes.rowCount) {
                fail(404, 'Data permintaan pengganti tidak ditemukan.');
            }
            const batchRow = batchRes.rows[0];

            const lineRes = await db.query(
                `SELECT id, batch_id, part_number, total_ng, total_instant_repair, replacement
                 FROM inspection_lines
                 WHERE id = $1
                 FOR UPDATE`,
                [lineId]
            );
            if (!lineRes.rowCount) {
                fail(404, 'Data permintaan pengganti tidak ditemukan.');
            }
            const row = { ...batchRow, ...lineRes.rows[0] };
            if (row.batch_status !== 'active') {
                fail(409, 'Data inspeksi berstatus terhapus dan tidak dapat diproses.');
            }
            const currentRep = normalizeStoredReplacement(row.replacement, Number(row.total_ng) || 0);
            if (!currentRep || !currentRep.requested) {
                fail(404, 'Baris inspeksi ini tidak memiliki permintaan part pengganti.');
            }
            if (currentRep.approval_status && currentRep.approval_status !== 'pending') {
                fail(409, 'Permintaan pengganti ini sudah diproses sebelumnya. Gunakan Edit Data jika perlu mengubah jumlah.');
            }

            const isSuper = await isSystemSuperAdmin(actor.role_id, db);
            if (!isSuper && row.inspector_user_id === actor.id) {
                fail(403, 'Pemohon tidak diperbolehkan menyetujui permintaan pengganti milik sendiri.');
            }
            if (!isSuper) {
                const areaOk = await actorCanAccessAreaId(actor, row.working_area_id, db);
                if (!areaOk) {
                    fail(403, 'Anda tidak memiliki izin akses untuk area kerja pada data ini.');
                }
            }

            const approverName = cleanText(actor.name || actor.username, 150) || actor.username;
            const nowIso = new Date().toISOString();
            const updatedRep: LineReplacement = {
                ...currentRep,
                qty: overrideQty ?? currentRep.qty,
                approval_status: 'approved',
                approved_by: actor.id,
                approved_by_name: approverName,
                approved_at: nowIso,
                approval_note: reviewNote || null,
            };

            await db.query(
                'UPDATE inspection_lines SET replacement = $1::jsonb, updated_at = now() WHERE id = $2',
                [JSON.stringify(updatedRep), lineId]
            );

            await audit(
                db,
                actor.id,
                'inspection.replacement.approve',
                'inspection_line',
                lineId,
                { batch_id: row.batch_id, receipt_code: row.receipt_code, part_number: row.part_number, replacement: currentRep },
                { batch_id: row.batch_id, receipt_code: row.receipt_code, part_number: row.part_number, replacement: updatedRep },
                normalizePlacementPlantFilter(row.plant) || null
            );

            await db.query('COMMIT');
            return {
                approved: true,
                line_id: lineId,
                batch_id: row.batch_id,
                receipt_code: row.receipt_code,
                approved_by_name: approverName,
                replacement: updatedRep,
            };
        } catch (error) {
            try {
                await db.query('ROLLBACK');
            } catch {
                // ignore rollback error
            }
            throw error;
        } finally {
            db.release();
        }
    }, { label: 'approveReplacementRequest' });
}

export async function rejectReplacementRequest(
    actor: AccessUser,
    rawLineId: unknown,
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    const lineId = parseStrictPositiveInt(rawLineId);
    if (!lineId) fail(400, 'ID baris permintaan pengganti tidak valid.');
    const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
    const reviewNote = validateReason(body.review_note, 'review_note', 'Alasan penolakan', 5);

    return runWithDeadlockRetry(async () => {
        const db = await pool.connect();
        try {
            await db.query('BEGIN');
            // Canonical parent-first lock order: resolve batch_id, lock inspection_batches BEFORE inspection_lines
            const lineLookup = await db.query(
                'SELECT id, batch_id FROM inspection_lines WHERE id = $1',
                [lineId]
            );
            if (!lineLookup.rowCount) {
                fail(404, 'Data permintaan pengganti tidak ditemukan.');
            }
            const targetBatchId = lineLookup.rows[0].batch_id as number;

            const batchRes = await db.query(
                `SELECT id, status AS batch_status, plant, working_area_id, inspector_user_id, receipt_code
                 FROM inspection_batches
                 WHERE id = $1
                 FOR UPDATE`,
                [targetBatchId]
            );
            if (!batchRes.rowCount) {
                fail(404, 'Data permintaan pengganti tidak ditemukan.');
            }
            const batchRow = batchRes.rows[0];

            const lineRes = await db.query(
                `SELECT id, batch_id, part_number, total_ng, replacement
                 FROM inspection_lines
                 WHERE id = $1
                 FOR UPDATE`,
                [lineId]
            );
            if (!lineRes.rowCount) {
                fail(404, 'Data permintaan pengganti tidak ditemukan.');
            }
            const row = { ...batchRow, ...lineRes.rows[0] };
            if (row.batch_status !== 'active') {
                fail(409, 'Data inspeksi berstatus terhapus dan tidak dapat diproses.');
            }
            const currentRep = normalizeStoredReplacement(row.replacement, Number(row.total_ng) || 0);
            if (!currentRep || !currentRep.requested) {
                fail(404, 'Baris inspeksi ini tidak memiliki permintaan part pengganti.');
            }
            if (currentRep.approval_status && currentRep.approval_status !== 'pending') {
                fail(409, 'Permintaan pengganti ini sudah diproses sebelumnya.');
            }

            const isSuper = await isSystemSuperAdmin(actor.role_id, db);
            if (!isSuper && row.inspector_user_id === actor.id) {
                fail(403, 'Pemohon tidak diperbolehkan memproses permintaan pengganti milik sendiri.');
            }
            if (!isSuper) {
                const areaOk = await actorCanAccessAreaId(actor, row.working_area_id, db);
                if (!areaOk) {
                    fail(403, 'Anda tidak memiliki izin akses untuk area kerja pada data ini.');
                }
            }

            const approverName = cleanText(actor.name || actor.username, 150) || actor.username;
            const nowIso = new Date().toISOString();
            const updatedRep: LineReplacement = {
                ...currentRep,
                approval_status: 'rejected',
                approved_by: actor.id,
                approved_by_name: approverName,
                approved_at: nowIso,
                approval_note: reviewNote,
            };

            await db.query(
                'UPDATE inspection_lines SET replacement = $1::jsonb, updated_at = now() WHERE id = $2',
                [JSON.stringify(updatedRep), lineId]
            );

            await audit(
                db,
                actor.id,
                'inspection.replacement.reject',
                'inspection_line',
                lineId,
                { batch_id: row.batch_id, receipt_code: row.receipt_code, part_number: row.part_number, replacement: currentRep },
                { batch_id: row.batch_id, receipt_code: row.receipt_code, part_number: row.part_number, replacement: updatedRep },
                normalizePlacementPlantFilter(row.plant) || null
            );

            await db.query('COMMIT');
            return {
                rejected: true,
                line_id: lineId,
                batch_id: row.batch_id,
                receipt_code: row.receipt_code,
                approved_by_name: approverName,
                replacement: updatedRep,
            };
        } catch (error) {
            try {
                await db.query('ROLLBACK');
            } catch {
                // ignore rollback error
            }
            throw error;
        } finally {
            db.release();
        }
    }, { label: 'rejectReplacementRequest' });
}

const ALLOWED_REPLACEMENT_DOC_EXTS = new Set([
    '.pdf',
    '.jpg',
    '.jpeg',
    '.png',
    '.webp',
    '.xlsx',
    '.xls',
    '.docx',
    '.doc',
    '.csv',
]);

function hasValidReplacementDocMagic(buf: Buffer, ext: string): boolean {
    if (!buf || buf.length < 4) return false;
    if (ext === '.pdf') return buf.slice(0, 4).toString('ascii') === '%PDF';
    if (ext === '.jpg' || ext === '.jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (ext === '.png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    if (ext === '.webp') {
        return buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
    }
    if (ext === '.xlsx' || ext === '.docx') {
        return buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07);
    }
    if (ext === '.xls' || ext === '.doc') {
        return buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
    }
    if (ext === '.csv') {
        return !buf.slice(0, 512).includes(0x00);
    }
    return false;
}

export interface UploadedReplacementDocInput {
    buffer: Buffer;
    originalname: string;
    mimetype?: string;
    size?: number;
}

export async function updateReplacementDeliveryStatus(
    actor: AccessUser,
    rawLineId: unknown,
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    const lineId = parseStrictPositiveInt(rawLineId);
    if (!lineId) fail(400, 'ID baris permintaan pengganti tidak valid.');
    const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
    const statusRaw = typeof body.delivery_status === 'string' ? body.delivery_status.trim() : '';
    if (statusRaw !== 'shipped' && statusRaw !== 'not_shipped') {
        fail(400, 'Status pengiriman tidak valid. Gunakan "shipped" atau "not_shipped".');
    }
    const deliveryNote = cleanText(body.delivery_note, 500);

    return runWithDeadlockRetry(async () => {
        const db = await pool.connect();
        try {
            await db.query('BEGIN');
            const lineLookup = await db.query(
                'SELECT id, batch_id FROM inspection_lines WHERE id = $1',
                [lineId]
            );
            if (!lineLookup.rowCount) {
                fail(404, 'Data permintaan pengganti tidak ditemukan.');
            }
            const targetBatchId = lineLookup.rows[0].batch_id as number;

            const batchRes = await db.query(
                `SELECT id, status AS batch_status, plant, working_area_id, receipt_code
                 FROM inspection_batches
                 WHERE id = $1
                 FOR UPDATE`,
                [targetBatchId]
            );
            if (!batchRes.rowCount) fail(404, 'Data permintaan pengganti tidak ditemukan.');
            const batchRow = batchRes.rows[0];

            const lineRes = await db.query(
                `SELECT id, batch_id, part_number, total_ng, replacement
                 FROM inspection_lines
                 WHERE id = $1
                 FOR UPDATE`,
                [lineId]
            );
            if (!lineRes.rowCount) fail(404, 'Data permintaan pengganti tidak ditemukan.');
            const row = { ...batchRow, ...lineRes.rows[0] };
            if (row.batch_status !== 'active') {
                fail(409, 'Data inspeksi berstatus terhapus dan tidak dapat diubah.');
            }
            const currentRep = normalizeStoredReplacement(row.replacement, Number(row.total_ng) || 0);
            if (!currentRep || !currentRep.requested) {
                fail(404, 'Baris inspeksi ini tidak memiliki permintaan part pengganti.');
            }

            const actorName = cleanText(actor.name || actor.username, 150) || actor.username;
            const nowIso = new Date().toISOString();
            const updatedRep: LineReplacement = {
                ...currentRep,
                delivery_status: statusRaw,
                shipped_by: statusRaw === 'shipped' ? actor.id : null,
                shipped_by_name: statusRaw === 'shipped' ? actorName : null,
                shipped_at: statusRaw === 'shipped' ? nowIso : null,
                delivery_note: deliveryNote || (statusRaw === 'shipped' ? currentRep.delivery_note ?? null : null),
            };

            await db.query(
                'UPDATE inspection_lines SET replacement = $1::jsonb, updated_at = now() WHERE id = $2',
                [JSON.stringify(updatedRep), lineId]
            );

            await audit(
                db,
                actor.id,
                'inspection.replacement.delivery_update',
                'inspection_line',
                lineId,
                {
                    batch_id: row.batch_id,
                    receipt_code: row.receipt_code,
                    part_number: row.part_number,
                    delivery_status: currentRep.delivery_status || 'not_shipped',
                },
                {
                    batch_id: row.batch_id,
                    receipt_code: row.receipt_code,
                    part_number: row.part_number,
                    delivery_status: updatedRep.delivery_status,
                    shipped_by_name: updatedRep.shipped_by_name,
                    delivery_note: updatedRep.delivery_note,
                },
                normalizePlacementPlantFilter(row.plant) || null
            );

            await db.query('COMMIT');
            return {
                updated: true,
                line_id: lineId,
                batch_id: row.batch_id,
                receipt_code: row.receipt_code,
                replacement: updatedRep,
            };
        } catch (error) {
            await db.query('ROLLBACK').catch(() => undefined);
            throw error;
        } finally {
            db.release();
        }
    }, { label: 'updateReplacementDeliveryStatus' });
}

export async function uploadReplacementDocuments(
    actor: AccessUser,
    rawLineId: unknown,
    files: UploadedReplacementDocInput[],
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    const lineId = parseStrictPositiveInt(rawLineId);
    if (!lineId) fail(400, 'ID baris permintaan pengganti tidak valid.');
    if (!Array.isArray(files) || files.length === 0) {
        fail(400, 'Pilih minimal 1 file foto atau dokumen surat jalan untuk diunggah.');
    }
    if (files.length > MAX_REPLACEMENT_DOCUMENTS) {
        fail(400, `Maksimal ${MAX_REPLACEMENT_DOCUMENTS} dokumen surat jalan per permintaan pengganti.`);
    }

    const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
    const docNote = cleanText(body.note, 300) || null;
    const markShipped = body.mark_shipped === true || body.mark_shipped === 'true';

    const validatedFiles: Array<{
        id: string;
        buffer: Buffer;
        ext: string;
        original_name: string;
        mime_type: string;
        file_size: number;
    }> = [];

    for (const f of files) {
        if (!f.buffer || f.buffer.length === 0) {
            fail(400, `File "${f.originalname || 'lampiran'}" kosong dan tidak valid.`);
        }
        if (f.buffer.length > MAX_REPLACEMENT_DOC_BYTES) {
            fail(400, `Ukuran file "${f.originalname || 'lampiran'}" melebihi batas maksimal 10 MB.`);
        }
        const ext = path.extname(f.originalname || '').toLowerCase();
        if (!ALLOWED_REPLACEMENT_DOC_EXTS.has(ext)) {
            fail(
                400,
                `Format file "${ext || 'tidak dikenal'}" tidak diizinkan. Gunakan foto (JPG/PNG/WebP), PDF, Excel, Word, atau CSV.`
            );
        }
        if (!hasValidReplacementDocMagic(f.buffer, ext)) {
            fail(
                400,
                `Isi file "${f.originalname || 'lampiran'}" tidak cocok dengan ekstensinya. Pastikan file tidak rusak.`
            );
        }
        validatedFiles.push({
            id: randomUUID(),
            buffer: f.buffer,
            ext,
            original_name: cleanText(f.originalname || `surat-jalan${ext}`, 240) || `surat-jalan${ext}`,
            mime_type: f.mimetype || 'application/octet-stream',
            file_size: f.buffer.length,
        });
    }

    // Write validated files asynchronously BEFORE opening the DB transaction so disk I/O never holds locks
    const destDir = path.join(UPLOAD_DIR, 'replacement-docs', String(lineId));
    const writtenAbsPaths: string[] = [];
    const preparedDocs: LineReplacementDocument[] = [];
    const actorName = cleanText(actor.name || actor.username, 150) || actor.username;
    const nowIso = new Date().toISOString();

    try {
        await fs.promises.mkdir(destDir, { recursive: true });
        for (const vf of validatedFiles) {
            const filename = `sj_${vf.id}${vf.ext}`;
            const destAbs = path.join(destDir, filename);
            await fs.promises.writeFile(destAbs, vf.buffer);
            writtenAbsPaths.push(destAbs);
            preparedDocs.push({
                id: vf.id,
                original_name: vf.original_name,
                mime_type: vf.mime_type,
                file_size: vf.file_size,
                storage_path: path.relative(UPLOAD_DIR, destAbs).replace(/\\/g, '/'),
                uploaded_by: actor.id,
                uploaded_by_name: actorName,
                uploaded_at: nowIso,
                note: docNote,
            });
        }
    } catch (ioErr) {
        await unlinkFilesQuietly(writtenAbsPaths);
        throw ioErr;
    }

    try {
        return await runWithDeadlockRetry(async () => {
            const db = await pool.connect();
            try {
                await db.query('BEGIN');
                const lineLookup = await db.query(
                    'SELECT id, batch_id FROM inspection_lines WHERE id = $1',
                    [lineId]
                );
                if (!lineLookup.rowCount) fail(404, 'Data permintaan pengganti tidak ditemukan.');
                const targetBatchId = lineLookup.rows[0].batch_id as number;

                const batchRes = await db.query(
                    `SELECT id, status AS batch_status, plant, working_area_id, receipt_code
                     FROM inspection_batches
                     WHERE id = $1
                     FOR UPDATE`,
                    [targetBatchId]
                );
                if (!batchRes.rowCount) fail(404, 'Data permintaan pengganti tidak ditemukan.');
                const batchRow = batchRes.rows[0];

                const lineRes = await db.query(
                    `SELECT id, batch_id, part_number, total_ng, replacement
                     FROM inspection_lines
                     WHERE id = $1
                     FOR UPDATE`,
                    [lineId]
                );
                if (!lineRes.rowCount) fail(404, 'Data permintaan pengganti tidak ditemukan.');
                const row = { ...batchRow, ...lineRes.rows[0] };
                if (row.batch_status !== 'active') {
                    fail(409, 'Data inspeksi berstatus terhapus dan tidak dapat diubah.');
                }
                const currentRep = normalizeStoredReplacement(row.replacement, Number(row.total_ng) || 0);
                if (!currentRep || !currentRep.requested) {
                    fail(404, 'Baris inspeksi ini tidak memiliki permintaan part pengganti.');
                }

                const existingDocs = Array.isArray(currentRep.documents) ? currentRep.documents : [];
                if (existingDocs.length + preparedDocs.length > MAX_REPLACEMENT_DOCUMENTS) {
                    fail(
                        400,
                        `Maksimal ${MAX_REPLACEMENT_DOCUMENTS} file surat jalan per permintaan (sudah ada ${existingDocs.length}, sisa kuota ${Math.max(0, MAX_REPLACEMENT_DOCUMENTS - existingDocs.length)} file).`
                    );
                }

                const nextDeliveryStatus: 'not_shipped' | 'shipped' = markShipped
                    ? 'shipped'
                    : currentRep.delivery_status === 'shipped'
                      ? 'shipped'
                      : 'not_shipped';

                const updatedRep: LineReplacement = {
                    ...currentRep,
                    delivery_status: nextDeliveryStatus,
                    ...(markShipped && currentRep.delivery_status !== 'shipped'
                        ? {
                              shipped_by: actor.id,
                              shipped_by_name: actorName,
                              shipped_at: nowIso,
                          }
                        : {}),
                    documents: [...existingDocs, ...preparedDocs],
                };

                await db.query(
                    'UPDATE inspection_lines SET replacement = $1::jsonb, updated_at = now() WHERE id = $2',
                    [JSON.stringify(updatedRep), lineId]
                );

                await audit(
                    db,
                    actor.id,
                    'inspection.replacement.document_upload',
                    'inspection_line',
                    lineId,
                    { batch_id: row.batch_id, doc_count: existingDocs.length },
                    {
                        batch_id: row.batch_id,
                        doc_count: updatedRep.documents?.length || 0,
                        added: preparedDocs.map((d) => d.original_name),
                        delivery_status: updatedRep.delivery_status,
                    },
                    normalizePlacementPlantFilter(row.plant) || null
                );

                await db.query('COMMIT');
                return {
                    uploaded: preparedDocs.length,
                    line_id: lineId,
                    batch_id: row.batch_id,
                    replacement: updatedRep,
                };
            } catch (error) {
                await db.query('ROLLBACK').catch(() => undefined);
                throw error;
            } finally {
                db.release();
            }
        }, { label: 'uploadReplacementDocuments' });
    } catch (err) {
        await unlinkFilesQuietly(writtenAbsPaths);
        throw err;
    }
}

export async function deleteReplacementDocument(
    actor: AccessUser,
    rawLineId: unknown,
    rawDocId: unknown,
    pool: Pool = defaultPool
) {
    const lineId = parseStrictPositiveInt(rawLineId);
    if (!lineId) fail(400, 'ID baris permintaan pengganti tidak valid.');
    const docId = typeof rawDocId === 'string' ? rawDocId.trim() : '';
    if (!docId || docId.length > 80) fail(400, 'ID dokumen surat jalan tidak valid.');

    let storageToDelete: string | null = null;
    const result = await runWithDeadlockRetry(async () => {
        const db = await pool.connect();
        try {
            await db.query('BEGIN');
            const lineLookup = await db.query(
                'SELECT id, batch_id FROM inspection_lines WHERE id = $1',
                [lineId]
            );
            if (!lineLookup.rowCount) fail(404, 'Data permintaan pengganti tidak ditemukan.');
            const targetBatchId = lineLookup.rows[0].batch_id as number;

            const batchRes = await db.query(
                `SELECT id, status AS batch_status, plant, receipt_code
                 FROM inspection_batches
                 WHERE id = $1
                 FOR UPDATE`,
                [targetBatchId]
            );
            if (!batchRes.rowCount) fail(404, 'Data permintaan pengganti tidak ditemukan.');
            const batchRow = batchRes.rows[0];

            const lineRes = await db.query(
                `SELECT id, batch_id, part_number, total_ng, replacement
                 FROM inspection_lines
                 WHERE id = $1
                 FOR UPDATE`,
                [lineId]
            );
            if (!lineRes.rowCount) fail(404, 'Data permintaan pengganti tidak ditemukan.');
            const row = { ...batchRow, ...lineRes.rows[0] };
            if (row.batch_status !== 'active') {
                fail(409, 'Data inspeksi berstatus terhapus dan tidak dapat diubah.');
            }
            const currentRep = normalizeStoredReplacement(row.replacement, Number(row.total_ng) || 0);
            if (!currentRep || !currentRep.requested) {
                fail(404, 'Baris inspeksi ini tidak memiliki permintaan part pengganti.');
            }

            const existingDocs = Array.isArray(currentRep.documents) ? currentRep.documents : [];
            const targetDoc = existingDocs.find((d) => d.id === docId);
            if (!targetDoc) fail(404, 'Dokumen surat jalan tidak ditemukan.');
            storageToDelete = targetDoc.storage_path;

            const updatedRep: LineReplacement = {
                ...currentRep,
                documents: existingDocs.filter((d) => d.id !== docId),
            };

            await db.query(
                'UPDATE inspection_lines SET replacement = $1::jsonb, updated_at = now() WHERE id = $2',
                [JSON.stringify(updatedRep), lineId]
            );

            await audit(
                db,
                actor.id,
                'inspection.replacement.document_delete',
                'inspection_line',
                lineId,
                { batch_id: row.batch_id, removed: targetDoc.original_name },
                { batch_id: row.batch_id, doc_count: updatedRep.documents?.length || 0 },
                normalizePlacementPlantFilter(row.plant) || null
            );

            await db.query('COMMIT');
            return {
                deleted: true,
                line_id: lineId,
                doc_id: docId,
                replacement: updatedRep,
            };
        } catch (error) {
            await db.query('ROLLBACK').catch(() => undefined);
            throw error;
        } finally {
            db.release();
        }
    }, { label: 'deleteReplacementDocument' });

    if (storageToDelete) {
        const abs = resolveUploadSubpath(storageToDelete);
        if (abs) await unlinkFilesQuietly([abs]);
    }
    return result;
}

export async function getReplacementDocumentAccess(
    actor: AccessUser,
    rawLineId: unknown,
    rawDocId: unknown,
    pool: Pool = defaultPool
) {
    const lineId = parseStrictPositiveInt(rawLineId);
    if (!lineId) fail(400, 'ID baris permintaan pengganti tidak valid.');
    const docId = typeof rawDocId === 'string' ? rawDocId.trim() : '';
    if (!docId || docId.length > 80) fail(400, 'ID dokumen surat jalan tidak valid.');

    const res = await pool.query(
        `SELECT l.id, l.total_ng, l.replacement,
                b.inspector_user_id, b.working_area_id, b.status
         FROM inspection_lines l
         JOIN inspection_batches b ON b.id = l.batch_id
         WHERE l.id = $1`,
        [lineId]
    );
    if (!res.rowCount) fail(404, 'Data permintaan pengganti tidak ditemukan.');
    const row = res.rows[0];

    const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
    if (row.status === 'deleted' && !isSuper) fail(404, 'Data tidak ditemukan.');
    const nonOperator = isSuper || isNonOperatorActor(actor);
    const canViewAll = isSuper || nonOperator || hasPermission(actor.permissions, 'inspection.view_all');
    if (!canViewAll && row.inspector_user_id !== actor.id) {
        fail(403, 'Anda hanya dapat mengunduh dokumen surat jalan milik Anda sendiri.');
    }

    const rep = normalizeStoredReplacement(row.replacement, Number(row.total_ng) || 0);
    const doc = rep?.documents?.find((d) => d.id === docId);
    if (!doc) fail(404, 'Dokumen surat jalan tidak ditemukan.');

    const filePath = resolveUploadSubpath(doc.storage_path);
    if (!filePath || !fs.existsSync(filePath)) {
        fail(404, 'Berkas dokumen surat jalan tidak ditemukan di penyimpanan server.');
    }

    return {
        filePath,
        mimeType: doc.mime_type,
        originalName: doc.original_name,
    };
}

export async function getInspectionPhotoAccess(
    rawPhotoId: unknown,
    auth: { token?: string; expires?: string; actor?: AccessUser },
    pool: Pool = defaultPool
) {
    const photoId = parseStrictPositiveInt(rawPhotoId);
    if (!photoId) fail(400, 'ID foto tidak valid.');

    const res = await pool.query(
        `SELECT p.id, p.original_name, p.mime_type, p.storage_path,
                b.inspector_user_id, b.working_area_id, b.status
         FROM inspection_line_photos p
         JOIN inspection_batches b ON b.id = p.batch_id
         WHERE p.id = $1`,
        [photoId]
    );
    if (!res.rowCount) fail(404, 'Foto inspeksi tidak ditemukan.');
    const row = res.rows[0];

    const tokenValid = verifyInspectionPhotoToken(photoId, auth.token, auth.expires);
    if (!tokenValid) {
        if (!auth.actor) fail(401, 'Otorisasi foto tidak valid atau kedaluwarsa.');
        const isSuper = await isSystemSuperAdmin(auth.actor.role_id, pool);
        if (row.status === 'deleted' && !isSuper) fail(404, 'Foto inspeksi tidak ditemukan.');
        const canViewAll = isSuper || hasPermission(auth.actor.permissions, 'inspection.view_all');
        const canViewOwn = canViewAll || hasPermission(auth.actor.permissions, 'inspection.view_own');
        if (!canViewOwn) fail(403, 'Anda tidak memiliki izin melihat foto inspeksi.');
        if (!canViewAll && row.inspector_user_id !== auth.actor.id) {
            fail(403, 'Anda hanya dapat melihat foto milik Anda sendiri.');
        }
        if (!isSuper) {
            const okArea = await actorCanAccessAreaId(auth.actor, row.working_area_id, pool);
            if (!okArea) fail(403, 'Anda tidak memiliki izin akses untuk area kerja pada foto ini.');
        }
    }

    const filePath = resolveUploadSubpath(row.storage_path);
    if (!filePath || !fs.existsSync(filePath)) {
        fail(404, 'Berkas foto tidak ditemukan di penyimpanan server.');
    }

    return {
        filePath,
        mimeType: row.mime_type as string,
        originalName: row.original_name as string,
    };
}

function safeSpreadsheetText(value: unknown): string {
    if (value === null || value === undefined) return '';
    const str = String(value);
    if (/^[\t\r ]*[=+\-@]/.test(str)) return `'${str}`;
    return str;
}

function escapeCsvCell(value: unknown): string {
    const str = safeSpreadsheetText(value);
    if (/[",\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

export interface InspectionExportBatchRow {
    id: number;
    receipt_code: string;
    plant: string;
    working_date: string;
    shift_name: string;
    working_area_name: string;
    qgate_name: string;
    inspector_name: string;
    inspector_username: string | null;
    status: string;
    created_at: string;
    line_count: number;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    total_checked: number;
    part_summary: string;
    photo_count: number;
}

export interface InspectionExportLineRow {
    receipt_code: string;
    plant: string;
    working_date: string;
    shift_name: string;
    working_area_name: string;
    qgate_name: string;
    inspector_name: string;
    status: string;
    part_number: string;
    part_name: string;
    subpart_name: string;
    method_name: string;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    defects_summary: string;
    remarks: string;
    created_at: string;
}

async function fetchInspectionExportRows(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool = defaultPool
): Promise<{ batches: InspectionExportBatchRow[]; lines: InspectionExportLineRow[]; plantLabel: string }> {
    const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
    const canViewAll = isSuper || hasPermission(actor.permissions, 'inspection.view_all');
    const scope = await getActorScopeConstraint(actor, pool);
    const hasExt = await hasSimplificationSchema(pool);

    const conditions: string[] = [];
    const params: unknown[] = [];

    const plantFilter = normalizePlacementPlantFilter(query.plant);
    if (plantFilter) {
        params.push(plantFilter);
        if (hasExt) {
            conditions.push(`b.plant = $${params.length}`);
        } else {
            conditions.push(
                `EXISTS (SELECT 1 FROM inspection_working_areas a WHERE a.id = b.working_area_id AND upper(a.plant) = $${params.length})`
            );
        }
    }

    if (isSuper) {
        const requestedStatus = typeof query.status === 'string' ? query.status.trim() : '';
        if (requestedStatus === 'deleted') {
            conditions.push("b.status = 'deleted'");
        } else if (requestedStatus === 'all' || query.include_deleted === 'true') {
            conditions.push("b.status IN ('active', 'deleted')");
        } else {
            conditions.push("b.status = 'active'");
        }
    } else {
        conditions.push("b.status = 'active'");
    }

    if (!canViewAll) {
        params.push(actor.id);
        conditions.push(`b.inspector_user_id = $${params.length}`);
    }

    if (!scope.unrestricted) {
        if (!scope.allowedAreaIds.length) {
            conditions.push('1 = 0');
        } else {
            params.push(scope.allowedAreaIds);
            conditions.push(`b.working_area_id = ANY($${params.length}::int[])`);
        }
    }

    if (query.working_area_id) {
        const areaId = parseStrictPositiveInt(query.working_area_id);
        if (!areaId) fail(400, 'working_area_id tidak valid.');
        if (!scope.unrestricted && !scope.allowedAreaIds.includes(areaId)) {
            fail(403, 'Anda tidak memiliki izin akses untuk area kerja tersebut.');
        }
        params.push(areaId);
        conditions.push(`b.working_area_id = $${params.length}`);
    }

    if (query.shift_id) {
        const shiftId = parseStrictPositiveInt(query.shift_id);
        if (!shiftId) fail(400, 'shift_id tidak valid.');
        params.push(shiftId);
        conditions.push(`b.shift_id = $${params.length}`);
    }

    if (query.from_date) {
        const d = validateIsoDateString(query.from_date);
        if (!d) fail(400, 'from_date harus berformat YYYY-MM-DD.');
        params.push(d);
        conditions.push(`b.working_date >= $${params.length}::date`);
    }

    if (query.to_date) {
        const d = validateIsoDateString(query.to_date);
        if (!d) fail(400, 'to_date harus berformat YYYY-MM-DD.');
        params.push(d);
        conditions.push(`b.working_date <= $${params.length}::date`);
    }

    const inspectorQ = cleanText(query.inspector_q, 100);
    if (inspectorQ) {
        params.push(`%${inspectorQ}%`);
        conditions.push(
            `(b.inspector_name_snapshot ILIKE $${params.length} OR COALESCE(u.username, '') ILIKE $${params.length})`
        );
    }

    const partQ = cleanText(query.part_q, 120);
    if (partQ) {
        params.push(`%${partQ}%`);
        conditions.push(
            `(b.receipt_code ILIKE $${params.length} OR EXISTS (SELECT 1 FROM inspection_lines l WHERE l.batch_id = b.id AND (l.part_number ILIKE $${params.length} OR l.part_name ILIKE $${params.length} OR l.model ILIKE $${params.length})))`
        );
    }

    if (query.has_ng === 'true') {
        conditions.push('EXISTS (SELECT 1 FROM inspection_lines l WHERE l.batch_id = b.id AND l.total_ng > 0)');
    } else if (query.has_ng === 'false') {
        conditions.push('NOT EXISTS (SELECT 1 FROM inspection_lines l WHERE l.batch_id = b.id AND l.total_ng > 0)');
    }

    if (query.pending_approval === 'true') {
        conditions.push(
            "EXISTS (SELECT 1 FROM inspection_edit_requests r WHERE r.batch_id = b.id AND r.status = 'pending')"
        );
    }

    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const hasReplacement = await hasReplacementSchema(pool);

    const batchesRes = await pool.query(
        `SELECT b.id, b.receipt_code,
                ${hasExt ? "b.plant, b.qgate_name_snapshot AS qgate_name," : "'KIIC'::text AS plant, ''::text AS qgate_name,"}
                to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
                b.shift_name_snapshot AS shift_name,
                b.working_area_name_snapshot AS working_area_name,
                b.inspector_name_snapshot AS inspector_name,
                u.username AS inspector_username,
                b.status,
                b.created_at,
                COALESCE(agg.line_count, 0)::int AS line_count,
                COALESCE(agg.total_ok, 0)::int AS total_ok,
                COALESCE(agg.total_ng, 0)::int AS total_ng,
                COALESCE(agg.total_instant_repair, 0)::int AS total_instant_repair,
                COALESCE(agg.part_summary, '') AS part_summary,
                COALESCE(agg.replacement_count, 0)::int AS replacement_count,
                COALESCE(agg.pending_replacement_count, 0)::int AS pending_replacement_count,
                ${hasExt ? '(SELECT COUNT(*)::int FROM inspection_line_photos p WHERE p.batch_id = b.id)' : '0'} AS photo_count
         FROM inspection_batches b
         LEFT JOIN users u ON u.id = b.inspector_user_id
         LEFT JOIN LATERAL (
            SELECT COUNT(*)::int AS line_count,
                   COALESCE(SUM(l.total_ok), 0)::int AS total_ok,
                   COALESCE(SUM(l.total_ng), 0)::int AS total_ng,
                   COALESCE(SUM(l.total_instant_repair), 0)::int AS total_instant_repair,
                   string_agg(l.part_number, ', ' ORDER BY l.line_order ASC) AS part_summary,
                   ${hasReplacement ? "COUNT(*) FILTER (WHERE (l.replacement->>'requested') = 'true')::int" : '0'} AS replacement_count,
                   ${hasReplacement ? "COUNT(*) FILTER (WHERE (l.replacement->>'requested') = 'true' AND COALESCE(l.replacement->>'approval_status', 'pending') = 'pending')::int" : '0'} AS pending_replacement_count
            FROM inspection_lines l
            WHERE l.batch_id = b.id
         ) agg ON true
         ${whereSql}
         ORDER BY b.working_date DESC, b.created_at DESC, b.id DESC
         LIMIT 5000`,
        params
    );

    const batches: InspectionExportBatchRow[] = batchesRes.rows.map((r) => ({
        id: r.id,
        receipt_code: r.receipt_code,
        plant: r.plant || 'KIIC',
        working_date: r.working_date,
        shift_name: r.shift_name,
        working_area_name: r.working_area_name,
        qgate_name: r.qgate_name || '-',
        inspector_name: r.inspector_name,
        inspector_username: r.inspector_username || null,
        status: r.status,
        created_at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
        line_count: Number(r.line_count || 0),
        total_ok: Number(r.total_ok || 0),
        total_ng: Number(r.total_ng || 0),
        total_instant_repair: Number(r.total_instant_repair || 0),
        total_checked: Number(r.total_ok || 0) + Number(r.total_ng || 0),
        part_summary: r.part_summary || '',
        photo_count: Number(r.photo_count || 0),
    }));

    const batchIds = batches.map((b) => b.id);
    let lines: InspectionExportLineRow[] = [];
    if (batchIds.length > 0) {
        const linesRes = await pool.query(
            `SELECT b.receipt_code,
                    ${hasExt ? "b.plant, b.qgate_name_snapshot AS qgate_name," : "'KIIC'::text AS plant, ''::text AS qgate_name,"}
                    to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
                    b.shift_name_snapshot AS shift_name,
                    b.working_area_name_snapshot AS working_area_name,
                    b.inspector_name_snapshot AS inspector_name,
                    b.status,
                    b.created_at,
                    l.part_number,
                    l.part_name,
                    ${hasExt ? "COALESCE(l.subpart_name_snapshot, '') AS subpart_name," : "''::text AS subpart_name,"}
                    l.method_name_snapshot AS method_name,
                    l.total_ok,
                    l.total_ng,
                    l.total_instant_repair,
                    l.remarks,
                    COALESCE(def.defects_summary, '') AS defects_summary
             FROM inspection_lines l
             JOIN inspection_batches b ON b.id = l.batch_id
             LEFT JOIN LATERAL (
                SELECT string_agg(
                    d.ng_type_name_snapshot || ' (' || d.ng_qty ||
                    CASE WHEN d.repair_ok_qty > 0 THEN ', Repair ' || d.repair_ok_qty ELSE '' END || ')',
                    '; ' ORDER BY d.id ASC
                ) AS defects_summary
                FROM inspection_line_defects d
                WHERE d.line_id = l.id
             ) def ON true
             WHERE l.batch_id = ANY($1::int[])
             ORDER BY b.working_date DESC, b.created_at DESC, b.id DESC, l.line_order ASC, l.id ASC
             LIMIT 10000`,
            [batchIds]
        );
        lines = linesRes.rows.map((r) => ({
            receipt_code: r.receipt_code,
            plant: r.plant || 'KIIC',
            working_date: r.working_date,
            shift_name: r.shift_name,
            working_area_name: r.working_area_name,
            qgate_name: r.qgate_name || '-',
            inspector_name: r.inspector_name,
            status: r.status,
            part_number: r.part_number,
            part_name: r.part_name,
            subpart_name: r.subpart_name || '-',
            method_name: r.method_name,
            total_ok: Number(r.total_ok || 0),
            total_ng: Number(r.total_ng || 0),
            total_instant_repair: Number(r.total_instant_repair || 0),
            defects_summary: r.defects_summary || '-',
            remarks: r.remarks || '',
            created_at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
        }));
    }

    return { batches, lines, plantLabel: plantFilter || 'ALL' };
}

export async function exportInspectionsJson(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool = defaultPool
) {
    return fetchInspectionExportRows(actor, query, pool);
}

export async function exportInspectionsCsv(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool = defaultPool
): Promise<{ csv: string; plantLabel: string }> {
    const { lines, plantLabel } = await fetchInspectionExportRows(actor, query, pool);
    const headers = [
        'No',
        'Kode Struk',
        'Tanggal Kerja',
        'Plant',
        'Shift',
        'Area Kerja',
        'QGate',
        'Inspector',
        'Part Number',
        'Nama Part',
        'Subpart',
        'Cara Cek',
        'Total OK',
        'Total NG',
        'Instant Repair',
        'Rincian NG',
        'Keterangan',
        'Status',
        'Waktu Input',
    ];
    const rows = [headers.map(escapeCsvCell).join(',')];
    lines.forEach((l, idx) => {
        rows.push(
            [
                idx + 1,
                l.receipt_code,
                l.working_date,
                l.plant,
                l.shift_name,
                l.working_area_name,
                l.qgate_name,
                l.inspector_name,
                l.part_number,
                l.part_name,
                l.subpart_name,
                l.method_name,
                l.total_ok,
                l.total_ng,
                l.total_instant_repair,
                l.defects_summary,
                l.remarks,
                l.status,
                l.created_at,
            ]
                .map(escapeCsvCell)
                .join(',')
        );
    });
    return { csv: '\uFEFF' + rows.join('\r\n'), plantLabel };
}

export async function exportInspectionsExcel(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool = defaultPool
): Promise<{ workbook: ExcelJS.Workbook; plantLabel: string }> {
    const { batches, lines, plantLabel } = await fetchInspectionExportRows(actor, query, pool);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'System-QGate';
    workbook.created = new Date();

    const styleHeader = (sheet: ExcelJS.Worksheet, headers: string[], widths: number[]) => {
        const row = sheet.addRow(headers);
        row.height = 24;
        row.eachCell((cell) => {
            cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
            cell.alignment = { horizontal: 'center', vertical: 'middle' };
        });
        sheet.columns = widths.map((width) => ({ width }));
        sheet.views = [{ state: 'frozen', ySplit: 1 }];
    };

    const wsBatch = workbook.addWorksheet('Riwayat Batch');
    styleHeader(
        wsBatch,
        [
            'No',
            'Kode Struk',
            'Tanggal Kerja',
            'Plant',
            'Shift',
            'Area Kerja',
            'QGate',
            'Inspector',
            'Jml Part',
            'Total OK',
            'Total NG',
            'Instant Repair',
            'Total Cek',
            'Ringkasan Part',
            'Foto',
            'Status',
            'Waktu Input',
        ],
        [6, 20, 14, 12, 16, 26, 14, 22, 10, 11, 11, 14, 11, 34, 8, 10, 22]
    );
    batches.forEach((b, idx) => {
        wsBatch.addRow([
            idx + 1,
            safeSpreadsheetText(b.receipt_code),
            safeSpreadsheetText(b.working_date),
            safeSpreadsheetText(b.plant),
            safeSpreadsheetText(b.shift_name),
            safeSpreadsheetText(b.working_area_name),
            safeSpreadsheetText(b.qgate_name),
            safeSpreadsheetText(b.inspector_name),
            b.line_count,
            b.total_ok,
            b.total_ng,
            b.total_instant_repair,
            b.total_checked,
            safeSpreadsheetText(b.part_summary),
            b.photo_count,
            safeSpreadsheetText(b.status),
            safeSpreadsheetText(b.created_at),
        ]);
    });

    const wsLines = workbook.addWorksheet('Detail Part & NG');
    styleHeader(
        wsLines,
        [
            'No',
            'Kode Struk',
            'Tanggal Kerja',
            'Plant',
            'Shift',
            'Area Kerja',
            'QGate',
            'Inspector',
            'Part Number',
            'Nama Part',
            'Subpart',
            'Cara Cek',
            'Total OK',
            'Total NG',
            'Instant Repair',
            'Rincian NG',
            'Keterangan',
            'Status',
        ],
        [6, 20, 14, 12, 16, 24, 14, 22, 20, 28, 18, 16, 11, 11, 14, 34, 24, 10]
    );
    lines.forEach((l, idx) => {
        wsLines.addRow([
            idx + 1,
            safeSpreadsheetText(l.receipt_code),
            safeSpreadsheetText(l.working_date),
            safeSpreadsheetText(l.plant),
            safeSpreadsheetText(l.shift_name),
            safeSpreadsheetText(l.working_area_name),
            safeSpreadsheetText(l.qgate_name),
            safeSpreadsheetText(l.inspector_name),
            safeSpreadsheetText(l.part_number),
            safeSpreadsheetText(l.part_name),
            safeSpreadsheetText(l.subpart_name),
            safeSpreadsheetText(l.method_name),
            l.total_ok,
            l.total_ng,
            l.total_instant_repair,
            safeSpreadsheetText(l.defects_summary),
            safeSpreadsheetText(l.remarks),
            safeSpreadsheetText(l.status),
        ]);
    });

    return { workbook, plantLabel };
}
