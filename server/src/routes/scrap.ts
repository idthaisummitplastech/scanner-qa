import { Router, Response } from 'express';
import ExcelJS from 'exceljs';
import { pool } from '../db';
import { requireAuth } from '../middleware/auth';
import type { AccessUser } from '../access/repository';
import { audit, errorResponse, fail } from '../access/administration';
import {
    cleanText,
    parseStrictPositiveInt,
    validateIsoDateString,
} from '../irq/validation';
import { normalizePlacementPlantFilter } from '../irq/masters';
import { ensurePhase3Bootstrap } from '../irq/phase3Bootstrap';
import { isNonOperatorActor } from '../irq/reoccurrence';

const router = Router();

export function getJakartaTodayIso(now: Date = new Date()): string {
    const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    return wib.toISOString().slice(0, 10);
}

function isSuperAdminActor(actor: AccessUser | null | undefined): boolean {
    if (!actor) return false;
    return (actor.role_name || '').trim().toLowerCase() === 'super admin';
}

export function canCreateScrap(actor: AccessUser | null | undefined): boolean {
    if (!actor) return false;
    if (isSuperAdminActor(actor)) return true;
    const perms = Array.isArray(actor.permissions) ? actor.permissions : [];
    if (perms.includes('scrap.create') || perms.includes('scrap.manage')) return true;
    // Allow Operators on /scrap menu even before role permissions cache refreshes
    return !isNonOperatorActor(actor);
}

export function canAdjustScrapDate(actor: AccessUser | null | undefined): boolean {
    return isNonOperatorActor(actor);
}

const OPERATOR_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export function isWithinScrapEditWindow(
    createdAt: string | Date | null | undefined,
    now: Date = new Date()
): boolean {
    if (!createdAt) return false;
    const createdMs = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime();
    if (!Number.isFinite(createdMs)) return false;
    const elapsed = now.getTime() - createdMs;
    return elapsed >= -60_000 && elapsed <= OPERATOR_EDIT_WINDOW_MS;
}

export function canEditScrapRow(
    actor: AccessUser | null | undefined,
    row: { created_by?: number | null; created_at?: string | Date | null },
    now: Date = new Date()
): boolean {
    if (!actor) return false;
    if (isNonOperatorActor(actor)) {
        return canEditScrap(actor);
    }
    // Operator can edit ONLY their own scrap report within 24 hours of creation
    if (!canCreateScrap(actor)) return false;
    const isOwner = Number.isFinite(Number(row.created_by)) && Number(row.created_by) === actor.id;
    if (!isOwner) return false;
    return isWithinScrapEditWindow(row.created_at, now);
}

export function canViewScrap(actor: AccessUser | null | undefined): boolean {
    if (!actor || !isNonOperatorActor(actor)) return false;
    if (isSuperAdminActor(actor)) return true;
    const perms = Array.isArray(actor.permissions) ? actor.permissions : [];
    return (
        perms.includes('scrap.view') ||
        perms.includes('scrap.edit') ||
        perms.includes('scrap.delete') ||
        perms.includes('scrap.export') ||
        perms.includes('scrap.manage')
    );
}

export function canViewOwnScrapHistory(actor: AccessUser | null | undefined): boolean {
    if (!actor) return false;
    if (canViewScrap(actor)) return true;
    // Operators who can create scrap may view ONLY their own scrap history (for 24h edit)
    return !isNonOperatorActor(actor) && canCreateScrap(actor);
}

export function canEditScrap(actor: AccessUser | null | undefined): boolean {
    if (!actor || !isNonOperatorActor(actor)) return false;
    if (isSuperAdminActor(actor)) return true;
    const perms = Array.isArray(actor.permissions) ? actor.permissions : [];
    return perms.includes('scrap.edit') || perms.includes('scrap.manage');
}

export function canDeleteScrap(actor: AccessUser | null | undefined): boolean {
    if (!actor || !isNonOperatorActor(actor)) return false;
    if (isSuperAdminActor(actor)) return true;
    const perms = Array.isArray(actor.permissions) ? actor.permissions : [];
    return perms.includes('scrap.delete') || perms.includes('scrap.manage');
}

export function canExportScrap(actor: AccessUser | null | undefined): boolean {
    if (!actor || !isNonOperatorActor(actor)) return false;
    if (isSuperAdminActor(actor)) return true;
    const perms = Array.isArray(actor.permissions) ? actor.permissions : [];
    return perms.includes('scrap.export') || perms.includes('scrap.manage');
}

export function canManageScrap(actor: AccessUser | null | undefined): boolean {
    return canEditScrap(actor) || canDeleteScrap(actor);
}

export function canDeleteScrapRow(
    actor: AccessUser | null | undefined,
    createdBy: number | null | undefined
): boolean {
    if (!canDeleteScrap(actor) || !actor) return false;
    if (isSuperAdminActor(actor)) return true;
    const perms = Array.isArray(actor.permissions) ? actor.permissions : [];
    if (perms.includes('scrap.delete')) return true;
    const roleLower = (actor.role_name || '').trim().toLowerCase();
    if (roleLower === 'admin qc' || roleLower === 'supervisor') return true;
    return Number.isFinite(Number(createdBy)) && Number(createdBy) === actor.id;
}

export function parseScrapCreatePayload(
    raw: Record<string, unknown>,
    options: { now?: Date; allowAdjustDate?: boolean } = {}
) {
    const now = options.now ?? new Date();
    const allowAdjustDate = options.allowAdjustDate ?? true;

    let partVariantId: number | null = null;
    if (raw.part_variant_id !== undefined && raw.part_variant_id !== null && String(raw.part_variant_id).trim() !== '') {
        const parsedId = parseStrictPositiveInt(raw.part_variant_id);
        if (parsedId === null) {
            return fail(400, 'Part ID tidak valid.');
        }
        partVariantId = parsedId;
    }

    const partNumber = cleanText(raw.part_number, 120);
    if (!partVariantId && !partNumber) {
        return fail(400, 'Part Number wajib diisi atau dipilih dari Data Master.');
    }

    const qty = parseStrictPositiveInt(raw.qty);
    if (qty === null) {
        return fail(400, 'Qty Scrap wajib berupa bilangan bulat lebih dari 0.');
    }
    if (qty > 10_000_000) {
        return fail(400, 'Qty Scrap melebihi batas maksimum yang diizinkan.');
    }

    const todayIso = getJakartaTodayIso(now);
    const rawDate = typeof raw.report_date === 'string' ? raw.report_date.trim() : '';
    let reportDate = todayIso;
    if (allowAdjustDate && rawDate) {
        const validDate = validateIsoDateString(rawDate);
        if (!validDate) {
            return fail(400, 'Format Tanggal laporan tidak valid (gunakan YYYY-MM-DD).');
        }
        reportDate = validDate;
    }

    const plant = normalizePlacementPlantFilter(raw.plant);
    const notes = cleanText(raw.notes, 500);

    return {
        part_variant_id: partVariantId,
        part_number: partNumber,
        qty,
        report_date: reportDate,
        plant,
        notes,
    };
}

function respondErr(res: Response, error: unknown) {
    const mapped = errorResponse(error);
    return res.status(mapped.status).json({ success: false, message: mapped.message });
}

function buildScrapFilterWhere(query: Record<string, unknown>) {
    const conditions: string[] = [];
    const params: unknown[] = [];

    const plant = normalizePlacementPlantFilter(query.plant);
    if (plant) {
        params.push(plant);
        conditions.push(`s.plant = $${params.length}`);
    }

    const rawFromDate = typeof query.from_date === 'string' ? query.from_date.trim() : '';
    let fromDate: string | null = null;
    if (rawFromDate) {
        fromDate = validateIsoDateString(rawFromDate);
        if (!fromDate) return fail(400, 'Format Tanggal mulai tidak valid (YYYY-MM-DD).');
    }

    const rawToDate = typeof query.to_date === 'string' ? query.to_date.trim() : '';
    let toDate: string | null = null;
    if (rawToDate) {
        toDate = validateIsoDateString(rawToDate);
        if (!toDate) return fail(400, 'Format Tanggal akhir tidak valid (YYYY-MM-DD).');
    }

    if (fromDate && toDate && fromDate > toDate) {
        return fail(400, 'Tanggal mulai tidak boleh lebih besar dari tanggal akhir.');
    }

    if (fromDate) {
        params.push(fromDate);
        conditions.push(`s.report_date >= $${params.length}::date`);
    }
    if (toDate) {
        params.push(toDate);
        conditions.push(`s.report_date <= $${params.length}::date`);
    }

    const q = cleanText(query.q, 120);
    if (q) {
        params.push(`%${q}%`);
        const idx = params.length;
        conditions.push(
            `(s.part_number ILIKE $${idx}
              OR s.part_name ILIKE $${idx}
              OR s.model ILIKE $${idx}
              OR s.customer ILIKE $${idx}
              OR s.created_by_name ILIKE $${idx}
              OR s.notes ILIKE $${idx})`
        );
    }

    return {
        whereSql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
        params,
    };
}

router.use(requireAuth);
router.use(async (_req, _res, next) => {
    await ensurePhase3Bootstrap(pool);
    return next();
});

// Daftar Area Kerja aktif untuk pilihan opsional Area Asal Scrap
router.get('/areas', async (req, res) => {
    try {
        if (!canCreateScrap(req.user) && !canViewScrap(req.user)) {
            return res.status(403).json({ success: false, message: 'Tidak memiliki izin mengakses Area Laporan Scrap.' });
        }
        const plant = normalizePlacementPlantFilter(req.query.plant);
        const params: unknown[] = [];
        const conds: string[] = ['is_active = true'];
        if (plant && (plant === 'KIIC' || plant === 'GIIC')) {
            params.push(plant);
            conds.push(`(site_plant = $${params.length} OR area_type = 'external')`);
        }
        const result = await pool.query(
            `SELECT id, code, name, area_type, site_plant
             FROM inspection_working_areas
             WHERE ${conds.join(' AND ')}
             ORDER BY sort_order ASC, lower(name) ASC, id ASC`,
            params
        );
        return res.json({ success: true, items: result.rows });
    } catch (error) {
        return respondErr(res, error);
    }
});

// Lookup Part Number dari Data Master untuk form Laporan Scrap (termasuk Operator)
router.get('/parts', async (req, res) => {
    try {
        if (!canCreateScrap(req.user) && !canViewScrap(req.user)) {
            return res.status(403).json({ success: false, message: 'Tidak memiliki izin mengakses Data Part Laporan Scrap.' });
        }

        const q = cleanText(req.query.q, 120);
        const plant = normalizePlacementPlantFilter(req.query.plant);
        const defaultLimit = q ? 50 : 100;
        const rawLimit = Number(req.query.limit || defaultLimit);
        const limit = Number.isFinite(rawLimit)
            ? Math.min(Math.max(Math.trunc(rawLimit), 1), 500)
            : defaultLimit;

        const conditions: string[] = ['pv.is_active = true'];
        const params: unknown[] = [];

        if (plant && (plant === 'KIIC' || plant === 'GIIC')) {
            params.push(plant);
            conditions.push(`pv.plant = $${params.length}`);
        }

        let orderBySql = 'ORDER BY pv.part_number ASC, pv.id ASC';
        if (q) {
            params.push(q.toLowerCase());
            const exactIdx = params.length;
            params.push(`${q}%`);
            const prefixIdx = params.length;
            params.push(`%${q}%`);
            const likeIdx = params.length;

            conditions.push(
                `(lower(pv.part_number) = $${exactIdx}
                  OR pv.part_number ILIKE $${likeIdx}
                  OR pv.material_description ILIKE $${likeIdx}
                  OR pv.model ILIKE $${likeIdx}
                  OR pv.customer ILIKE $${likeIdx}
                  OR pv.unique_code ILIKE $${likeIdx}
                  OR EXISTS (
                    SELECT 1 FROM part_barcode_aliases pba
                    WHERE pba.part_variant_id = pv.id
                      AND pba.is_active = true
                      AND (lower(pba.barcode_value) = $${exactIdx} OR pba.barcode_value ILIKE $${likeIdx})
                  ))`
            );

            orderBySql = `ORDER BY
                CASE
                    WHEN lower(pv.part_number) = $${exactIdx} THEN 0
                    WHEN EXISTS (
                        SELECT 1 FROM part_barcode_aliases pba
                        WHERE pba.part_variant_id = pv.id AND pba.is_active = true AND lower(pba.barcode_value) = $${exactIdx}
                    ) THEN 1
                    WHEN pv.part_number ILIKE $${prefixIdx} THEN 2
                    ELSE 3
                END ASC,
                pv.part_number ASC,
                pv.id ASC`;
        }

        params.push(limit);
        const limitIdx = params.length;

        const result = await pool.query(
            `SELECT pv.id,
                    pv.part_number,
                    pv.material_description,
                    pv.model,
                    pv.product_type,
                    pv.customer,
                    pv.manufactured_by,
                    pv.supplier_name,
                    pv.check_area_code,
                    pv.unique_code,
                    COALESCE(pv.plant, 'KIIC') AS plant
             FROM part_variants pv
             WHERE ${conditions.join(' AND ')}
             ${orderBySql}
             LIMIT $${limitIdx}`,
            params
        );

        return res.json({ success: true, items: result.rows });
    } catch (error) {
        return respondErr(res, error);
    }
});

// List riwayat Laporan Scrap + ringkasan KPI
// Selain Operator: lihat semua riwayat; Operator: hanya lihat riwayat milik sendiri (untuk edit <= 24 jam)
router.get('/', async (req, res) => {
    try {
        if (!canViewOwnScrapHistory(req.user)) {
            return res.status(403).json({
                success: false,
                message: 'Tidak memiliki izin melihat riwayat Laporan Scrap.',
            });
        }

        const actor = req.user!;
        const isViewAll = canViewScrap(actor);
        const { whereSql: baseWhereSql, params: baseParams } = buildScrapFilterWhere(
            req.query as Record<string, unknown>
        );
        const params = [...baseParams];
        let whereSql = baseWhereSql;
        if (!isViewAll) {
            params.push(actor.id);
            const ownerClause = `s.created_by = $${params.length}`;
            whereSql = whereSql ? `${whereSql} AND ${ownerClause}` : `WHERE ${ownerClause}`;
        }

        const rawPage = Number(req.query.page || 1);
        const rawLimit = Number(req.query.limit || 50);
        const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : 1;
        const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 50;
        const offset = (page - 1) * limit;
        const todayIso = getJakartaTodayIso();

        const summaryRes = await pool.query(
            `SELECT COUNT(*)::int AS total_reports,
                    COALESCE(SUM(s.qty), 0)::int AS total_qty,
                    COUNT(*) FILTER (WHERE s.report_date = $${params.length + 1}::date)::int AS today_reports,
                    COALESCE(SUM(s.qty) FILTER (WHERE s.report_date = $${params.length + 1}::date), 0)::int AS today_qty
             FROM scrap_reports s
             ${whereSql}`,
            [...params, todayIso]
        );

        const listRes = await pool.query(
            `SELECT s.id,
                    s.plant,
                    to_char(s.report_date, 'YYYY-MM-DD') AS report_date,
                    s.part_variant_id,
                    s.part_number,
                    s.part_name,
                    s.model,
                    s.product_type,
                    s.customer,
                    s.manufactured_by,
                    s.check_area_code,
                    s.origin_area_id,
                    s.origin_area_name_snapshot,
                    s.qty,
                    s.notes,
                    s.created_by,
                    s.created_by_name,
                    s.created_at,
                    s.updated_at
             FROM scrap_reports s
             ${whereSql}
             ORDER BY s.report_date DESC, s.created_at DESC, s.id DESC
             LIMIT $${params.length + 1}
             OFFSET $${params.length + 2}`,
            [...params, limit, offset]
        );

        const summaryRow = summaryRes.rows[0] || {};
        const allowExport = canExportScrap(actor);
        const allowCreate = canCreateScrap(actor);
        const now = new Date();
        const items = listRes.rows.map((row) => ({
            ...row,
            can_edit: canEditScrapRow(actor, row, now),
            can_delete: canDeleteScrapRow(actor, row.created_by),
        }));

        return res.json({
            success: true,
            items,
            total: Number(summaryRow.total_reports || 0),
            page,
            limit,
            scope: isViewAll ? 'all' : 'own',
            can_create: allowCreate,
            can_edit: isViewAll ? canEditScrap(actor) : allowCreate,
            can_delete: canDeleteScrap(actor),
            can_export: allowExport,
            can_manage: allowCreate || canEditScrap(actor) || canDeleteScrap(actor),
            summary: {
                total_reports: Number(summaryRow.total_reports || 0),
                total_qty: Number(summaryRow.total_qty || 0),
                today_reports: Number(summaryRow.today_reports || 0),
                today_qty: Number(summaryRow.today_qty || 0),
                today_date: todayIso,
            },
        });
    } catch (error) {
        return respondErr(res, error);
    }
});

// Ekspor riwayat Laporan Scrap ke Excel (.xlsx) (hanya selain Operator dengan izin scrap.export)
router.get('/export', async (req, res) => {
    try {
        if (!canExportScrap(req.user)) {
            return res.status(403).json({
                success: false,
                message: 'Ekspor Laporan Scrap hanya dapat diakses oleh role selain Operator dengan izin Export.',
            });
        }

        const { whereSql, params } = buildScrapFilterWhere(req.query as Record<string, unknown>);
        const listRes = await pool.query(
            `SELECT s.id,
                    s.plant,
                    to_char(s.report_date, 'YYYY-MM-DD') AS report_date,
                    s.part_number,
                    s.part_name,
                    s.model,
                    s.product_type,
                    s.customer,
                    s.manufactured_by,
                    s.check_area_code,
                    s.origin_area_id,
                    s.origin_area_name_snapshot,
                    s.qty,
                    s.notes,
                    s.created_by_name,
                    s.created_at
             FROM scrap_reports s
             ${whereSql}
             ORDER BY s.report_date DESC, s.created_at DESC, s.id DESC
             LIMIT 5000`,
            params
        );

        const wb = new ExcelJS.Workbook();
        wb.creator = 'System-QGate';
        wb.created = new Date();
        const ws = wb.addWorksheet('Laporan Scrap');

        ws.columns = [
            { header: 'No', key: 'no', width: 6 },
            { header: 'Tanggal', key: 'report_date', width: 14 },
            { header: 'Plant', key: 'plant', width: 12 },
            { header: 'Part Number', key: 'part_number', width: 22 },
            { header: 'Nama Part / Material', key: 'part_name', width: 34 },
            { header: 'Model', key: 'model', width: 16 },
            { header: 'Customer', key: 'customer', width: 18 },
            { header: 'Area', key: 'check_area_code', width: 12 },
            { header: 'Area Asal (Origin)', key: 'origin_area_name_snapshot', width: 22 },
            { header: 'Qty Scrap (pcs)', key: 'qty', width: 16 },
            { header: 'Catatan', key: 'notes', width: 32 },
            { header: 'Pembuat Laporan', key: 'created_by_name', width: 22 },
            { header: 'Waktu Input (WIB)', key: 'created_at', width: 20 },
        ];

        const headerRow = ws.getRow(1);
        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
        headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
        headerRow.height = 24;

        let totalQty = 0;
        listRes.rows.forEach((row, idx) => {
            const qty = Number(row.qty || 0);
            totalQty += qty;
            const createdWib = row.created_at
                ? new Date(new Date(row.created_at).getTime() + 7 * 60 * 60 * 1000)
                      .toISOString()
                      .replace('T', ' ')
                      .slice(0, 16)
                : '';
            ws.addRow({
                no: idx + 1,
                report_date: row.report_date,
                plant: row.plant,
                part_number: row.part_number,
                part_name: row.part_name || '-',
                model: row.model || '-',
                customer: row.customer || '-',
                check_area_code: row.check_area_code || '-',
                origin_area_name_snapshot: row.origin_area_name_snapshot || '-',
                qty,
                notes: row.notes || '-',
                created_by_name: row.created_by_name || '-',
                created_at: createdWib,
            });
        });

        const totalRow = ws.addRow({
            no: '',
            report_date: 'TOTAL',
            plant: '',
            part_number: `${listRes.rows.length} laporan`,
            part_name: '',
            model: '',
            customer: '',
            check_area_code: '',
            origin_area_name_snapshot: '',
            qty: totalQty,
            notes: '',
            created_by_name: '',
            created_at: '',
        });
        totalRow.font = { bold: true };

        const stamp = getJakartaTodayIso();
        res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader(
            'Content-Disposition',
            `attachment; filename="Laporan-Scrap-${stamp}.xlsx"`
        );
        const buf = await wb.xlsx.writeBuffer();
        return res.send(Buffer.from(buf));
    } catch (error) {
        return respondErr(res, error);
    }
});

// Tambah Laporan Scrap baru (Operator: tanggal otomatis terkunci hari ini; non-Operator: boleh adjust tanggal)
router.post('/', async (req, res) => {
    try {
        if (!canCreateScrap(req.user)) {
            return res.status(403).json({
                success: false,
                message: 'Role Anda hanya memiliki izin melihat riwayat Laporan Scrap.',
            });
        }

        const actor = req.user!;
        const allowAdjustDate = canAdjustScrapDate(actor);
        const payload = parseScrapCreatePayload((req.body || {}) as Record<string, unknown>, {
            allowAdjustDate,
        });

        // Resolve data part dari master part_variants
        let partRow: Record<string, unknown> | null = null;
        if (payload.part_variant_id) {
            const r = await pool.query(
                `SELECT id, part_number, material_description, model, product_type,
                        customer, manufactured_by, check_area_code, COALESCE(plant, 'KIIC') AS plant
                 FROM part_variants
                 WHERE id = $1
                 LIMIT 1`,
                [payload.part_variant_id]
            );
            partRow = r.rows[0] || null;
        } else {
            const preferredPlant =
                payload.plant === 'KIIC' || payload.plant === 'GIIC'
                    ? payload.plant
                    : actor.plant === 'GIIC'
                      ? 'GIIC'
                      : 'KIIC';
            const r = await pool.query(
                `SELECT pv.id, pv.part_number, pv.material_description, pv.model, pv.product_type,
                        pv.customer, pv.manufactured_by, pv.check_area_code, COALESCE(pv.plant, 'KIIC') AS plant
                 FROM part_variants pv
                 WHERE lower(pv.part_number) = lower($1)
                    OR EXISTS (
                        SELECT 1 FROM part_barcode_aliases pba
                        WHERE pba.part_variant_id = pv.id
                          AND pba.is_active = true
                          AND lower(pba.barcode_value) = lower($1)
                    )
                 ORDER BY
                    pv.is_active DESC,
                    CASE WHEN pv.plant = $2 THEN 0 ELSE 1 END ASC,
                    pv.id ASC
                 LIMIT 1`,
                [payload.part_number, preferredPlant]
            );
            partRow = r.rows[0] || null;
        }

        if (!partRow) {
            return res.status(404).json({
                success: false,
                message: 'Part Number tidak ditemukan di Data Master. Pastikan Part Number sudah terdaftar.',
            });
        }

        const finalPlant =
            payload.plant ||
            normalizePlacementPlantFilter(partRow.plant) ||
            normalizePlacementPlantFilter(actor.plant) ||
            'KIIC';
        const creatorName = cleanText(actor.name || actor.username, 150) || `User #${actor.id}`;

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const insertRes = await client.query(
                `INSERT INTO scrap_reports (
                    plant, report_date, part_variant_id, part_number, part_name,
                    model, product_type, customer, manufactured_by, check_area_code,
                    qty, notes, created_by, created_by_name
                 )
                 VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
                 RETURNING id, plant, to_char(report_date, 'YYYY-MM-DD') AS report_date,
                           part_variant_id, part_number, part_name, model, product_type,
                           customer, manufactured_by, check_area_code, origin_area_id, origin_area_name_snapshot,
                           qty, notes, created_by, created_by_name, created_at, updated_at`,
                [
                    finalPlant,
                    payload.report_date,
                    Number(partRow.id),
                    String(partRow.part_number || ''),
                    String(partRow.material_description || ''),
                    String(partRow.model || ''),
                    String(partRow.product_type || ''),
                    String(partRow.customer || ''),
                    String(partRow.manufactured_by || ''),
                    String(partRow.check_area_code || ''),
                    payload.qty,
                    payload.notes,
                    actor.id,
                    creatorName,
                ]
            );
            const created = insertRes.rows[0];
            const rawOriginId = (req.body as Record<string, unknown> | undefined)?.origin_area_id;
            const originAreaId =
                rawOriginId !== undefined && rawOriginId !== null && String(rawOriginId).trim() !== ''
                    ? parseStrictPositiveInt(rawOriginId)
                    : null;
            if (originAreaId) {
                const aRes = await client.query(
                    'SELECT id, name FROM inspection_working_areas WHERE id = $1 LIMIT 1',
                    [originAreaId]
                );
                if (aRes.rows[0]) {
                    await client.query(
                        'UPDATE scrap_reports SET origin_area_id = $1, origin_area_name_snapshot = $2 WHERE id = $3',
                        [Number(aRes.rows[0].id), String(aRes.rows[0].name || ''), created.id]
                    );
                    created.origin_area_id = Number(aRes.rows[0].id);
                    created.origin_area_name_snapshot = String(aRes.rows[0].name || '');
                }
            }
            await audit(
                client,
                actor.id,
                'scrap.create',
                'scrap_report',
                created.id,
                null,
                created,
                finalPlant
            );
            await client.query('COMMIT');

            return res.status(201).json({
                success: true,
                item: {
                    ...created,
                    can_edit: canEditScrapRow(actor, created),
                    can_delete: canDeleteScrapRow(actor, created.created_by),
                },
            });
        } catch (txErr) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw txErr;
        } finally {
            client.release();
        }
    } catch (error) {
        return respondErr(res, error);
    }
});

// Edit Laporan Scrap
// - Selain Operator (dengan izin scrap.edit): bebas ubah laporan mana saja termasuk tanggal
// - Operator: hanya boleh ubah laporan milik sendiri dalam batas waktu 24 jam, tanggal laporan tidak bisa diubah
router.put('/:id', async (req, res) => {
    try {
        const actor = req.user!;
        const isNonOp = isNonOperatorActor(actor);
        if (isNonOp && !canEditScrap(actor)) {
            return res.status(403).json({
                success: false,
                message: 'Role Anda tidak memiliki izin mengubah Laporan Scrap.',
            });
        }
        if (!isNonOp && !canCreateScrap(actor)) {
            return res.status(403).json({
                success: false,
                message: 'Tidak memiliki izin mengubah Laporan Scrap.',
            });
        }

        const id = parseStrictPositiveInt(req.params.id);
        if (id === null) {
            return res.status(400).json({
                success: false,
                message: 'ID Laporan Scrap tidak valid.',
            });
        }

        const allowAdjustDate = canAdjustScrapDate(actor);
        const payload = parseScrapCreatePayload((req.body || {}) as Record<string, unknown>, {
            allowAdjustDate,
        });

        let partRow: Record<string, unknown> | null = null;
        if (payload.part_variant_id) {
            const r = await pool.query(
                `SELECT id, part_number, material_description, model, product_type,
                        customer, manufactured_by, check_area_code, COALESCE(plant, 'KIIC') AS plant
                 FROM part_variants
                 WHERE id = $1
                 LIMIT 1`,
                [payload.part_variant_id]
            );
            partRow = r.rows[0] || null;
        } else {
            const preferredPlant =
                payload.plant === 'KIIC' || payload.plant === 'GIIC'
                    ? payload.plant
                    : actor.plant === 'GIIC'
                      ? 'GIIC'
                      : 'KIIC';
            const r = await pool.query(
                `SELECT pv.id, pv.part_number, pv.material_description, pv.model, pv.product_type,
                        pv.customer, pv.manufactured_by, pv.check_area_code, COALESCE(pv.plant, 'KIIC') AS plant
                 FROM part_variants pv
                 WHERE lower(pv.part_number) = lower($1)
                    OR EXISTS (
                        SELECT 1 FROM part_barcode_aliases pba
                        WHERE pba.part_variant_id = pv.id
                          AND pba.is_active = true
                          AND lower(pba.barcode_value) = lower($1)
                    )
                 ORDER BY
                    pv.is_active DESC,
                    CASE WHEN pv.plant = $2 THEN 0 ELSE 1 END ASC,
                    pv.id ASC
                 LIMIT 1`,
                [payload.part_number, preferredPlant]
            );
            partRow = r.rows[0] || null;
        }

        if (!partRow) {
            return res.status(404).json({
                success: false,
                message: 'Part Number tidak ditemukan di Data Master. Pastikan Part Number sudah terdaftar.',
            });
        }

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const existingRes = await client.query(
                `SELECT id, plant, to_char(report_date, 'YYYY-MM-DD') AS report_date,
                        part_variant_id, part_number, part_name, model, product_type,
                        customer, manufactured_by, check_area_code, qty, notes,
                        created_by, created_by_name, created_at, updated_at
                 FROM scrap_reports
                 WHERE id = $1
                 FOR UPDATE`,
                [id]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
                await client.query('ROLLBACK');
                return res.status(404).json({
                    success: false,
                    message: 'Data Laporan Scrap tidak ditemukan.',
                });
            }

            if (!isNonOp) {
                if (Number(existing.created_by) !== actor.id) {
                    await client.query('ROLLBACK');
                    return res.status(403).json({
                        success: false,
                        message: 'Operator hanya dapat mengubah Laporan Scrap milik sendiri.',
                    });
                }
                if (!isWithinScrapEditWindow(existing.created_at)) {
                    await client.query('ROLLBACK');
                    return res.status(403).json({
                        success: false,
                        message:
                            'Batas waktu edit 24 jam telah terlewati. Hubungi Supervisor atau Admin QC untuk mengubah laporan ini.',
                    });
                }
            }

            const finalPlant =
                payload.plant ||
                normalizePlacementPlantFilter(partRow.plant) ||
                normalizePlacementPlantFilter(existing.plant) ||
                'KIIC';
            const finalReportDate = allowAdjustDate ? payload.report_date : String(existing.report_date);

            const updateRes = await client.query(
                `UPDATE scrap_reports
                 SET plant = $1,
                     report_date = $2::date,
                     part_variant_id = $3,
                     part_number = $4,
                     part_name = $5,
                     model = $6,
                     product_type = $7,
                     customer = $8,
                     manufactured_by = $9,
                     check_area_code = $10,
                     qty = $11,
                     notes = $12,
                     updated_at = now()
                 WHERE id = $13
                 RETURNING id, plant, to_char(report_date, 'YYYY-MM-DD') AS report_date,
                           part_variant_id, part_number, part_name, model, product_type,
                           customer, manufactured_by, check_area_code, origin_area_id, origin_area_name_snapshot,
                           qty, notes, created_by, created_by_name, created_at, updated_at`,
                [
                    finalPlant,
                    finalReportDate,
                    Number(partRow.id),
                    String(partRow.part_number || ''),
                    String(partRow.material_description || ''),
                    String(partRow.model || ''),
                    String(partRow.product_type || ''),
                    String(partRow.customer || ''),
                    String(partRow.manufactured_by || ''),
                    String(partRow.check_area_code || ''),
                    payload.qty,
                    payload.notes,
                    id,
                ]
            );
            const updated = updateRes.rows[0];
            const rawEditOrigin = (req.body as Record<string, unknown> | undefined)?.origin_area_id;
            if (rawEditOrigin !== undefined) {
                const editOriginId =
                    rawEditOrigin !== null && String(rawEditOrigin).trim() !== ''
                        ? parseStrictPositiveInt(rawEditOrigin)
                        : null;
                if (editOriginId) {
                    const aRes = await client.query(
                        'SELECT id, name FROM inspection_working_areas WHERE id = $1 LIMIT 1',
                        [editOriginId]
                    );
                    if (aRes.rows[0]) {
                        await client.query(
                            'UPDATE scrap_reports SET origin_area_id = $1, origin_area_name_snapshot = $2 WHERE id = $3',
                            [Number(aRes.rows[0].id), String(aRes.rows[0].name || ''), id]
                        );
                        updated.origin_area_id = Number(aRes.rows[0].id);
                        updated.origin_area_name_snapshot = String(aRes.rows[0].name || '');
                    }
                } else {
                    await client.query(
                        "UPDATE scrap_reports SET origin_area_id = NULL, origin_area_name_snapshot = '' WHERE id = $1",
                        [id]
                    );
                    updated.origin_area_id = null;
                    updated.origin_area_name_snapshot = '';
                }
            }
            await audit(
                client,
                actor.id,
                'scrap.update',
                'scrap_report',
                id,
                existing,
                updated,
                finalPlant
            );
            await client.query('COMMIT');

            return res.json({
                success: true,
                item: {
                    ...updated,
                    can_edit: canEditScrapRow(actor, updated),
                    can_delete: canDeleteScrapRow(actor, updated.created_by),
                },
            });
        } catch (txErr) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw txErr;
        } finally {
            client.release();
        }
    } catch (error) {
        return respondErr(res, error);
    }
});

// Hapus Laporan Scrap (selain Operator dengan izin scrap.delete)
router.delete('/:id', async (req, res) => {
    try {
        if (!canDeleteScrap(req.user)) {
            return res.status(403).json({
                success: false,
                message: 'Tidak memiliki izin menghapus Laporan Scrap.',
            });
        }

        const id = parseStrictPositiveInt(req.params.id);
        if (id === null) {
            return res.status(400).json({
                success: false,
                message: 'ID Laporan Scrap tidak valid.',
            });
        }
        const actor = req.user!;

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const existingRes = await client.query(
                `SELECT id, plant, to_char(report_date, 'YYYY-MM-DD') AS report_date,
                        part_variant_id, part_number, part_name, qty, notes,
                        created_by, created_by_name
                 FROM scrap_reports
                 WHERE id = $1
                 FOR UPDATE`,
                [id]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
                await client.query('ROLLBACK');
                return res.status(404).json({
                    success: false,
                    message: 'Data Laporan Scrap tidak ditemukan.',
                });
            }

            if (!canDeleteScrapRow(actor, existing.created_by)) {
                await client.query('ROLLBACK');
                return res.status(403).json({
                    success: false,
                    message: 'Hanya pembuat laporan, Admin QC, Supervisor, atau Super Admin yang dapat menghapus data ini.',
                });
            }

            await client.query('DELETE FROM scrap_reports WHERE id = $1', [id]);
            await audit(
                client,
                actor.id,
                'scrap.delete',
                'scrap_report',
                id,
                existing,
                null,
                existing.plant
            );
            await client.query('COMMIT');

            return res.json({ success: true, deleted_id: id });
        } catch (txErr) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw txErr;
        } finally {
            client.release();
        }
    } catch (error) {
        return respondErr(res, error);
    }
});

export default router;
