import { createHash } from 'crypto';
import type { PoolClient } from 'pg';
import type { AccessUser } from '../access/repository';
import { AccessError, fail } from '../access/administration';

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

export interface ValidatedDefect {
    ng_type_id: number;
    ng_type_name_snapshot: string;
    ng_qty: number;
    repair_ok_qty: number;
    specified_ng_part: string;
}

export interface ValidatedLine {
    line_order: number;
    method_id: number;
    method_name_snapshot: string;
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
    defects: ValidatedDefect[];
}

export interface ValidatedInspectionPayload {
    working_date: string;
    shift_id: number;
    shift_name_snapshot: string;
    inspection_type_id: number;
    inspection_type_name_snapshot: string;
    working_area_id: number;
    working_area_name_snapshot: string;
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
    return {
        unrestricted: false,
        allowedAreaIds: scopeRes.rows.map((r: { id: number }) => r.id),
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

export function canonicalInspectionHash(validated: ValidatedInspectionPayload): string {
    const normalized = {
        working_date: validated.working_date,
        shift_id: validated.shift_id,
        inspection_type_id: validated.inspection_type_id,
        working_area_id: validated.working_area_id,
        notes: validated.notes,
        lines: validated.lines.map((line) => ({
            method_id: line.method_id,
            part_variant_id: line.part_variant_id,
            total_ok: line.total_ok,
            total_ng: line.total_ng,
            total_instant_repair: line.total_instant_repair,
            remarks: line.remarks,
            defects: [...line.defects]
                .sort((a, b) => a.ng_type_id - b.ng_type_id)
                .map((d) => ({
                    ng_type_id: d.ng_type_id,
                    ng_qty: d.ng_qty,
                    repair_ok_qty: d.repair_ok_qty,
                    specified_ng_part: d.specified_ng_part,
                })),
        })),
    };
    return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

interface AreaRow {
    id: number;
    name: string;
    source_check_areas: string[];
    part_scope_mode: string;
    is_active: boolean;
}

interface PartRow {
    id: number;
    part_number: string;
    check_area_code: string;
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
    options: { enforceAreaScope?: boolean } = {}
): Promise<ValidatedInspectionPayload> {
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        throw new InspectionValidationError('Payload inspeksi harus berupa objek JSON.');
    }

    const body = rawBody as Record<string, unknown>;
    const fieldErrors: InspectionFieldError[] = [];
    const enforceAreaScope = options.enforceAreaScope !== false;

    const workingDate = validateIsoDateString(body.working_date);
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

    const shiftId = parseStrictPositiveInt(body.shift_id);
    if (!shiftId) {
        fieldErrors.push({ field: 'shift_id', message: 'Shift kerja wajib dipilih.' });
    }

    const inspectionTypeId = parseStrictPositiveInt(body.inspection_type_id);
    if (!inspectionTypeId) {
        fieldErrors.push({ field: 'inspection_type_id', message: 'Jenis inspeksi wajib dipilih.' });
    }

    const workingAreaId = parseStrictPositiveInt(body.working_area_id);
    if (!workingAreaId) {
        fieldErrors.push({ field: 'working_area_id', message: 'Area kerja wajib dipilih.' });
    }

    const notes = cleanText(body.notes, 1000);

    // Resolve header masters in parallel where valid IDs were provided
    let areaRow: AreaRow | null = null;
    if (workingAreaId) {
        const areaRes = await db.query(
            'SELECT id, name, source_check_areas, part_scope_mode, is_active FROM inspection_working_areas WHERE id = $1',
            [workingAreaId]
        );
        areaRow = (areaRes.rows[0] as AreaRow | undefined) || null;
        if (!areaRow || !areaRow.is_active) {
            fieldErrors.push({
                field: 'working_area_id',
                message: 'Area kerja tidak ditemukan atau sudah tidak aktif.',
            });
        } else if (enforceAreaScope) {
            const allowed = await actorCanAccessAreaId(actor, areaRow.id, db);
            if (!allowed) {
                return fail(403, 'Anda tidak memiliki izin akses untuk area kerja tersebut.');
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

    for (const rawLine of rawLines) {
        if (!rawLine || typeof rawLine !== 'object') continue;
        const l = rawLine as Record<string, unknown>;
        const pId = parseStrictPositiveInt(l.part_variant_id);
        const mId = parseStrictPositiveInt(l.method_id);
        if (pId) requestedPartIds.add(pId);
        if (mId) requestedMethodIds.add(mId);
        if (Array.isArray(l.defects)) {
            for (const rawDef of l.defects.slice(0, MAX_DEFECTS_PER_LINE)) {
                if (!rawDef || typeof rawDef !== 'object') continue;
                const ngId = parseStrictPositiveInt((rawDef as Record<string, unknown>).ng_type_id);
                if (ngId) requestedNgTypeIds.add(ngId);
            }
        }
    }

    const partsRes = requestedPartIds.size
        ? await db.query(
              `SELECT id, part_number, check_area_code, material_description, model,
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
        ? await db.query('SELECT id, name, is_active FROM inspection_methods WHERE id = ANY($1::int[])', [
              [...requestedMethodIds],
          ])
        : { rows: [] };
    const ngTypesRes = requestedNgTypeIds.size
        ? await db.query('SELECT id, name, is_active FROM ng_types WHERE id = ANY($1::int[])', [
              [...requestedNgTypeIds],
          ])
        : { rows: [] };

    const partMap = new Map<number, PartRow>((partsRes.rows as PartRow[]).map((p) => [p.id, p]));
    const partInAreaSet = new Set<number>(
        (partAreasRes.rows as { part_variant_id: number }[]).map((r) => r.part_variant_id)
    );
    const sourceCheckSet = new Set<string>(
        (areaRow?.source_check_areas || []).map((c) => c.trim().toUpperCase())
    );
    const methodMap = new Map<number, { id: number; name: string; is_active: boolean }>(
        (methodsRes.rows as { id: number; name: string; is_active: boolean }[]).map((m) => [m.id, m])
    );
    const ngTypeMap = new Map<number, { id: number; name: string; is_active: boolean }>(
        (ngTypesRes.rows as { id: number; name: string; is_active: boolean }[]).map((n) => [n.id, n])
    );

    const validatedLines: ValidatedLine[] = [];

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

        const totalOk = parseStrictNonNegInt(l.total_ok);
        if (totalOk === null) {
            fieldErrors.push({
                field: 'total_ok',
                lineIndex: i,
                message: 'Total OK harus berupa bilangan bulat >= 0.',
            });
        }

        const totalNg = parseStrictNonNegInt(l.total_ng);
        if (totalNg === null) {
            fieldErrors.push({
                field: 'total_ng',
                lineIndex: i,
                message: 'Total NG harus berupa bilangan bulat >= 0.',
            });
        }

        const totalRepair =
            l.total_instant_repair === undefined || l.total_instant_repair === null
                ? 0
                : parseStrictNonNegInt(l.total_instant_repair);
        if (totalRepair === null) {
            fieldErrors.push({
                field: 'total_instant_repair',
                lineIndex: i,
                message: 'Total OK setelah perbaikan harus berupa bilangan bulat >= 0.',
            });
        }

        if (totalOk !== null && totalNg !== null && totalOk + totalNg <= 0) {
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
        const rawDefects = l.defects === undefined ? [] : l.defects;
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
        const seenNgIds = new Set<number>();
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
            if (!ngTypeId || !ngType || !ngType.is_active) {
                fieldErrors.push({
                    field: 'ng_type_id',
                    lineIndex: i,
                    defectIndex: dIdx,
                    message: 'Jenis NG wajib dipilih dan aktif.',
                });
            } else if (seenNgIds.has(ngTypeId)) {
                fieldErrors.push({
                    field: 'ng_type_id',
                    lineIndex: i,
                    defectIndex: dIdx,
                    message: `Jenis NG "${ngType.name}" tidak boleh duplikat pada part yang sama.`,
                });
            } else {
                seenNgIds.add(ngTypeId);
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

            if (ngQty !== null) sumNgQty += ngQty;
            if (repairOkQty !== null) sumRepairQty += repairOkQty;

            if (ngType && ngQty !== null && repairOkQty !== null) {
                validatedDefects.push({
                    ng_type_id: ngType.id,
                    ng_type_name_snapshot: ngType.name,
                    ng_qty: ngQty,
                    repair_ok_qty: repairOkQty,
                    specified_ng_part: cleanText(d.specified_ng_part, 200),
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
            validatedLines.push({
                line_order: i + 1,
                method_id: method.id,
                method_name_snapshot: method.name,
                part_variant_id: part.id,
                part_number: part.part_number,
                part_name: part.material_description,
                model: part.model,
                product_type: part.product_type,
                manufactured_by: part.manufactured_by,
                customer: part.customer,
                total_ok: totalOk,
                total_ng: totalNg,
                total_instant_repair: totalRepair,
                remarks,
                defects: validatedDefects,
            });
        }
    }

    if (fieldErrors.length > 0 || !workingDate || !shiftRow || !typeRow || !areaRow) {
        const summaryMsg =
            fieldErrors[0]?.message || 'Data inspeksi belum lengkap atau tidak valid.';
        throw new InspectionValidationError(summaryMsg, fieldErrors);
    }

    return {
        working_date: workingDate,
        shift_id: shiftRow.id,
        shift_name_snapshot: shiftRow.name,
        inspection_type_id: typeRow.id,
        inspection_type_name_snapshot: typeRow.name,
        working_area_id: areaRow.id,
        working_area_name_snapshot: areaRow.name,
        notes,
        lines: validatedLines,
    };
}
