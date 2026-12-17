import { Router, Request, Response } from 'express';
import ExcelJS from 'exceljs';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { audit, errorResponse, fail } from '../access/administration';
import { hasPermission } from '../access/catalog';
import {
    cleanText,
    getActorScopeConstraint,
    isSystemSuperAdmin,
    parseStrictPositiveInt,
    validateIsoDateString,
} from '../irq/validation';
import { normalizePlacementPlantFilter } from '../irq/masters';
import { ensureTroubleBootstrap } from '../irq/troubleBootstrap';
import { ensurePhase3Bootstrap } from '../irq/phase3Bootstrap';

const router = Router();
router.use(requireAuth);
router.use(async (_req, _res, next) => {
    await ensureTroubleBootstrap(pool);
    await ensurePhase3Bootstrap(pool);
    next();
});

const VALID_STATUSES = ['open', 'investigating', 'countermeasure', 'closed'] as const;
const VALID_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
const VALID_KIND_OF_PROBLEM = ['appr', 'dim', 'etc'] as const;
const VALID_FOUR_M = ['man', 'machine', 'material', 'method', 'etc'] as const;
const VALID_DOC_UPDATES = ['fmea', 'control_plan', 'insp_std', 'wi_qpoint', 'other'] as const;
const VALID_EFFECTIVENESS = ['effective', 'monitoring', 'not_effective'] as const;

function sanitizeChecklist(raw: unknown, allowed: readonly string[]): string[] {
    if (!Array.isArray(raw)) return [];
    const allowSet = new Set(allowed);
    return Array.from(
        new Set(
            raw
                .map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
                .filter((v) => allowSet.has(v))
        )
    );
}

function parseOptionalDate(raw: unknown, fallback: string | null): string | null {
    if (raw === '' || raw === null) return null;
    if (raw === undefined) return fallback;
    const valid = validateIsoDateString(raw);
    if (!valid) fail(400, `Format tanggal tidak valid (${String(raw)}). Gunakan YYYY-MM-DD.`);
    return valid;
}

const respondError = (res: Response, error: unknown) => {
    const mapped = errorResponse(error);
    return res.status(mapped.status).json({ success: false, message: mapped.message });
};

function csvEscape(val: unknown): string {
    const raw = val === null || val === undefined ? '' : String(val);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

async function queryTroubleRows(req: Request, paginate: boolean) {
    const actor = req.user!;
    const q = req.query as Record<string, unknown>;
    const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
    const scope = await getActorScopeConstraint(actor, pool);

    const conditions: string[] = ["b.status = 'active'"];
    const params: unknown[] = [];

    if (!isSuper && !scope.unrestricted) {
        if (!scope.allowedAreaIds.length) {
            conditions.push('1 = 0');
        } else {
            params.push(scope.allowedAreaIds);
            conditions.push(`b.working_area_id = ANY($${params.length}::int[])`);
        }
    }

    const plant = normalizePlacementPlantFilter(q.plant);
    if (plant) {
        params.push(plant);
        conditions.push(`t.plant = $${params.length}`);
    }

    const status = typeof q.status === 'string' ? q.status.trim().toLowerCase() : '';
    if ((VALID_STATUSES as readonly string[]).includes(status)) {
        params.push(status);
        conditions.push(`t.status = $${params.length}`);
    }

    const severity = typeof q.severity === 'string' ? q.severity.trim().toLowerCase() : '';
    if ((VALID_SEVERITIES as readonly string[]).includes(severity)) {
        params.push(severity);
        conditions.push(`t.severity = $${params.length}`);
    }

    const dateFrom = validateIsoDateString(q.date_from);
    if (dateFrom) {
        params.push(dateFrom);
        conditions.push(`b.working_date >= $${params.length}::date`);
    }

    const dateTo = validateIsoDateString(q.date_to);
    if (dateTo) {
        params.push(dateTo);
        conditions.push(`b.working_date <= $${params.length}::date`);
    }

    const search = typeof q.search === 'string' ? q.search.trim().slice(0, 120) : '';
    if (search) {
        params.push(`%${search}%`);
        const sIdx = params.length;
        conditions.push(
            `(b.receipt_code ILIKE $${sIdx} OR t.title ILIKE $${sIdx} OR t.pic_name ILIKE $${sIdx} OR t.root_cause ILIKE $${sIdx} OR b.working_area_name_snapshot ILIKE $${sIdx} OR EXISTS (SELECT 1 FROM inspection_lines l WHERE l.batch_id = b.id AND (l.part_number ILIKE $${sIdx} OR l.part_name ILIKE $${sIdx})))`
        );
    }

    const whereSql = `WHERE ${conditions.join(' AND ')}`;

    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 25));
    const offset = (page - 1) * limit;

    const kpiRes = await pool.query(
        `SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE t.status = 'open')::int AS open_count,
            COUNT(*) FILTER (WHERE t.status = 'investigating')::int AS investigating_count,
            COUNT(*) FILTER (WHERE t.status = 'countermeasure')::int AS countermeasure_count,
            COUNT(*) FILTER (WHERE t.status = 'closed')::int AS closed_count,
            COUNT(*) FILTER (WHERE t.severity = 'critical' AND t.status <> 'closed')::int AS critical_open
         FROM trouble_registrations t
         JOIN inspection_batches b ON b.id = t.batch_id
         ${whereSql}`,
        params
    );
    const summary = kpiRes.rows[0] || {
        total: 0,
        open_count: 0,
        investigating_count: 0,
        countermeasure_count: 0,
        closed_count: 0,
        critical_open: 0,
    };

    const listParams = paginate ? [...params, limit, offset] : params;
    const limitClause = paginate
        ? `LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`
        : 'LIMIT 5000';

    const rowsRes = await pool.query(
        `SELECT
            t.id, t.batch_id, t.plant, t.status, t.severity, t.title,
            t.root_cause, t.countermeasure, t.pic_name,
            to_char(t.due_date, 'YYYY-MM-DD') AS due_date,
            t.registered_by, ru.name AS registered_by_name,
            t.registered_at, t.updated_at, t.closed_at,
            COALESCE(NULLIF(t.occurance_place, ''), TRIM(BOTH ' · ' FROM CONCAT_WS(' · ', NULLIF(b.qgate_name_snapshot, ''), NULLIF(b.working_area_name_snapshot, '')))) AS occurance_place,
            COALESCE(NULLIF(t.occurance_process, ''), COALESCE(agg.method_summary, '')) AS occurance_process,
            to_char(COALESCE(t.production_date, b.working_date), 'YYYY-MM-DD') AS production_date,
            COALESCE(NULLIF(t.production_shift, ''), b.shift_name_snapshot) AS production_shift,
            t.prod_operator_name, t.prod_operator_position,
            t.finding_inspector_name, t.finding_inspector_soy,
            t.outflow_inspector_name, t.outflow_inspector_soy,
            t.repeated_claim_count, t.repeated_problem_count,
            COALESCE(t.kind_of_problem, ARRAY[]::text[]) AS kind_of_problem,
            t.kind_of_problem_etc,
            COALESCE(t.four_m_factors, ARRAY[]::text[]) AS four_m_factors,
            t.four_m_etc,
            COALESCE(t.containment_target_at, COALESCE(b.client_submitted_at, b.created_at) + INTERVAL '24 hours') AS containment_target_at,
            to_char(COALESCE(t.containment_target_at, COALESCE(b.client_submitted_at, b.created_at) + INTERVAL '24 hours') AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS containment_target_date,
            to_char(t.containment_actual_date, 'YYYY-MM-DD') AS containment_actual_date,
            to_char(COALESCE(t.cars_return_target_date, ((COALESCE(b.client_submitted_at, b.created_at) AT TIME ZONE 'Asia/Jakarta')::date + 3)), 'YYYY-MM-DD') AS cars_return_target_date,
            to_char(t.cars_return_actual_date, 'YYYY-MM-DD') AS cars_return_actual_date,
            to_char(COALESCE(t.cm_adoption_target_date, ((COALESCE(b.client_submitted_at, b.created_at) AT TIME ZONE 'Asia/Jakarta')::date + 3)), 'YYYY-MM-DD') AS cm_adoption_target_date,
            to_char(t.cm_adoption_actual_date, 'YYYY-MM-DD') AS cm_adoption_actual_date,
            to_char(t.lesson_learned_target_date, 'YYYY-MM-DD') AS lesson_learned_target_date,
            to_char(t.lesson_learned_actual_date, 'YYYY-MM-DD') AS lesson_learned_actual_date,
            t.yokotenkai_notes,
            COALESCE(t.doc_updates, ARRAY[]::text[]) AS doc_updates,
            t.doc_updates_other,
            COALESCE(t.effectiveness_checks, ARRAY[]::text[]) AS effectiveness_checks,
            t.effectiveness_notes,
            b.receipt_code,
            to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
            b.shift_name_snapshot AS shift_name,
            b.working_area_name_snapshot AS working_area_name,
            COALESCE(b.qgate_name_snapshot, '') AS qgate_name,
            b.inspector_name_snapshot AS inspector_name,
            COALESCE(agg.part_summary, '') AS part_summary,
            COALESCE(agg.ng_summary, '') AS ng_summary,
            COALESCE(agg.spesifik_summary, '') AS spesifik_summary,
            COALESCE(agg.total_ok, 0)::int AS total_ok,
            COALESCE(agg.total_ng, 0)::int AS total_ng,
            COALESCE(agg.total_instant_repair, 0)::int AS total_instant_repair,
            (SELECT COUNT(*)::int FROM inspection_line_photos p WHERE p.batch_id = b.id) AS photo_count
         FROM trouble_registrations t
         JOIN inspection_batches b ON b.id = t.batch_id
         LEFT JOIN users ru ON ru.id = t.registered_by
         LEFT JOIN LATERAL (
            SELECT
                COALESCE(SUM(l.total_ok), 0)::int AS total_ok,
                COALESCE(SUM(l.total_ng), 0)::int AS total_ng,
                COALESCE(SUM(l.total_instant_repair), 0)::int AS total_instant_repair,
                string_agg(DISTINCT l.part_number, ', ') AS part_summary,
                string_agg(DISTINCT NULLIF(l.method_name_snapshot, ''), ', ') AS method_summary,
                (
                    SELECT string_agg(DISTINCT d.ng_type_name_snapshot, ', ')
                    FROM inspection_line_defects d
                    JOIN inspection_lines l2 ON l2.id = d.line_id
                    WHERE l2.batch_id = b.id
                ) AS ng_summary,
                (
                    SELECT string_agg(DISTINCT COALESCE(NULLIF(d.subpart_name_snapshot, ''), NULLIF(d.specified_ng_part, '')), ', ')
                    FROM inspection_line_defects d
                    JOIN inspection_lines l2 ON l2.id = d.line_id
                    WHERE l2.batch_id = b.id
                ) AS spesifik_summary
            FROM inspection_lines l
            WHERE l.batch_id = b.id
         ) agg ON true
         ${whereSql}
         ORDER BY
            CASE t.status WHEN 'open' THEN 1 WHEN 'investigating' THEN 2 WHEN 'countermeasure' THEN 3 ELSE 4 END ASC,
            CASE t.severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END ASC,
            t.registered_at DESC, t.id DESC
         ${limitClause}`,
        listParams
    );

    return {
        items: rowsRes.rows,
        summary,
        plantLabel: plant || 'ALL',
        pagination: {
            page,
            limit,
            total: Number(summary.total || 0),
            total_pages: Math.max(1, Math.ceil(Number(summary.total || 0) / limit)),
        },
        capabilities: {
            can_manage: isSuper || hasPermission(actor.permissions, 'trouble.manage'),
            can_export: isSuper || hasPermission(actor.permissions, 'trouble.export'),
        },
    };
}

// List Trouble Registrations
router.get('/', requirePermission('trouble.view', 'trouble.registration'), async (req, res) => {
    try {
        const result = await queryTroubleRows(req, true);
        return res.json({ success: true, ...result });
    } catch (error) {
        return respondError(res, error);
    }
});

// Export Excel / CSV / JSON (for client PDF)
router.get('/export', requirePermission('trouble.export', 'trouble.registration'), async (req, res) => {
    try {
        const fmt = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'xlsx';
        const data = await queryTroubleRows(req, false);
        const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const plantTag = data.plantLabel !== 'ALL' ? `_${data.plantLabel.toLowerCase()}` : '';

        if (fmt === 'json') {
            return res.json({ success: true, ...data, generated_at: new Date().toISOString() });
        }

        const headers = [
            'No Trouble',
            'Kode Receipt',
            'Tanggal Kerja',
            'Plant',
            'Occurance Place',
            'Occurance Process',
            'Shift',
            'Part Number',
            'Spesifik Part NG',
            'Jenis NG',
            'Total OK',
            'Total NG',
            'Repair OK',
            'Severity',
            'Status',
            'Judul Masalah',
            'Operator Produksi',
            'Finding Inspector (SOY)',
            'Outflow Inspector (SOY)',
            'Kind of Problem',
            '4M Analysis',
            'Containment Target / Actual',
            'CARS Return Target / Actual',
            'CM Adoption Target / Actual',
            'Lesson & Learned Target / Actual',
            'Yokotenkai',
            'Review Document',
            'Effectiveness (3 Mo)',
            'Akar Masalah (Root Cause)',
            'Tindakan Perbaikan (Countermeasure)',
            'PIC',
            'Target Selesai',
            'Didaftarkan Oleh',
            'Waktu Daftar',
        ];

        const mapRow = (r: Record<string, unknown>) => [
            `TRB-${String(r.id).padStart(4, '0')}`,
            r.receipt_code || '',
            r.working_date || '',
            r.plant || '',
            r.occurance_place || r.working_area_name || '',
            r.occurance_process || '-',
            r.production_shift || r.shift_name || '',
            r.part_summary || '',
            r.spesifik_summary || '-',
            r.ng_summary || '-',
            r.total_ok ?? 0,
            r.total_ng ?? 0,
            r.total_instant_repair ?? 0,
            String(r.severity || '').toUpperCase(),
            String(r.status || '').toUpperCase(),
            r.title || '',
            [r.prod_operator_name, r.prod_operator_position].filter(Boolean).join(' / ') || '-',
            [r.finding_inspector_name, r.finding_inspector_soy].filter(Boolean).join(' / ') || '-',
            [r.outflow_inspector_name, r.outflow_inspector_soy].filter(Boolean).join(' / ') || '-',
            [...(Array.isArray(r.kind_of_problem) ? r.kind_of_problem : []), r.kind_of_problem_etc].filter(Boolean).join(', ') || '-',
            [...(Array.isArray(r.four_m_factors) ? r.four_m_factors : []), r.four_m_etc].filter(Boolean).join(', ') || '-',
            `${r.containment_target_date || '-'} / ${r.containment_actual_date || '-'}`,
            `${r.cars_return_target_date || '-'} / ${r.cars_return_actual_date || '-'}`,
            `${r.cm_adoption_target_date || '-'} / ${r.cm_adoption_actual_date || '-'}`,
            `${r.lesson_learned_target_date || '-'} / ${r.lesson_learned_actual_date || '-'}`,
            r.yokotenkai_notes || '-',
            [...(Array.isArray(r.doc_updates) ? r.doc_updates : []), r.doc_updates_other].filter(Boolean).join(', ') || '-',
            [...(Array.isArray(r.effectiveness_checks) ? r.effectiveness_checks : []), r.effectiveness_notes].filter(Boolean).join(', ') || '-',
            r.root_cause || '',
            r.countermeasure || '',
            r.pic_name || '',
            r.due_date || '',
            r.registered_by_name || '',
            r.registered_at ? new Date(String(r.registered_at)).toLocaleString('id-ID') : '',
        ];

        if (fmt === 'csv') {
            const csvLines = [headers.map(csvEscape).join(','), ...data.items.map((r) => mapRow(r).map(csvEscape).join(','))];
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="trouble_registration${plantTag}_${stamp}.csv"`);
            return res.send('\uFEFF' + csvLines.join('\r\n'));
        }

        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('Trouble Registration');
        ws.addRow(headers);
        ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
        for (const r of data.items) ws.addRow(mapRow(r));
        ws.columns.forEach((c) => {
            c.width = 20;
        });

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="trouble_registration${plantTag}_${stamp}.xlsx"`);
        await wb.xlsx.write(res);
        return res.end();
    } catch (error) {
        if (!res.headersSent) return respondError(res, error);
        return undefined;
    }
});

// Toggle Trouble Registration from Riwayat Input checklist (Leader+ only; Operator blocked!)
router.post('/toggle', requirePermission('trouble.manage'), async (req, res) => {
    const db = await pool.connect();
    try {
        const actor = req.user!;
        const batchId = parseStrictPositiveInt(req.body?.batch_id);
        if (!batchId) fail(400, 'ID riwayat inspeksi tidak valid.');
        const register = Boolean(req.body?.register);

        await db.query('BEGIN');
        const batchRes = await db.query(
            `SELECT b.id, b.receipt_code, b.plant, b.working_area_id, b.working_area_name_snapshot,
                    COALESCE(b.qgate_name_snapshot, '') AS qgate_name_snapshot,
                    to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
                    COALESCE(b.shift_name_snapshot, '') AS shift_name_snapshot,
                    COALESCE(b.client_submitted_at, b.created_at) AS submitted_at,
                    b.status,
                    (SELECT string_agg(DISTINCT l.part_number, ', ') FROM inspection_lines l WHERE l.batch_id = b.id) AS parts,
                    (SELECT string_agg(DISTINCT NULLIF(l.method_name_snapshot, ''), ', ') FROM inspection_lines l WHERE l.batch_id = b.id) AS methods,
                    (SELECT COALESCE(SUM(l.total_ng), 0)::int FROM inspection_lines l WHERE l.batch_id = b.id) AS total_ng,
                    (SELECT string_agg(DISTINCT d.ng_type_name_snapshot, ', ')
                     FROM inspection_line_defects d JOIN inspection_lines l ON l.id = d.line_id WHERE l.batch_id = b.id) AS ngs
             FROM inspection_batches b WHERE b.id = $1`,
            [batchId]
        );
        if (!batchRes.rowCount) fail(404, 'Riwayat inspeksi tidak ditemukan.');
        const batch = batchRes.rows[0];
        if (batch.status !== 'active') fail(409, 'Riwayat inspeksi sudah dihapus dan tidak bisa didaftarkan.');

        if (register) {
            const severityRaw = typeof req.body?.severity === 'string' ? req.body.severity.toLowerCase() : '';
            const severity = (VALID_SEVERITIES as readonly string[]).includes(severityRaw)
                ? severityRaw
                : Number(batch.total_ng) >= 10
                  ? 'high'
                  : 'medium';
            const autoTitle = cleanText(
                req.body?.title ||
                    `${batch.parts || batch.receipt_code}${batch.ngs ? ` — ${batch.ngs}` : ''} (${batch.total_ng || 0} NG)`,
                200
            );
            const picName = cleanText(req.body?.pic_name, 120);
            const occurancePlace = cleanText(
                [batch.qgate_name_snapshot, batch.working_area_name_snapshot].filter(Boolean).join(' · '),
                240
            );
            const occuranceProcess = cleanText(batch.methods || '', 160);
            const submittedAt = batch.submitted_at ? new Date(batch.submitted_at) : new Date();
            const containmentTargetAt = new Date(submittedAt.getTime() + 24 * 60 * 60 * 1000);
            const wibBaseMs = submittedAt.getTime() + 7 * 60 * 60 * 1000;
            const plus3Date = new Date(wibBaseMs + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

            const ins = await db.query(
                `INSERT INTO trouble_registrations (
                    batch_id, plant, status, severity, title, pic_name,
                    occurance_place, occurance_process, production_date, production_shift,
                    containment_target_at, cars_return_target_date, cm_adoption_target_date,
                    registered_by, updated_by
                 )
                 VALUES ($1, $2, 'open', $3, $4, $5, $6, $7, $8::date, $9, $10::timestamptz, $11::date, $11::date, $12, $12)
                 ON CONFLICT (batch_id) DO UPDATE
                 SET severity = EXCLUDED.severity,
                     title = COALESCE(NULLIF(EXCLUDED.title, ''), trouble_registrations.title),
                     occurance_place = COALESCE(NULLIF(trouble_registrations.occurance_place, ''), EXCLUDED.occurance_place),
                     occurance_process = COALESCE(NULLIF(trouble_registrations.occurance_process, ''), EXCLUDED.occurance_process),
                     production_date = COALESCE(trouble_registrations.production_date, EXCLUDED.production_date),
                     production_shift = COALESCE(NULLIF(trouble_registrations.production_shift, ''), EXCLUDED.production_shift),
                     containment_target_at = COALESCE(trouble_registrations.containment_target_at, EXCLUDED.containment_target_at),
                     cars_return_target_date = COALESCE(trouble_registrations.cars_return_target_date, EXCLUDED.cars_return_target_date),
                     cm_adoption_target_date = COALESCE(trouble_registrations.cm_adoption_target_date, EXCLUDED.cm_adoption_target_date),
                     updated_by = EXCLUDED.updated_by,
                     updated_at = now()
                 RETURNING *`,
                [
                    batchId,
                    batch.plant || 'KIIC',
                    severity,
                    autoTitle,
                    picName,
                    occurancePlace,
                    occuranceProcess,
                    batch.working_date || null,
                    batch.shift_name_snapshot || '',
                    containmentTargetAt.toISOString(),
                    plus3Date,
                    actor.id,
                ]
            );
            await audit(db, actor.id, 'trouble.register', 'trouble_registration', ins.rows[0].id, null, ins.rows[0], batch.plant);
            await db.query('COMMIT');
            return res.status(201).json({
                success: true,
                registered: true,
                item: ins.rows[0],
                message: `Riwayat ${batch.receipt_code} berhasil ditandai masuk ke Trouble Registration.`,
            });
        } else {
            const del = await db.query(
                'DELETE FROM trouble_registrations WHERE batch_id = $1 RETURNING *',
                [batchId]
            );
            if (del.rowCount) {
                await audit(db, actor.id, 'trouble.unregister', 'trouble_registration', del.rows[0].id, del.rows[0], null, batch.plant);
            }
            await db.query('COMMIT');
            return res.json({
                success: true,
                registered: false,
                message: `Tanda Trouble Registration untuk ${batch.receipt_code} berhasil dicabut.`,
            });
        }
    } catch (error) {
        await db.query('ROLLBACK').catch(() => undefined);
        return respondError(res, error);
    } finally {
        db.release();
    }
});

// Update Trouble Registration details (status, root_cause, countermeasure, PIC, due_date)
router.put('/:id', requirePermission('trouble.manage', 'trouble.registration'), async (req, res) => {
    const db = await pool.connect();
    try {
        const actor = req.user!;
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) fail(400, 'ID Trouble Registration tidak valid.');

        await db.query('BEGIN');
        const curRes = await db.query('SELECT * FROM trouble_registrations WHERE id = $1 FOR UPDATE', [id]);
        if (!curRes.rowCount) fail(404, 'Data Trouble Registration tidak ditemukan.');
        const cur = curRes.rows[0];

        const statusRaw = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : cur.status;
        if (!(VALID_STATUSES as readonly string[]).includes(statusRaw)) {
            fail(400, 'Status Trouble tidak valid. Pilih: Open, Investigating, Countermeasure, atau Closed.');
        }
        const severityRaw = typeof req.body?.severity === 'string' ? req.body.severity.trim().toLowerCase() : cur.severity;
        if (!(VALID_SEVERITIES as readonly string[]).includes(severityRaw)) {
            fail(400, 'Tingkat keparahan (Severity) tidak valid.');
        }
        const title = req.body?.title !== undefined ? cleanText(req.body.title, 200) : cur.title;
        const rootCause = req.body?.root_cause !== undefined ? cleanText(req.body.root_cause, 2000) : cur.root_cause;
        const countermeasure =
            req.body?.countermeasure !== undefined ? cleanText(req.body.countermeasure, 2000) : cur.countermeasure;
        const picName = req.body?.pic_name !== undefined ? cleanText(req.body.pic_name, 120) : cur.pic_name;
        const dueDate = parseOptionalDate(req.body?.due_date, cur.due_date ? String(cur.due_date).slice(0, 10) : null);
        const closedAt = statusRaw === 'closed' ? cur.closed_at || new Date().toISOString() : null;

        const prodOpName = req.body?.prod_operator_name !== undefined ? cleanText(req.body.prod_operator_name, 160) : cur.prod_operator_name || '';
        const prodOpPos = req.body?.prod_operator_position !== undefined ? cleanText(req.body.prod_operator_position, 160) : cur.prod_operator_position || '';
        const findingInspName = req.body?.finding_inspector_name !== undefined ? cleanText(req.body.finding_inspector_name, 160) : cur.finding_inspector_name || '';
        const findingInspSoy = req.body?.finding_inspector_soy !== undefined ? cleanText(req.body.finding_inspector_soy, 120) : cur.finding_inspector_soy || '';
        const outflowInspName = req.body?.outflow_inspector_name !== undefined ? cleanText(req.body.outflow_inspector_name, 160) : cur.outflow_inspector_name || '';
        const outflowInspSoy = req.body?.outflow_inspector_soy !== undefined ? cleanText(req.body.outflow_inspector_soy, 120) : cur.outflow_inspector_soy || '';
        const repeatedClaim = req.body?.repeated_claim_count !== undefined ? Math.max(0, Math.floor(Number(req.body.repeated_claim_count) || 0)) : Number(cur.repeated_claim_count || 0);
        const repeatedProblem = req.body?.repeated_problem_count !== undefined ? Math.max(0, Math.floor(Number(req.body.repeated_problem_count) || 0)) : Number(cur.repeated_problem_count || 0);

        const kindOfProblem = req.body?.kind_of_problem !== undefined ? sanitizeChecklist(req.body.kind_of_problem, VALID_KIND_OF_PROBLEM) : cur.kind_of_problem || [];
        const kindOfProblemEtc = kindOfProblem.includes('etc')
            ? cleanText(req.body?.kind_of_problem_etc ?? cur.kind_of_problem_etc, 1000)
            : '';

        const fourMFactors = req.body?.four_m_factors !== undefined ? sanitizeChecklist(req.body.four_m_factors, VALID_FOUR_M) : cur.four_m_factors || [];
        const fourMEtc = fourMFactors.includes('etc')
            ? cleanText(req.body?.four_m_etc ?? cur.four_m_etc, 1000)
            : '';

        const containmentActual = parseOptionalDate(req.body?.containment_actual_date, cur.containment_actual_date ? String(cur.containment_actual_date).slice(0, 10) : null);
        const carsReturnActual = parseOptionalDate(req.body?.cars_return_actual_date, cur.cars_return_actual_date ? String(cur.cars_return_actual_date).slice(0, 10) : null);
        const cmAdoptionActual = parseOptionalDate(req.body?.cm_adoption_actual_date, cur.cm_adoption_actual_date ? String(cur.cm_adoption_actual_date).slice(0, 10) : null);
        const lessonTarget = parseOptionalDate(req.body?.lesson_learned_target_date, cur.lesson_learned_target_date ? String(cur.lesson_learned_target_date).slice(0, 10) : null);
        const lessonActual = parseOptionalDate(req.body?.lesson_learned_actual_date, cur.lesson_learned_actual_date ? String(cur.lesson_learned_actual_date).slice(0, 10) : null);

        const yokotenkaiNotes = req.body?.yokotenkai_notes !== undefined ? cleanText(req.body.yokotenkai_notes, 2000) : cur.yokotenkai_notes || '';
        const docUpdates = req.body?.doc_updates !== undefined ? sanitizeChecklist(req.body.doc_updates, VALID_DOC_UPDATES) : cur.doc_updates || [];
        const docUpdatesOther = docUpdates.includes('other')
            ? cleanText(req.body?.doc_updates_other ?? cur.doc_updates_other, 1000)
            : '';

        const effectivenessChecks = req.body?.effectiveness_checks !== undefined ? sanitizeChecklist(req.body.effectiveness_checks, VALID_EFFECTIVENESS) : cur.effectiveness_checks || [];
        const effectivenessNotes = req.body?.effectiveness_notes !== undefined ? cleanText(req.body.effectiveness_notes, 1000) : cur.effectiveness_notes || '';

        const upd = await db.query(
            `UPDATE trouble_registrations
             SET status = $1, severity = $2, title = $3, root_cause = $4, countermeasure = $5,
                 pic_name = $6, due_date = $7::date, closed_at = $8::timestamptz,
                 prod_operator_name = $9, prod_operator_position = $10,
                 finding_inspector_name = $11, finding_inspector_soy = $12,
                 outflow_inspector_name = $13, outflow_inspector_soy = $14,
                 repeated_claim_count = $15, repeated_problem_count = $16,
                 kind_of_problem = $17::text[], kind_of_problem_etc = $18,
                 four_m_factors = $19::text[], four_m_etc = $20,
                 containment_actual_date = $21::date,
                 cars_return_actual_date = $22::date,
                 cm_adoption_actual_date = $23::date,
                 lesson_learned_target_date = $24::date,
                 lesson_learned_actual_date = $25::date,
                 yokotenkai_notes = $26,
                 doc_updates = $27::text[], doc_updates_other = $28,
                 effectiveness_checks = $29::text[], effectiveness_notes = $30,
                 updated_by = $31, updated_at = now()
             WHERE id = $32
             RETURNING *`,
            [
                statusRaw, severityRaw, title, rootCause, countermeasure,
                picName, dueDate, closedAt,
                prodOpName, prodOpPos,
                findingInspName, findingInspSoy,
                outflowInspName, outflowInspSoy,
                repeatedClaim, repeatedProblem,
                kindOfProblem, kindOfProblemEtc,
                fourMFactors, fourMEtc,
                containmentActual, carsReturnActual, cmAdoptionActual, lessonTarget, lessonActual,
                yokotenkaiNotes,
                docUpdates, docUpdatesOther,
                effectivenessChecks, effectivenessNotes,
                actor.id, id,
            ]
        );
        await audit(db, actor.id, 'trouble.update', 'trouble_registration', id, cur, upd.rows[0], cur.plant);
        await db.query('COMMIT');
        return res.json({
            success: true,
            item: upd.rows[0],
            message: 'Data Trouble Registration berhasil diperbarui.',
        });
    } catch (error) {
        await db.query('ROLLBACK').catch(() => undefined);
        return respondError(res, error);
    } finally {
        db.release();
    }
});

// Delete single Trouble Registration
router.delete('/:id', requirePermission('trouble.manage', 'trouble.registration'), async (req, res) => {
    const db = await pool.connect();
    try {
        const actor = req.user!;
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) fail(400, 'ID Trouble Registration tidak valid.');
        await db.query('BEGIN');
        const del = await db.query('DELETE FROM trouble_registrations WHERE id = $1 RETURNING *', [id]);
        if (!del.rowCount) fail(404, 'Data Trouble Registration tidak ditemukan.');
        await audit(db, actor.id, 'trouble.delete', 'trouble_registration', id, del.rows[0], null, del.rows[0].plant);
        await db.query('COMMIT');
        return res.json({
            success: true,
            message: 'Catatan Trouble Registration berhasil dihapus (riwayat inspeksi asli tetap utuh).',
        });
    } catch (error) {
        await db.query('ROLLBACK').catch(() => undefined);
        return respondError(res, error);
    } finally {
        db.release();
    }
});

// Bulk Delete Trouble Registrations
router.post('/bulk-delete', requirePermission('trouble.manage', 'trouble.registration'), async (req, res) => {
    const db = await pool.connect();
    try {
        const actor = req.user!;
        const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
        const ids = [
            ...new Set(
                rawIds
                    .map((v) => parseStrictPositiveInt(v))
                    .filter((n): n is number => n !== null)
            ),
        ];
        if (!ids.length) fail(400, 'Pilih minimal 1 data Trouble Registration untuk dihapus.');
        await db.query('BEGIN');
        const del = await db.query(
            'DELETE FROM trouble_registrations WHERE id = ANY($1::int[]) RETURNING id',
            [ids]
        );
        const deletedIds = del.rows.map((r: { id: number }) => r.id);
        await audit(db, actor.id, 'trouble.bulk_delete', 'trouble_registration', deletedIds.join(','), { ids: deletedIds }, null);
        await db.query('COMMIT');
        return res.json({
            success: true,
            deleted_count: deletedIds.length,
            message: `${deletedIds.length} catatan Trouble Registration berhasil dihapus.`,
        });
    } catch (error) {
        await db.query('ROLLBACK').catch(() => undefined);
        return respondError(res, error);
    } finally {
        db.release();
    }
});

export default router;
