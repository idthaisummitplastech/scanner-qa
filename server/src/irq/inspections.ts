import type { Pool, PoolClient } from 'pg';
import { pool as defaultPool } from '../db';
import type { AccessUser } from '../access/repository';
import { audit, fail as adminFail } from '../access/administration';

function fail(status: number, message: string): never {
    adminFail(status, message);
    throw new Error(message);
}
import { hasPermission } from '../access/catalog';
import {
    InspectionValidationError,
    ValidatedInspectionPayload,
    actorCanAccessAreaId,
    canonicalInspectionHash,
    cleanText,
    getActorScopeConstraint,
    isSystemSuperAdmin,
    parseStrictPositiveInt,
    validateAndResolveInspectionPayload,
    validateIsoDateString,
    validateReason,
    validateUuid,
} from './validation';

const OPERATOR_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface InspectionDefectRecord {
    id: number;
    ng_type_id: number;
    ng_type_name: string;
    ng_qty: number;
    repair_ok_qty: number;
    specified_ng_part: string;
}

export interface InspectionLineRecord {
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
    defects: InspectionDefectRecord[];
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
    lines: InspectionLineRecord[];
    pending_edit_request: InspectionEditRequestSummary | null;
    edit_requests_history: InspectionEditRequestSummary[];
    capabilities: {
        can_request_edit: boolean;
        can_edit_direct: boolean;
        can_delete: boolean;
        can_restore: boolean;
        edit_window_expires_at: string;
        edit_block_reason: string | null;
    };
}

function toNormalizedInputPayload(validated: ValidatedInspectionPayload) {
    return {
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
            defects: line.defects.map((d) => ({
                ng_type_id: d.ng_type_id,
                ng_qty: d.ng_qty,
                repair_ok_qty: d.repair_ok_qty,
                specified_ng_part: d.specified_ng_part,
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
    const batchRes = await db.query(
        `SELECT b.id, b.receipt_code, to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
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
                l.total_ok, l.total_ng, l.total_instant_repair, l.remarks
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
        total_ok: l.total_ok,
        total_ng: l.total_ng,
        total_instant_repair: l.total_instant_repair,
        remarks: l.remarks,
        defects: defectsByLine.get(l.id as number) || [],
    }));

    return {
        ...b,
        totals: summarizeLines(linesRes.rows as { total_ok: number; total_ng: number; total_instant_repair: number }[]),
        lines,
    };
}

async function insertValidatedLines(
    batchId: number,
    lines: ValidatedInspectionPayload['lines'],
    db: Pick<PoolClient, 'query'>
) {
    for (const line of lines) {
        const lineRes = await db.query(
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
        for (const defect of line.defects) {
            await db.query(
                `INSERT INTO inspection_line_defects (
                    line_id, ng_type_id, ng_type_name_snapshot,
                    ng_qty, repair_ok_qty, specified_ng_part
                 ) VALUES ($1,$2,$3,$4,$5,$6)`,
                [
                    lineId,
                    defect.ng_type_id,
                    defect.ng_type_name_snapshot,
                    defect.ng_qty,
                    defect.repair_ok_qty,
                    defect.specified_ng_part,
                ]
            );
        }
    }
}

async function applyValidatedPayloadToBatch(
    batchId: number,
    validated: ValidatedInspectionPayload,
    db: Pick<PoolClient, 'query'>
) {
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
    await db.query('DELETE FROM inspection_lines WHERE batch_id = $1', [batchId]);
    await insertValidatedLines(batchId, validated.lines, db);
}

async function loadBatchDetailInternal(
    batchId: number,
    actor: AccessUser,
    db: Pick<PoolClient, 'query'>,
    isSuper: boolean
): Promise<InspectionBatchDetail | null> {
    const batchRes = await db.query(
        `SELECT b.id, b.receipt_code, b.operation_id::text AS operation_id,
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
                l.part_variant_id, l.part_number, l.part_name, l.model,
                l.product_type, l.manufactured_by, l.customer,
                l.total_ok, l.total_ng, l.total_instant_repair, l.remarks
         FROM inspection_lines l
         WHERE l.batch_id = $1
         ORDER BY l.line_order ASC, l.id ASC`,
        [batchId]
    );
    const lineIds = linesRes.rows.map((l: { id: number }) => l.id);
    const defectsByLine = new Map<number, InspectionDefectRecord[]>();
    if (lineIds.length) {
        const defRes = await db.query(
            `SELECT d.id, d.line_id, d.ng_type_id, d.ng_type_name_snapshot AS ng_type_name,
                    d.ng_qty, d.repair_ok_qty, d.specified_ng_part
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
                specified_ng_part: d.specified_ng_part,
            });
            defectsByLine.set(d.line_id, arr);
        }
    }

    const lines: InspectionLineRecord[] = linesRes.rows.map((l: Record<string, unknown>) => ({
        id: l.id as number,
        line_order: l.line_order as number,
        method_id: l.method_id as number,
        method_name: l.method_name as string,
        part_variant_id: l.part_variant_id as number,
        part_number: l.part_number as string,
        part_name: l.part_name as string,
        model: l.model as string,
        product_type: l.product_type as string,
        manufactured_by: l.manufactured_by as string,
        customer: l.customer as string,
        total_ok: l.total_ok as number,
        total_ng: l.total_ng as number,
        total_instant_repair: l.total_instant_repair as number,
        remarks: l.remarks as string,
        defects: defectsByLine.get(l.id as number) || [],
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

    return {
        id: b.id,
        receipt_code: b.receipt_code,
        operation_id: b.operation_id,
        working_date: b.working_date,
        shift_id: b.shift_id,
        shift_name: b.shift_name,
        inspector_user_id: b.inspector_user_id,
        inspector_name: b.inspector_name,
        inspector_username: b.inspector_username,
        inspection_type_id: b.inspection_type_id,
        inspection_type_name: b.inspection_type_name,
        working_area_id: b.working_area_id,
        working_area_name: b.working_area_name,
        source_type: b.source_type,
        notes: b.notes,
        status: b.status,
        delete_reason: b.delete_reason,
        deleted_at: b.deleted_at,
        deleted_by: b.deleted_by,
        deleted_by_name: b.deleted_by_name,
        created_at: b.created_at,
        updated_at: b.updated_at,
        totals: summarizeLines(lines),
        lines,
        pending_edit_request: pendingReq,
        edit_requests_history: reqHistory,
        capabilities: {
            can_request_edit: canRequestEdit,
            can_edit_direct: b.status === 'active' && canDirect,
            can_delete: b.status === 'active' && hasPermission(actor.permissions, 'inspection.delete'),
            can_restore: b.status === 'deleted' && isSuper,
            edit_window_expires_at: expiresAt,
            edit_block_reason: editBlockReason,
        },
    };
}

export async function createInspectionBatch(
    actor: AccessUser,
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        throw new InspectionValidationError('Payload inspeksi harus berupa objek JSON.');
    }
    const body = rawBody as Record<string, unknown>;
    const operationId = validateUuid(body.operation_id, 'operation_id');

    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        const validated = await validateAndResolveInspectionPayload(actor, body, db, {
            enforceAreaScope: true,
        });
        const requestHash = canonicalInspectionHash(validated);
        const isSuper = await isSystemSuperAdmin(actor.role_id, db);

        const datePrefix = validated.working_date.replace(/-/g, '');
        const inspectorName = cleanText(actor.name || actor.username, 150) || actor.username;

        const insertRes = await db.query(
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
        await insertValidatedLines(batchId, validated.lines, db);
        const afterSnap = await fetchBatchSnapshotForAudit(batchId, db);
        await audit(db, actor.id, 'inspection.create', 'inspection_batch', batchId, null, afterSnap);

        const detail = await loadBatchDetailInternal(batchId, actor, db, isSuper);
        await db.query('COMMIT');
        return { idempotent_replay: false, batch: detail };
    } catch (error) {
        try {
            await db.query('ROLLBACK');
        } catch {
            // ignore rollback error after closed tx
        }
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

    const conditions: string[] = [];
    const params: unknown[] = [];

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

    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await pool.query(
        `SELECT COUNT(*)::int AS total
         FROM inspection_batches b
         LEFT JOIN users u ON u.id = b.inspector_user_id
         ${whereSql}`,
        params
    );
    const total = countRes.rows[0].total as number;

    const listParams = [...params, limit, offset];
    const rowsRes = await pool.query(
        `SELECT b.id, b.receipt_code, to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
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
                req.id AS pending_edit_request_id,
                req.created_at AS pending_edit_requested_at
         FROM inspection_batches b
         LEFT JOIN users u ON u.id = b.inspector_user_id
         LEFT JOIN LATERAL (
            SELECT COUNT(*)::int AS line_count,
                   COALESCE(SUM(l.total_ok), 0)::int AS total_ok,
                   COALESCE(SUM(l.total_ng), 0)::int AS total_ng,
                   COALESCE(SUM(l.total_instant_repair), 0)::int AS total_instant_repair,
                   string_agg(l.part_number, ', ' ORDER BY l.line_order ASC) AS part_summary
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
            can_approve: hasPermission(actor.permissions, 'inspection.approve'),
            can_delete: canDelete,
            can_edit_all: canDirect,
            can_edit_own: canEditOwn,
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
    pool: Pool = defaultPool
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
        });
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
            { batch_id: batchId, receipt_code: batch.receipt_code, reason }
        );
        await db.query('COMMIT');
        return { idempotent_replay: false, edit_request: reqRow };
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

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!isSuper) {
        conditions.push("b.status = 'active'");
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

    const db = await pool.connect();
    try {
        await db.query('BEGIN');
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

        const batchRes = await db.query(
            'SELECT * FROM inspection_batches WHERE id = $1 FOR UPDATE',
            [reqRow.batch_id]
        );
        if (!batchRes.rowCount) {
            fail(404, 'Batch inspeksi tidak ditemukan.');
        }
        const batch = batchRes.rows[0];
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
        });

        const beforeBatch = await fetchBatchSnapshotForAudit(batch.id, db);
        await applyValidatedPayloadToBatch(batch.id, validated, db);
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
            }
        );

        const updatedDetail = await loadBatchDetailInternal(batch.id, actor, db, isSuper);
        await db.query('COMMIT');
        return { approved: true, request_id: reqId, batch: updatedDetail };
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

    const db = await pool.connect();
    try {
        await db.query('BEGIN');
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

        const batchRes = await db.query(
            'SELECT * FROM inspection_batches WHERE id = $1 FOR UPDATE',
            [reqRow.batch_id]
        );
        if (!batchRes.rowCount) {
            fail(404, 'Batch inspeksi tidak ditemukan.');
        }
        const batch = batchRes.rows[0];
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
            { batch_id: batch.id, status: 'rejected', review_note: reviewNote }
        );
        await db.query('COMMIT');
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
}

export async function updateInspectionDirect(
    actor: AccessUser,
    rawBatchId: unknown,
    rawBody: unknown,
    pool: Pool = defaultPool
) {
    const batchId = parseStrictPositiveInt(rawBatchId);
    if (!batchId) fail(400, 'ID batch inspeksi tidak valid.');
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        throw new InspectionValidationError('Payload edit inspeksi harus berupa objek JSON.');
    }
    const body = rawBody as Record<string, unknown>;
    const editNote = cleanText(body.reason || body.notes, 500);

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
        });
        const beforeBatch = await fetchBatchSnapshotForAudit(batchId, db);
        await applyValidatedPayloadToBatch(batchId, validated, db);

        await db.query(
            `UPDATE inspection_edit_requests
             SET status = 'cancelled',
                 reviewed_by = $1,
                 review_note = 'Dibatalkan otomatis karena data diubah langsung oleh Supervisor/Admin.',
                 reviewed_at = now(),
                 updated_at = now()
             WHERE batch_id = $2 AND status = 'pending'`,
            [actor.id, batchId]
        );

        const afterBatch = await fetchBatchSnapshotForAudit(batchId, db);
        await audit(
            db,
            actor.id,
            'inspection.update_direct',
            'inspection_batch',
            batchId,
            beforeBatch,
            { edit_note: editNote || null, batch: afterBatch }
        );

        const updatedDetail = await loadBatchDetailInternal(batchId, actor, db, isSuper);
        await db.query('COMMIT');
        return { updated: true, batch: updatedDetail };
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

        await db.query(
            `UPDATE inspection_edit_requests
             SET status = 'cancelled',
                 reviewed_by = $1,
                 review_note = 'Dibatalkan otomatis karena batch inspeksi dihapus.',
                 reviewed_at = now(),
                 updated_at = now()
             WHERE batch_id = $2 AND status = 'pending'`,
            [actor.id, batchId]
        );

        await audit(
            db,
            actor.id,
            'inspection.delete',
            'inspection_batch',
            batchId,
            beforeSnap,
            { status: 'deleted', deleted_by: actor.id, delete_reason: reason }
        );
        await db.query('COMMIT');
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
            { restore_note: restoreNote || null, batch: afterSnap }
        );

        const detail = await loadBatchDetailInternal(batchId, actor, db, isSuper);
        await db.query('COMMIT');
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
