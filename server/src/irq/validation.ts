import { createHash } from 'crypto';
import type { PoolClient } from 'pg';
import type { AccessUser } from '../access/repository';
import { AccessError, fail } from '../access/administration';
import {
    getOperatorLockedPlant,
    hasPlacementSchema,
    hasSimplificationSchema,
    normalizePlacementPlantFilter,
    normalizePlantFilter,
    PlacementPlant,
} from './masters';
import { computeJakartaShiftAndWorkingDate } from './shiftSchedule';

export const MAX_INSPECTION_PHOTO_BYTES = 1_048_576; // 1 MB per photo
export const MAX_INSPECTION_PHOTOS_PER_LINE = 3;
export const MAX_INSPECTION_PHOTOS_PER_DEFECT = 3;
export const MAX_REPLACEMENT_DOCUMENTS = 5;
export const MAX_REPLACEMENT_DOC_BYTES = 10 * 1024 * 1024; // 10 MB per Surat Jalan / document

export interface StagedPhotoMeta {
    staged_rel_path: string;
    original_name: string;
    mime_type: string;
    file_size: number;
}

export interface InspectionFieldError {
    field: string;
    message: string;
    lineIndex?: number;
    defectIndex?: number;
}

export class InspectionValidationError extends AccessError {
    readonly fieldErrors: InspectionFieldError[];

    constructor(message: string, fieldErrors: InspectionFieldError[] = []) {
        super(400, message);
        this.name = 'InspectionValidationError';
        this.fieldErrors = fieldErrors;
    }
}

export type DefectDisposition = 'UNSPECIFIED' | 'SCRAP' | 'REWORK' | 'SORTING' | 'CONCESSION';

export interface ValidatedDefect {
    ng_type_id: number;
    ng_type_name_snapshot: string;
    ng_qty: number;
    repair_ok_qty: number;
    subpart_id: number | null;
    subpart_name_snapshot: string;
    specified_ng_part: string;
    origin_area_id?: number | null;
    origin_area_name_snapshot?: string;
    disposition?: DefectDisposition;
    keep_photo_ids: number[];
    staged_photos: StagedPhotoMeta[];
}

export interface LineReplacementDocument {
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

export interface LineReplacementItem {
    ng_type_name: string;
    target: 'part' | 'subpart';
    subpart_id?: number | null;
    specific_ng_part?: string | null;
    qty: number;
}

export interface LineReplacement {
    decision: 'yes' | 'no' | 'irreparable';
    requested: boolean;
    qty: number;
    subpart_id?: number | null;
    specific_ng_part?: string | null;
    items?: LineReplacementItem[];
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
    documents?: LineReplacementDocument[];
}

export function parseReplacement(
    input: unknown,
    canReplace: boolean,
    totalNg: number | null,
    repaired?: number | null,
): LineReplacement | undefined {
    void repaired;
    if (!canReplace || !totalNg || totalNg <= 0 || !input || typeof input !== 'object') return;
    const { decision, types = [], qty, subpart_id, specific_ng_part, items } = input as Record<string, unknown>;
    if (
        (decision !== 'yes' && decision !== 'no' && decision !== 'irreparable') ||
        !Array.isArray(types) ||
        types.length > MAX_DEFECTS_PER_LINE ||
        types.some((value) => typeof value !== 'string' || value.length > 100)
    ) {
        return;
    }

    if (
        specific_ng_part !== undefined &&
        specific_ng_part !== null &&
        (typeof specific_ng_part !== 'string' || specific_ng_part.length > 150)
    ) {
        return;
    }

    const requested = decision !== 'no';
    let parsedItems: LineReplacementItem[] | undefined;
    if (requested && items !== undefined && items !== null) {
        if (!Array.isArray(items) || items.length > MAX_DEFECTS_PER_LINE) return;
        const normalized: LineReplacementItem[] = [];
        for (const rawItem of items) {
            if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) return;
            const rec = rawItem as Record<string, unknown>;
            const target = rec.target;
            if (target !== 'part' && target !== 'subpart') return;
            const itemQty = parseStrictPositiveInt(rec.qty);
            if (itemQty === null || itemQty > MAX_QTY) return;
            const ngTypeName = typeof rec.ng_type_name === 'string' ? cleanText(rec.ng_type_name, 100) : '';
            const spId =
                rec.subpart_id !== undefined && rec.subpart_id !== null && rec.subpart_id !== ''
                    ? parseStrictPositiveInt(rec.subpart_id)
                    : null;
            if (rec.subpart_id !== undefined && rec.subpart_id !== null && rec.subpart_id !== '' && spId === null) {
                return;
            }
            const spName =
                typeof rec.specific_ng_part === 'string' ? cleanText(rec.specific_ng_part, 150) : '';
            normalized.push({
                ng_type_name: ngTypeName,
                target,
                ...(spId !== null ? { subpart_id: spId } : {}),
                ...(spName ? { specific_ng_part: spName } : {}),
                qty: itemQty,
            });
        }
        if (normalized.length > 0) {
            parsedItems = normalized;
        }
    }

    let parsedQty = 0;
    if (requested) {
        if (qty === undefined || qty === null || qty === '') {
            parsedQty = parsedItems ? parsedItems.reduce((s, it) => s + it.qty, 0) : totalNg;
        } else {
            const parsed = parseStrictPositiveInt(qty);
            if (parsed === null || parsed > MAX_QTY) return;
            parsedQty = parsed;
        }
    }

    const parsedSubpartId =
        requested && subpart_id !== undefined && subpart_id !== null && subpart_id !== ''
            ? parseStrictPositiveInt(subpart_id)
            : null;
    if (requested && subpart_id !== undefined && subpart_id !== null && subpart_id !== '' && parsedSubpartId === null) {
        return;
    }
    const cleanSpecificNgPart =
        requested && typeof specific_ng_part === 'string'
            ? cleanText(specific_ng_part, 150)
            : '';

    const derivedSpecificSummary =
        cleanSpecificNgPart ||
        (parsedItems
            ? [
                  ...new Set(
                      parsedItems
                          .filter((it) => it.target === 'subpart' && it.specific_ng_part)
                          .map((it) => it.specific_ng_part as string)
                  ),
              ].join(', ').slice(0, 150)
            : '');

    const mergedTypes = [
        ...new Set([
            ...types.map((value) => value.trim()).filter(Boolean),
            ...(parsedItems ? parsedItems.map((it) => it.ng_type_name).filter(Boolean) : []),
        ]),
    ];

    return {
        decision,
        requested,
        qty: parsedQty,
        ...(parsedSubpartId !== null ? { subpart_id: parsedSubpartId } : {}),
        ...(derivedSpecificSummary ? { specific_ng_part: derivedSpecificSummary } : {}),
        ...(parsedItems ? { items: parsedItems } : {}),
        types: requested ? mergedTypes : [...new Set(types.map((value) => value.trim()).filter(Boolean))],
    };
}

export interface ValidatedLine {
    line_order: number;
    method_id: number;
    method_name_snapshot: string;
    is_sme_check: boolean;
    part_variant_id: number;
    part_number: string;
    part_name: string;
    model: string;
    product_type: string;
    manufactured_by: string;
    customer: string;
    subpart_id: number | null;
    subpart_name_snapshot: string;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    is_first_pass?: boolean;
    lot_no?: string;
    kanban_id?: string;
    do_number?: string;
    replacement?: LineReplacement;
    remarks: string;
    defects: ValidatedDefect[];
    keep_photo_ids: number[];
    staged_photos: StagedPhotoMeta[];
}

export interface ValidatedInspectionPayload {
    plant: PlacementPlant;
    working_date: string;
    shift_id: number;
    shift_name_snapshot: string;
    inspection_type_id: number | null;
    inspection_type_name_snapshot: string;
    working_area_id: number;
    working_area_name_snapshot: string;
    qgate_id: number | null;
    qgate_name_snapshot: string;
    client_submitted_at: string | null;
    notes: string;
    lines: ValidatedLine[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_QTY = 10_000_000;
const MAX_LINES = 50;
const MAX_DEFECTS_PER_LINE = 100;

export function parseStrictPositiveInt(value: unknown): number | null {
    if (typeof value === 'number') {
        return Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647 ? value : null;
    }
    if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
        const parsed = Number(value.trim());
        return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 2_147_483_647 ? parsed : null;
    }
    return null;
}

export function parseStrictNonNegInt(value: unknown): number | null {
    if (typeof value === 'number') {
        return Number.isSafeInteger(value) && value >= 0 && value <= MAX_QTY ? value : null;
    }
    if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
        const parsed = Number(value.trim());
        return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= MAX_QTY ? parsed : null;
    }
    return null;
}

export function cleanText(value: unknown, maxLen: number): string {
    if (typeof value !== 'string') return '';
    return value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function validateUuid(value: unknown, fieldName = 'operation_id'): string {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!UUID_RE.test(raw)) {
        throw new InspectionValidationError(`${fieldName} (UUID) wajib valid.`, [
            { field: fieldName, message: `${fieldName} harus berupa UUID yang valid.` },
        ]);
    }
    return raw.toLowerCase();
}

export function validateReason(value: unknown, fieldName: string, label: string, minLen = 5): string {
    const cleaned = cleanText(value, 500);
    if (cleaned.length < minLen) {
        throw new InspectionValidationError(`${label} wajib diisi minimal ${minLen} karakter.`, [
            { field: fieldName, message: `${label} wajib diisi minimal ${minLen} karakter.` },
        ]);
    }
    return cleaned;
}

export function validateIsoDateString(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const raw = value.trim();
    const match = ISO_DATE_RE.exec(raw);
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
        return null;
    }
    return raw;
}

function getJakartaDatePlusDays(daysOffset: number): string {
    const now = new Date();
    const jakartaToday = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(now);
    const match = ISO_DATE_RE.exec(jakartaToday);
    if (!match) return jakartaToday;
    const baseUtc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + daysOffset));
    return baseUtc.toISOString().slice(0, 10);
}

export async function isSystemSuperAdmin(roleId: number, db: Pick<PoolClient, 'query'>): Promise<boolean> {
    const res = await db.query(
        "SELECT 1 FROM roles WHERE id = $1 AND is_system = true AND lower(name) = 'super admin' LIMIT 1",
        [roleId]
    );
    return (res.rowCount || 0) > 0;
}

export async function getActorScopeConstraint(
    actor: AccessUser,
    db: Pick<PoolClient, 'query'>
): Promise<{ unrestricted: boolean; allowedAreaIds: number[] }> {
    if (await isSystemSuperAdmin(actor.role_id, db)) {
        return { unrestricted: true, allowedAreaIds: [] };
    }
    const scopeRes = await db.query(
        `SELECT DISTINCT a.id
         FROM role_area_scopes s
         JOIN inspection_working_areas a
           ON a.id = s.working_area_id OR lower(a.name) = lower(s.area_reference)
         WHERE s.role_id = $1`,
        [actor.role_id]
    );
    const rawCountRes = await db.query(
        'SELECT COUNT(*)::int AS cnt FROM role_area_scopes WHERE role_id = $1',
        [actor.role_id]
    );
    const hasExplicitScopes = (rawCountRes.rows[0]?.cnt || 0) > 0;
    if (!hasExplicitScopes) {
        return { unrestricted: true, allowedAreaIds: [] };
    }
    const allowedIds = scopeRes.rows.map((r: { id: number }) => r.id);
    const roleLower = (actor.role_name || '').trim().toLowerCase();
    const isNonOperator = !actor.workstation_bound && !roleLower.includes('operator');
    // Non-operator operational/QA roles (Admin QC, Supervisor, Leader, etc.) always see external/customer
    // vendor areas alongside their internal scopes so vendor Form C replacement requests & notifications are never hidden.
    if (isNonOperator && (await hasPlacementSchema(db))) {
        const extRes = await db.query(
            "SELECT id FROM inspection_working_areas WHERE is_active AND (area_type = 'external' OR site_plant = 'CUSTOMER')"
        );
        for (const row of extRes.rows as { id: number }[]) {
            if (!allowedIds.includes(row.id)) allowedIds.push(row.id);
        }
    }
    // Operators placed at CUSTOMER by Admin/SuperAdmin also gain access to their assigned customer area (or external customer areas)
    if (actor.plant === 'CUSTOMER' && (await hasPlacementSchema(db))) {
        const uRes = await db.query('SELECT customer_working_area_id FROM users WHERE id = $1', [actor.id]);
        const custAreaId = (uRes.rows[0]?.customer_working_area_id as number | null) ?? null;
        if (custAreaId) {
            if (!allowedIds.includes(custAreaId)) allowedIds.push(custAreaId);
        } else {
            const extRes = await db.query(
                "SELECT id FROM inspection_working_areas WHERE is_active AND (area_type = 'external' OR site_plant = 'CUSTOMER')"
            );
            for (const row of extRes.rows as { id: number }[]) {
                if (!allowedIds.includes(row.id)) allowedIds.push(row.id);
            }
        }
    }
    return {
        unrestricted: false,
        allowedAreaIds: allowedIds,
    };
}

export async function actorCanAccessAreaId(
    actor: AccessUser,
    areaId: number,
    db: Pick<PoolClient, 'query'>
): Promise<boolean> {
    const scope = await getActorScopeConstraint(actor, db);
    if (scope.unrestricted) return true;
    return scope.allowedAreaIds.includes(areaId);
}

export function isSmeCheckMethod(method: { code?: string; name?: string } | null | undefined): boolean {
    if (!method) return false;
    return (method.code || '').toUpperCase() === 'SME' || /\bsme\b/i.test(method.name || '');
}

export function canonicalInspectionHash(validated: ValidatedInspectionPayload): string {
    const normalized = {
        plant: validated.plant,
        working_date: validated.working_date,
        shift_id: validated.shift_id,
        inspection_type_id: validated.inspection_type_id,
        working_area_id: validated.working_area_id,
        qgate_id: validated.qgate_id,
        notes: validated.notes,
        lines: validated.lines.map((line) => ({
            method_id: line.method_id,
            part_variant_id: line.part_variant_id,
            subpart_id: line.subpart_id,
            total_ok: line.total_ok,
            total_ng: line.total_ng,
            total_instant_repair: line.total_instant_repair,
            ...(line.replacement && { replacement: line.replacement }),
            remarks: line.remarks,
            defects: [...line.defects]
                .sort((a, b) => a.ng_type_id - b.ng_type_id || (a.subpart_id || 0) - (b.subpart_id || 0))
                .map((d) => ({
                    ng_type_id: d.ng_type_id,
                    ng_qty: d.ng_qty,
                    repair_ok_qty: d.repair_ok_qty,
                    subpart_id: d.subpart_id,
                    specified_ng_part: d.specified_ng_part,
                })),
        })),
    };
    return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

interface AreaRow {
    id: number;
    name: string;
    area_type?: string;
    source_check_areas: string[];
    part_scope_mode: string;
    is_active: boolean;
    site_plant?: string;
}

interface PartRow {
    id: number;
    part_number: string;
    check_area_code: string;
    plant?: string;
    material_description: string;
    model: string;
    product_type: string;
    manufactured_by: string;
    customer: string;
    is_active: boolean;
}

export async function validateAndResolveInspectionPayload(
    actor: AccessUser,
    rawBody: unknown,
    db: Pick<PoolClient, 'query'>,
    options: {
        enforceAreaScope?: boolean;
        allowReplacementByReviewer?: boolean;
        uploadedPhotoCountsByLine?: Map<number, number>;
        uploadedPhotoCountsByDefect?: Map<string, number>;
        skipSmePhotoCheck?: boolean;
    } = {}
): Promise<ValidatedInspectionPayload> {
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        throw new InspectionValidationError('Payload inspeksi harus berupa objek JSON.');
    }

    const body = rawBody as Record<string, unknown>;
    const fieldErrors: InspectionFieldError[] = [];
    const enforceAreaScope = options.enforceAreaScope !== false;
    const hasExt = await hasSimplificationSchema(db);
    const useAutoSchedule = body.auto_schedule === true;

    // Optional offline original capture timestamp (within 30 days past .. 10 minutes future)
    let clientSubmittedAt: string | null = null;
    let scheduleReferenceDate = new Date();
    if (typeof body.client_submitted_at === 'string' && body.client_submitted_at.trim()) {
        const parsedTs = new Date(body.client_submitted_at.trim());
        const nowMs = Date.now();
        const maxPastMs = 30 * 24 * 60 * 60 * 1000;
        const maxFutureMs = 10 * 60 * 1000;
        if (!Number.isNaN(parsedTs.getTime()) && parsedTs.getTime() >= nowMs - maxPastMs && parsedTs.getTime() <= nowMs + maxFutureMs) {
            clientSubmittedAt = parsedTs.toISOString();
            scheduleReferenceDate = parsedTs;
        }
    }

    let workingDate: string | null;
    let shiftId: number | null;
    if (useAutoSchedule) {
        const sched = computeJakartaShiftAndWorkingDate(scheduleReferenceDate);
        workingDate = sched.working_date;
        const autoShiftRes = await db.query(
            'SELECT id FROM inspection_shifts WHERE is_active AND upper(code) = $1 ORDER BY sort_order ASC, id ASC LIMIT 1',
            [sched.shift_code]
        );
        shiftId = autoShiftRes.rows[0]?.id ?? null;
        if (!shiftId) {
            const fallbackShiftRes = await db.query(
                'SELECT id FROM inspection_shifts WHERE is_active ORDER BY sort_order ASC, id ASC LIMIT 1'
            );
            shiftId = fallbackShiftRes.rows[0]?.id ?? null;
        }
        if (!shiftId) {
            fieldErrors.push({ field: 'shift_id', message: 'Shift kerja aktif belum tersedia di Data Master.' });
        }
    } else {
        workingDate = validateIsoDateString(body.working_date);
        if (!workingDate) {
            fieldErrors.push({
                field: 'working_date',
                message: 'Tanggal kerja wajib berformat YYYY-MM-DD dan valid.',
            });
        } else {
            const maxDate = getJakartaDatePlusDays(2);
            if (workingDate < '2020-01-01' || workingDate > maxDate) {
                fieldErrors.push({
                    field: 'working_date',
                    message: `Tanggal kerja harus antara 2020-01-01 dan ${maxDate}.`,
                });
            }
        }

        shiftId = parseStrictPositiveInt(body.shift_id);
        if (!shiftId) {
            fieldErrors.push({ field: 'shift_id', message: 'Shift kerja wajib dipilih.' });
        }
    }

    const hasTypeValue =
        body.inspection_type_id !== undefined &&
        body.inspection_type_id !== null &&
        body.inspection_type_id !== '';
    const inspectionTypeId = hasTypeValue ? parseStrictPositiveInt(body.inspection_type_id) : null;
    if (!hasExt && !inspectionTypeId) {
        fieldErrors.push({ field: 'inspection_type_id', message: 'Jenis inspeksi wajib dipilih.' });
    } else if (hasTypeValue && !inspectionTypeId) {
        fieldErrors.push({ field: 'inspection_type_id', message: 'Jenis inspeksi tidak valid.' });
    }

    const hasQgateValue =
        body.qgate_id !== undefined && body.qgate_id !== null && body.qgate_id !== '';
    const qgateId = hasQgateValue ? parseStrictPositiveInt(body.qgate_id) : null;
    if (hasQgateValue && !qgateId) {
        fieldErrors.push({ field: 'qgate_id', message: 'QGate tidak valid.' });
    }

    const workingAreaId = parseStrictPositiveInt(body.working_area_id);
    if (!workingAreaId) {
        fieldErrors.push({ field: 'working_area_id', message: 'Area kerja wajib dipilih.' });
    }

    const notes = cleanText(body.notes, 1000);

    // Resolve header masters in parallel where valid IDs were provided
    const lockedPlant = getOperatorLockedPlant(actor);
    const gpsDetectedPlant = normalizePlantFilter(body.gps_detected_plant);
    const gpsAccuracyM =
        typeof body.gps_accuracy_m === 'number' &&
        Number.isFinite(body.gps_accuracy_m) &&
        body.gps_accuracy_m >= 0
            ? body.gps_accuracy_m
            : null;
    if (
        (lockedPlant === 'KIIC' || lockedPlant === 'GIIC') &&
        gpsDetectedPlant &&
        gpsDetectedPlant !== lockedPlant &&
        (gpsAccuracyM === null || gpsAccuracyM <= 3000)
    ) {
        return fail(
            403,
            `Lokasi perangkat terdeteksi di area ${gpsDetectedPlant}, sedangkan akun Operator Anda terdaftar khusus plant ${lockedPlant}. Input inspeksi di luar area ${lockedPlant} tidak diizinkan (kecuali akun penempatan Customer/Supplier).`
        );
    }
    let areaRow: AreaRow | null = null;
    if (workingAreaId) {
        const areaRes = await db.query(
            `SELECT id, name, area_type, source_check_areas, part_scope_mode, is_active${
                hasExt ? ', site_plant' : ''
            } FROM inspection_working_areas WHERE id = $1`,
            [workingAreaId]
        );
        areaRow = (areaRes.rows[0] as AreaRow | undefined) || null;
        if (!areaRow || !areaRow.is_active) {
            fieldErrors.push({
                field: 'working_area_id',
                message: 'Area kerja tidak ditemukan atau sudah tidak aktif.',
            });
        } else {
            if (enforceAreaScope) {
                const allowed = await actorCanAccessAreaId(actor, areaRow.id, db);
                if (!allowed) {
                    return fail(403, 'Anda tidak memiliki izin akses untuk area kerja tersebut.');
                }
            }
            if ((lockedPlant === 'KIIC' || lockedPlant === 'GIIC') && areaRow.site_plant && areaRow.site_plant !== lockedPlant) {
                return fail(
                    403,
                    `Akun Operator Anda terdaftar khusus plant ${lockedPlant}. Penginputan pada area plant ${areaRow.site_plant} tidak diizinkan.`
                );
            }
            if (lockedPlant === 'CUSTOMER' && areaRow.site_plant && areaRow.site_plant !== 'CUSTOMER' && areaRow.area_type !== 'external') {
                return fail(
                    403,
                    'Akun Operator penempatan Customer/Supplier hanya diizinkan menginput inspeksi pada area Customer/Supplier.'
                );
            }
        }
    }

    let shiftRow: { id: number; name: string; is_active: boolean } | null = null;
    if (shiftId) {
        const shiftRes = await db.query(
            'SELECT id, name, is_active FROM inspection_shifts WHERE id = $1',
            [shiftId]
        );
        shiftRow = shiftRes.rows[0] || null;
        if (!shiftRow || !shiftRow.is_active) {
            fieldErrors.push({ field: 'shift_id', message: 'Shift kerja tidak ditemukan atau tidak aktif.' });
        }
    }

    let typeRow: { id: number; name: string; is_active: boolean } | null = null;
    if (inspectionTypeId) {
        const typeRes = await db.query(
            'SELECT id, name, is_active FROM inspection_types WHERE id = $1',
            [inspectionTypeId]
        );
        typeRow = typeRes.rows[0] || null;
        if (!typeRow || !typeRow.is_active) {
            fieldErrors.push({
                field: 'inspection_type_id',
                message: 'Jenis inspeksi tidak ditemukan atau tidak aktif.',
            });
        }
    }

    let qgateRow: { id: number; name: string; plant: string; working_area_id: number | null; is_active: boolean } | null = null;
    if (hasExt) {
        if (qgateId) {
            const qgRes = await db.query(
                'SELECT id, name, plant, working_area_id, is_active FROM inspection_qgates WHERE id = $1',
                [qgateId]
            );
            qgateRow = qgRes.rows[0] || null;
            if (!qgateRow || !qgateRow.is_active) {
                fieldErrors.push({ field: 'qgate_id', message: 'QGate tidak ditemukan atau tidak aktif.' });
            } else {
                if ((lockedPlant === 'KIIC' || lockedPlant === 'GIIC') && qgateRow.plant !== lockedPlant) {
                    fieldErrors.push({
                        field: 'qgate_id',
                        message: `Akun Operator Anda terdaftar khusus plant ${lockedPlant}. Location "${qgateRow.name}" (${qgateRow.plant}) tidak dapat digunakan.`,
                    });
                }
                if (areaRow?.site_plant && areaRow.site_plant !== 'CUSTOMER' && qgateRow.plant !== areaRow.site_plant) {
                    fieldErrors.push({
                        field: 'qgate_id',
                        message: `QGate "${qgateRow.name}" (${qgateRow.plant}) tidak sesuai dengan plant area kerja (${areaRow.site_plant}).`,
                    });
                }
                if (qgateRow.working_area_id && areaRow && qgateRow.working_area_id !== areaRow.id) {
                    fieldErrors.push({
                        field: 'qgate_id',
                        message: `QGate "${qgateRow.name}" khusus untuk area kerja lain.`,
                    });
                }
            }
        } else if (!hasQgateValue) {
            const checkPlant =
                areaRow?.site_plant ||
                normalizePlacementPlantFilter(body.plant) ||
                (actor.plant === 'GIIC' ? 'GIIC' : actor.plant === 'CUSTOMER' ? 'CUSTOMER' : 'KIIC');
            const availableQgate = await db.query(
                `SELECT 1 FROM inspection_qgates
                 WHERE is_active
                   AND ($1 = 'CUSTOMER' OR plant = $1)
                   AND (working_area_id IS NULL OR working_area_id = $2)
                 LIMIT 1`,
                [checkPlant, areaRow?.id ?? 0]
            );
            if (availableQgate.rowCount) {
                fieldErrors.push({ field: 'qgate_id', message: 'QGate wajib dipilih terlebih dahulu.' });
            }
        }
    }

    const hasPlace = await hasPlacementSchema(db);
    const plant: PlacementPlant =
        lockedPlant ||
        (hasPlace
            ? actor.plant === 'CUSTOMER'
                ? 'CUSTOMER'
                : normalizePlacementPlantFilter(areaRow?.site_plant) ||
                  normalizePlacementPlantFilter(body.plant) ||
                  (actor.plant === 'GIIC' ? 'GIIC' : 'KIIC')
            : normalizePlantFilter(body.plant) ||
              normalizePlantFilter(areaRow?.site_plant) ||
              (actor.plant === 'GIIC' ? 'GIIC' : 'KIIC'));

    if (!Array.isArray(body.lines) || body.lines.length === 0) {
        fieldErrors.push({ field: 'lines', message: 'Minimal 1 part inspeksi wajib diisi.' });
    } else if (body.lines.length > MAX_LINES) {
        fieldErrors.push({
            field: 'lines',
            message: `Maksimal ${MAX_LINES} baris part dalam satu batch inspeksi.`,
        });
    }

    const rawLines = Array.isArray(body.lines) ? body.lines.slice(0, MAX_LINES) : [];
    const requestedPartIds = new Set<number>();
    const requestedMethodIds = new Set<number>();
    const requestedNgTypeIds = new Set<number>();
    const requestedSubpartIds = new Set<number>();
    const requestedOriginAreaIds = new Set<number>();

    for (const rawLine of rawLines) {
        if (!rawLine || typeof rawLine !== 'object') continue;
        const l = rawLine as Record<string, unknown>;
        const pId = parseStrictPositiveInt(l.part_variant_id);
        const mId = parseStrictPositiveInt(l.method_id);
        const spId = parseStrictPositiveInt(l.subpart_id);
        if (pId) requestedPartIds.add(pId);
        if (mId) requestedMethodIds.add(mId);
        if (spId) requestedSubpartIds.add(spId);
        if (Array.isArray(l.defects)) {
            for (const rawDef of l.defects.slice(0, MAX_DEFECTS_PER_LINE)) {
                if (!rawDef || typeof rawDef !== 'object') continue;
                const dObj = rawDef as Record<string, unknown>;
                const ngId = parseStrictPositiveInt(dObj.ng_type_id);
                const defSpId = parseStrictPositiveInt(dObj.subpart_id);
                const origAreaId = parseStrictPositiveInt(dObj.origin_area_id);
                if (ngId) requestedNgTypeIds.add(ngId);
                if (defSpId) requestedSubpartIds.add(defSpId);
                if (origAreaId) requestedOriginAreaIds.add(origAreaId);
            }
        }
    }

    const partsRes = requestedPartIds.size
        ? await db.query(
              `SELECT id, part_number, check_area_code, ${hasExt ? 'plant, ' : ''}material_description, model,
                      product_type, manufactured_by, customer, is_active
               FROM part_variants WHERE id = ANY($1::int[])`,
              [[...requestedPartIds]]
          )
        : { rows: [] };
    const partAreasRes =
        requestedPartIds.size && areaRow
            ? await db.query(
                  'SELECT part_variant_id FROM part_variant_areas WHERE working_area_id = $1 AND part_variant_id = ANY($2::int[])',
                  [areaRow.id, [...requestedPartIds]]
              )
            : { rows: [] };
    const methodsRes = requestedMethodIds.size
        ? await db.query('SELECT id, code, name, is_active FROM inspection_methods WHERE id = ANY($1::int[])', [
              [...requestedMethodIds],
          ])
        : { rows: [] };
    const ngTypesRes = requestedNgTypeIds.size
        ? await db.query('SELECT id, name, is_active FROM ng_types WHERE id = ANY($1::int[])', [
              [...requestedNgTypeIds],
          ])
        : { rows: [] };
    const subpartsRes =
        hasExt && requestedSubpartIds.size
            ? await db.query('SELECT id, name, plant, is_active FROM subparts WHERE id = ANY($1::int[])', [
                  [...requestedSubpartIds],
              ])
            : { rows: [] };

    const partMap = new Map<number, PartRow>((partsRes.rows as PartRow[]).map((p) => [p.id, p]));
    const partInAreaSet = new Set<number>(
        (partAreasRes.rows as { part_variant_id: number }[]).map((r) => r.part_variant_id)
    );
    const sourceCheckSet = new Set<string>(
        (areaRow?.source_check_areas || []).map((c) => c.trim().toUpperCase())
    );
    const methodMap = new Map<number, { id: number; code: string; name: string; is_active: boolean }>(
        (methodsRes.rows as { id: number; code: string; name: string; is_active: boolean }[]).map((m) => [m.id, m])
    );
    const ngTypeMap = new Map<number, { id: number; name: string; is_active: boolean }>(
        (ngTypesRes.rows as { id: number; name: string; is_active: boolean }[]).map((n) => [n.id, n])
    );
    const subpartMap = new Map<number, { id: number; name: string; plant: string; is_active: boolean }>(
        (subpartsRes.rows as { id: number; name: string; plant: string; is_active: boolean }[]).map((s) => [s.id, s])
    );

    const originAreaMap = new Map<number, { id: number; name: string }>();
    const ngDefaultOriginMap = new Map<number, { id: number; name: string }>();
    if (requestedOriginAreaIds.size) {
        const oaRes = await db.query(
            'SELECT id, name FROM inspection_working_areas WHERE id = ANY($1::int[])',
            [[...requestedOriginAreaIds]]
        );
        for (const row of oaRes.rows as { id: number; name: string }[]) {
            originAreaMap.set(row.id, row);
        }
    }
    if (requestedNgTypeIds.size && (plant === 'KIIC' || plant === 'GIIC')) {
        try {
            const defOrigRes = await db.query(
                `SELECT d.ng_type_id, a.id AS area_id, a.name AS area_name
                 FROM ng_type_origin_defaults d
                 JOIN inspection_working_areas a ON a.id = d.origin_area_id
                 WHERE d.plant = $1 AND d.ng_type_id = ANY($2::int[])`,
                [plant, [...requestedNgTypeIds]]
            );
            for (const row of defOrigRes.rows as { ng_type_id: number; area_id: number; area_name: string }[]) {
                ngDefaultOriginMap.set(row.ng_type_id, { id: row.area_id, name: row.area_name });
            }
        } catch {
            // Optional table before Migration 023
        }
    }

    const validatedLines: ValidatedLine[] = [];

    let canReplace = false;
    if (rawLines.some((row) => row?.replacement != null)) {
        const roleLower = (actor.role_name || '').trim().toLowerCase();
        const isNonOpActor = !actor.workstation_bound && !roleLower.includes('operator');
        if (options.allowReplacementByReviewer || (await isSystemSuperAdmin(actor.role_id, db))) {
            canReplace = true;
        } else if (actor.plant === 'CUSTOMER' && areaRow && (await hasPlacementSchema(db))) {
            const custAreaId = (
                await db.query('SELECT customer_working_area_id FROM users WHERE id = $1', [actor.id])
            ).rows[0]?.customer_working_area_id as number | null | undefined;
            if (custAreaId) {
                canReplace = custAreaId === areaRow.id;
            } else {
                canReplace = areaRow.site_plant === 'CUSTOMER' || areaRow.area_type === 'external';
            }
        } else if (
            isNonOpActor &&
            areaRow &&
            (areaRow.site_plant === 'CUSTOMER' || areaRow.area_type === 'external')
        ) {
            canReplace = true;
        }
    }

    for (let i = 0; i < rawLines.length; i++) {
        const rawLine = rawLines[i];
        if (!rawLine || typeof rawLine !== 'object' || Array.isArray(rawLine)) {
            fieldErrors.push({
                field: 'line',
                lineIndex: i,
                message: `Baris part #${i + 1} harus berupa objek.`,
            });
            continue;
        }

        const l = rawLine as Record<string, unknown>;
        const methodId = parseStrictPositiveInt(l.method_id);
        const method = methodId ? methodMap.get(methodId) : undefined;
        if (!methodId || !method || !method.is_active) {
            fieldErrors.push({
                field: 'method_id',
                lineIndex: i,
                message: 'Metode cek wajib dipilih dan aktif.',
            });
        }

        const partId = parseStrictPositiveInt(l.part_variant_id);
        const part = partId ? partMap.get(partId) : undefined;
        if (!partId || !part || !part.is_active) {
            fieldErrors.push({
                field: 'part_variant_id',
                lineIndex: i,
                message: 'Part number wajib dipilih dari Data Master yang aktif.',
            });
        } else if ((lockedPlant === 'KIIC' || lockedPlant === 'GIIC') && part.plant && part.plant !== lockedPlant) {
            fieldErrors.push({
                field: 'part_variant_id',
                lineIndex: i,
                message: `Part "${part.part_number}" terdaftar untuk plant ${part.plant}, sedangkan akun Operator Anda khusus plant ${lockedPlant}.`,
            });
        } else if (areaRow && areaRow.is_active && areaRow.part_scope_mode !== 'all_active') {
            const matchesMapping =
                partInAreaSet.has(part.id) || sourceCheckSet.has(part.check_area_code.toUpperCase());
            if (!matchesMapping) {
                fieldErrors.push({
                    field: 'part_variant_id',
                    lineIndex: i,
                    message: `Part "${part.part_number}" tidak terdaftar untuk area kerja "${areaRow.name}".`,
                });
            }
        }

        const hasSubpartValue =
            l.subpart_id !== undefined && l.subpart_id !== null && l.subpart_id !== '';
        const subpartId = hasSubpartValue ? parseStrictPositiveInt(l.subpart_id) : null;
        let subpartRow: { id: number; name: string; plant: string; is_active: boolean } | null = null;
        if (hasExt && hasSubpartValue) {
            if (!subpartId) {
                fieldErrors.push({
                    field: 'subpart_id',
                    lineIndex: i,
                    message: 'Subpart tidak valid.',
                });
            } else {
                subpartRow = subpartMap.get(subpartId) || null;
                if (!subpartRow || !subpartRow.is_active) {
                    fieldErrors.push({
                        field: 'subpart_id',
                        lineIndex: i,
                        message: 'Subpart tidak ditemukan atau tidak aktif.',
                    });
                }
            }
        }

        const keepPhotoIds = Array.isArray(l.keep_photo_ids)
            ? [...new Set(l.keep_photo_ids.map(parseStrictPositiveInt).filter((n): n is number => n !== null))]
            : [];
        const stagedPhotos: StagedPhotoMeta[] = Array.isArray(l.staged_photos)
            ? l.staged_photos.filter(
                  (s): s is StagedPhotoMeta =>
                      Boolean(s && typeof s === 'object' && typeof (s as StagedPhotoMeta).staged_rel_path === 'string')
              )
            : [];
        const uploadedCount = options.uploadedPhotoCountsByLine?.get(i) || 0;
        const totalPhotoCount = uploadedCount + keepPhotoIds.length + stagedPhotos.length;
        const isSme = isSmeCheckMethod(method);

        if (totalPhotoCount > MAX_INSPECTION_PHOTOS_PER_LINE) {
            fieldErrors.push({
                field: 'photos',
                lineIndex: i,
                message: `Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto per baris part.`,
            });
        }
        if (isSme && !options.skipSmePhotoCheck && totalPhotoCount < 1) {
            fieldErrors.push({
                field: 'photos',
                lineIndex: i,
                message: 'Metode SME Check wajib mengunggah minimal 1 foto (maksimal 3 foto, maks. 1 MB/foto).',
            });
        }

        const totalOk = isSme ? 0 : parseStrictNonNegInt(l.total_ok);
        if (totalOk === null) {
            fieldErrors.push({
                field: 'total_ok',
                lineIndex: i,
                message: 'Total OK harus berupa bilangan bulat >= 0.',
            });
        }

        const totalNg = isSme ? 0 : parseStrictNonNegInt(l.total_ng);
        if (totalNg === null) {
            fieldErrors.push({
                field: 'total_ng',
                lineIndex: i,
                message: 'Total NG harus berupa bilangan bulat >= 0.',
            });
        }

        const totalRepair = isSme
            ? 0
            : l.total_instant_repair === undefined || l.total_instant_repair === null
              ? 0
              : parseStrictNonNegInt(l.total_instant_repair);
        if (totalRepair === null) {
            fieldErrors.push({
                field: 'total_instant_repair',
                lineIndex: i,
                message: 'Total OK setelah perbaikan harus berupa bilangan bulat >= 0.',
            });
        }

        if (!isSme && totalOk !== null && totalNg !== null && totalOk + totalNg <= 0) {
            fieldErrors.push({
                field: 'total_ok',
                lineIndex: i,
                message: 'Minimal 1 unit harus diperiksa (Total OK + Total NG > 0).',
            });
        }

        if (totalNg !== null && totalRepair !== null && totalRepair > totalNg) {
            fieldErrors.push({
                field: 'total_instant_repair',
                lineIndex: i,
                message: `Total OK setelah perbaikan (${totalRepair}) tidak boleh melebihi Total NG (${totalNg}).`,
            });
        }

        const remarks = cleanText(l.remarks, 500);
        const replacement = parseReplacement(l.replacement, canReplace, totalNg, totalRepair);
        if (l.replacement != null && !replacement) {
            fieldErrors.push({
                field: 'replacement',
                lineIndex: i,
                message: !canReplace
                    ? 'Anda tidak berhak mengisi Bagian C di area ini.'
                    : 'Periksa Bagian C. Permintaan pengganti membutuhkan Total NG > 0, Qty pengganti minimal 1 (boleh melebihi Total NG), dan jenis NG maksimal 100 karakter.',
            });
        }
        const rawDefects = isSme ? [] : l.defects === undefined ? [] : l.defects;
        if (!Array.isArray(rawDefects)) {
            fieldErrors.push({
                field: 'defects',
                lineIndex: i,
                message: 'Rincian NG harus berupa daftar.',
            });
            continue;
        }
        if (rawDefects.length > MAX_DEFECTS_PER_LINE) {
            fieldErrors.push({
                field: 'defects',
                lineIndex: i,
                message: `Maksimal ${MAX_DEFECTS_PER_LINE} jenis NG per part.`,
            });
            continue;
        }

        const validatedDefects: ValidatedDefect[] = [];
        const seenDefectKeys = new Set<string>();
        let sumNgQty = 0;
        let sumRepairQty = 0;

        for (let dIdx = 0; dIdx < rawDefects.length; dIdx++) {
            const rawDef = rawDefects[dIdx];
            if (!rawDef || typeof rawDef !== 'object' || Array.isArray(rawDef)) {
                fieldErrors.push({
                    field: 'defects',
                    lineIndex: i,
                    defectIndex: dIdx,
                    message: 'Baris detail NG harus berupa objek.',
                });
                continue;
            }
            const d = rawDef as Record<string, unknown>;
            const ngTypeId = parseStrictPositiveInt(d.ng_type_id);
            const ngType = ngTypeId ? ngTypeMap.get(ngTypeId) : undefined;

            const hasDefSpVal =
                d.subpart_id !== undefined && d.subpart_id !== null && d.subpart_id !== '';
            const defSubpartId = hasDefSpVal ? parseStrictPositiveInt(d.subpart_id) : null;
            let defSubpartRow: { id: number; name: string; plant: string; is_active: boolean } | null = null;
            if (hasExt && hasDefSpVal) {
                if (!defSubpartId) {
                    fieldErrors.push({
                        field: 'subpart_id',
                        lineIndex: i,
                        defectIndex: dIdx,
                        message: 'Spesifik Part NG tidak valid.',
                    });
                } else {
                    defSubpartRow = subpartMap.get(defSubpartId) || null;
                    if (!defSubpartRow || !defSubpartRow.is_active) {
                        fieldErrors.push({
                            field: 'subpart_id',
                            lineIndex: i,
                            defectIndex: dIdx,
                            message: 'Spesifik Part NG tidak ditemukan atau sudah tidak aktif.',
                        });
                    }
                }
            }

            const dedupKey = `${ngTypeId || 0}:${defSubpartRow?.id || 0}`;
            if (!ngTypeId || !ngType || !ngType.is_active) {
                fieldErrors.push({
                    field: 'ng_type_id',
                    lineIndex: i,
                    defectIndex: dIdx,
                    message: 'Jenis NG wajib dipilih dan aktif.',
                });
            } else if (seenDefectKeys.has(dedupKey)) {
                fieldErrors.push({
                    field: 'ng_type_id',
                    lineIndex: i,
                    defectIndex: dIdx,
                    message: defSubpartRow
                        ? `Kombinasi Jenis NG "${ngType.name}" pada Spesifik Part NG "${defSubpartRow.name}" sudah ada di baris ini.`
                        : `Jenis NG "${ngType.name}" tidak boleh duplikat pada part yang sama (atau pilih Spesifik Part NG yang berbeda).`,
                });
            } else {
                seenDefectKeys.add(dedupKey);
            }

            const ngQty = parseStrictNonNegInt(d.ng_qty);
            if (ngQty === null || ngQty <= 0) {
                fieldErrors.push({
                    field: 'ng_qty',
                    lineIndex: i,
                    defectIndex: dIdx,
                    message: 'Jumlah NG per defect harus bilangan bulat minimal 1.',
                });
            }

            const repairOkQty =
                d.repair_ok_qty === undefined || d.repair_ok_qty === null
                    ? 0
                    : parseStrictNonNegInt(d.repair_ok_qty);
            if (repairOkQty === null) {
                fieldErrors.push({
                    field: 'repair_ok_qty',
                    lineIndex: i,
                    defectIndex: dIdx,
                    message: 'Jumlah perbaikan defect harus bilangan bulat >= 0.',
                });
            } else if (ngQty !== null && repairOkQty > ngQty) {
                fieldErrors.push({
                    field: 'repair_ok_qty',
                    lineIndex: i,
                    defectIndex: dIdx,
                    message: `Jumlah perbaikan (${repairOkQty}) tidak boleh melebihi jumlah NG (${ngQty}).`,
                });
            }

            const defKeepPhotoIds = Array.isArray(d.keep_photo_ids)
                ? [...new Set(d.keep_photo_ids.map(parseStrictPositiveInt).filter((n): n is number => n !== null))]
                : [];
            const defStagedPhotos: StagedPhotoMeta[] = Array.isArray(d.staged_photos)
                ? d.staged_photos.filter(
                      (s): s is StagedPhotoMeta =>
                          Boolean(s && typeof s === 'object' && typeof (s as StagedPhotoMeta).staged_rel_path === 'string')
                  )
                : [];
            const defUploadedCount = options.uploadedPhotoCountsByDefect?.get(`${i}:${dIdx}`) || 0;
            const defTotalPhotoCount = defUploadedCount + defKeepPhotoIds.length + defStagedPhotos.length;
            if (defTotalPhotoCount > MAX_INSPECTION_PHOTOS_PER_DEFECT) {
                fieldErrors.push({
                    field: 'photos',
                    lineIndex: i,
                    defectIndex: dIdx,
                    message: `Maksimal ${MAX_INSPECTION_PHOTOS_PER_DEFECT} foto untuk setiap detail NG.`,
                });
            }

            if (ngQty !== null) sumNgQty += ngQty;
            if (repairOkQty !== null) sumRepairQty += repairOkQty;

            const specifiedText =
                cleanText(d.specified_ng_part, 200) || (defSubpartRow ? defSubpartRow.name : '');

            const reqOriginId = parseStrictPositiveInt(d.origin_area_id);
            const resolvedOrigin = reqOriginId
                ? originAreaMap.get(reqOriginId) || null
                : ngType
                  ? ngDefaultOriginMap.get(ngType.id) || null
                  : null;
            const rawDisp = typeof d.disposition === 'string' ? d.disposition.trim().toUpperCase() : '';
            const validDispositions = new Set<DefectDisposition>([
                'UNSPECIFIED',
                'SCRAP',
                'REWORK',
                'SORTING',
                'CONCESSION',
            ]);
            const disposition: DefectDisposition = validDispositions.has(rawDisp as DefectDisposition)
                ? (rawDisp as DefectDisposition)
                : ngQty !== null && repairOkQty !== null && ngQty > 0 && repairOkQty === ngQty
                  ? 'REWORK'
                  : 'UNSPECIFIED';

            if (ngType && ngQty !== null && repairOkQty !== null) {
                validatedDefects.push({
                    ng_type_id: ngType.id,
                    ng_type_name_snapshot: ngType.name,
                    ng_qty: ngQty,
                    repair_ok_qty: repairOkQty,
                    subpart_id: defSubpartRow ? defSubpartRow.id : null,
                    subpart_name_snapshot: defSubpartRow ? defSubpartRow.name : '',
                    specified_ng_part: specifiedText,
                    origin_area_id: resolvedOrigin ? resolvedOrigin.id : null,
                    origin_area_name_snapshot: resolvedOrigin ? resolvedOrigin.name : '',
                    disposition,
                    keep_photo_ids: defKeepPhotoIds,
                    staged_photos: defStagedPhotos,
                });
            }
        }

        if (totalNg === 0 && rawDefects.length > 0) {
            fieldErrors.push({
                field: 'defects',
                lineIndex: i,
                message: 'Rincian NG harus dikosongkan jika Total NG bernilai 0.',
            });
        } else if (totalNg !== null && totalNg > 0) {
            if (rawDefects.length === 0) {
                fieldErrors.push({
                    field: 'defects',
                    lineIndex: i,
                    message: 'Rincian jenis NG wajib diisi ketika Total NG lebih dari 0.',
                });
            } else if (sumNgQty !== totalNg) {
                fieldErrors.push({
                    field: 'defects',
                    lineIndex: i,
                    message: `Jumlah rincian NG (${sumNgQty}) harus sama persis dengan Total NG (${totalNg}).`,
                });
            }
            if (totalRepair !== null && sumRepairQty !== totalRepair && rawDefects.length > 0) {
                fieldErrors.push({
                    field: 'total_instant_repair',
                    lineIndex: i,
                    message: `Total perbaikan per jenis NG (${sumRepairQty}) harus sama dengan Total OK setelah perbaikan (${totalRepair}).`,
                });
            }
        }

        if (method && part && totalOk !== null && totalNg !== null && totalRepair !== null) {
            const isFirstPass = l.is_first_pass === undefined ? true : Boolean(l.is_first_pass);
            const lotNo = cleanText(l.lot_no, 80);
            const kanbanId = cleanText(l.kanban_id, 80);
            const doNumber = cleanText(l.do_number, 80);
            validatedLines.push({
                line_order: i + 1,
                method_id: method.id,
                method_name_snapshot: method.name,
                is_sme_check: isSme,
                part_variant_id: part.id,
                part_number: part.part_number,
                part_name: part.material_description,
                model: part.model,
                product_type: part.product_type,
                manufactured_by: part.manufactured_by,
                customer: part.customer,
                subpart_id: subpartRow ? subpartRow.id : null,
                subpart_name_snapshot: subpartRow ? subpartRow.name : '',
                total_ok: totalOk,
                total_ng: totalNg,
                total_instant_repair: totalRepair,
                is_first_pass: isFirstPass,
                lot_no: lotNo,
                kanban_id: kanbanId,
                do_number: doNumber,
                replacement,
                remarks,
                defects: validatedDefects,
                keep_photo_ids: keepPhotoIds,
                staged_photos: stagedPhotos,
            });
        }
    }

    if (fieldErrors.length > 0 || !workingDate || !shiftRow || (!hasExt && !typeRow) || !areaRow) {
        const summaryMsg =
            fieldErrors[0]?.message || 'Data inspeksi belum lengkap atau tidak valid.';
        throw new InspectionValidationError(summaryMsg, fieldErrors);
    }

    return {
        plant,
        working_date: workingDate,
        shift_id: shiftRow.id,
        shift_name_snapshot: shiftRow.name,
        inspection_type_id: typeRow ? typeRow.id : null,
        inspection_type_name_snapshot: typeRow ? typeRow.name : '',
        working_area_id: areaRow.id,
        working_area_name_snapshot: areaRow.name,
        qgate_id: qgateRow ? qgateRow.id : null,
        qgate_name_snapshot: qgateRow ? qgateRow.name : '',
        client_submitted_at: clientSubmittedAt,
        notes,
        lines: validatedLines,
    };
}
