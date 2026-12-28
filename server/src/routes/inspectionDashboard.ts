import { Router, Response } from 'express';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { errorResponse } from '../access/administration';
import { generateSignedPhotoUrl } from '../utils/signedUrl';
import {
    exportInspectionDashboardWorkbook,
    getInspectionDashboardRecords,
    getInspectionDashboardSummary,
} from '../irq/dashboard';
import { getQGateChainAnalytics } from '../irq/chainAnalytics';
import {
    createCustomerDeliveryLog,
    deleteCustomerDeliveryLog,
    listCustomerDeliveryLogs,
} from '../irq/flowTemplates';
import { isNonOperatorActor } from '../irq/reoccurrence';
import { getActorScopeConstraint, isSystemSuperAdmin } from '../irq/validation';
import { normalizePlacementPlantFilter } from '../irq/masters';

const router = Router();
router.use(
    requireAuth,
    requirePermission('inspection_dashboard.view', 'inspection.dashboard')
);

const respondError = (res: Response, error: unknown) => {
    const mapped = errorResponse(error);
    return res.status(mapped.status).json({ success: false, message: mapped.message });
};

router.get('/summary', async (req, res) => {
    try {
        const data = await getInspectionDashboardSummary(req.user!, req.query);
        return res.json({ success: true, ...data });
    } catch (error) {
        return respondError(res, error);
    }
});

router.get('/records', async (req, res) => {
    try {
        const data = await getInspectionDashboardRecords(req.user!, req.query);
        return res.json({ success: true, ...data });
    } catch (error) {
        return respondError(res, error);
    }
});

function canCreateDeliveryLog(actor: { role_name?: string | null; permissions?: string[] }): boolean {
    if (!isNonOperatorActor(actor as never)) return false;
    if ((actor.role_name || '').trim().toLowerCase() === 'super admin') return true;
    const perms = Array.isArray(actor.permissions) ? actor.permissions : [];
    return perms.includes('qgate_chain.create') || perms.includes('master.manage');
}

function canDeleteDeliveryLog(actor: { role_name?: string | null; permissions?: string[] }): boolean {
    if (!isNonOperatorActor(actor as never)) return false;
    if ((actor.role_name || '').trim().toLowerCase() === 'super admin') return true;
    const perms = Array.isArray(actor.permissions) ? actor.permissions : [];
    return perms.includes('qgate_chain.delete') || perms.includes('master.manage');
}

router.get('/chain', async (req, res) => {
    try {
        const data = await getQGateChainAnalytics(req.user!, req.query as Record<string, unknown>);
        return res.json({
            success: true,
            ...data,
            capabilities: {
                can_create_delivery: canCreateDeliveryLog(req.user!),
                can_delete_delivery: canDeleteDeliveryLog(req.user!),
            },
        });
    } catch (error) {
        return respondError(res, error);
    }
});

router.get('/customer-delivery', async (req, res) => {
    try {
        const items = await listCustomerDeliveryLogs(req.query as Record<string, unknown>);
        return res.json({
            success: true,
            items,
            capabilities: {
                can_create_delivery: canCreateDeliveryLog(req.user!),
                can_delete_delivery: canDeleteDeliveryLog(req.user!),
            },
        });
    } catch (error) {
        return respondError(res, error);
    }
});

router.post('/customer-delivery', async (req, res) => {
    try {
        if (!canCreateDeliveryLog(req.user!)) {
            return res.status(403).json({
                success: false,
                message: 'Role Anda tidak memiliki izin mencatat Qty Delivery Customer (butuh izin qgate_chain.create).',
            });
        }
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const item = await createCustomerDeliveryLog(
                client,
                req.user!,
                (req.body || {}) as Record<string, unknown>
            );
            await client.query('COMMIT');
            return res.status(201).json({ success: true, item });
        } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw err;
        } finally {
            client.release();
        }
    } catch (error) {
        return respondError(res, error);
    }
});

router.delete('/customer-delivery/:id', async (req, res) => {
    try {
        if (!canDeleteDeliveryLog(req.user!)) {
            return res.status(403).json({
                success: false,
                message: 'Role Anda tidak memiliki izin menghapus Qty Delivery Customer (butuh izin qgate_chain.delete).',
            });
        }
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const deleted = await deleteCustomerDeliveryLog(client, req.user!.id, req.params.id);
            await client.query('COMMIT');
            return res.json({ success: true, deleted });
        } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw err;
        } finally {
            client.release();
        }
    } catch (error) {
        return respondError(res, error);
    }
});

router.get('/repeat-ng-detail', async (req, res) => {
    try {
        const actor = req.user!;
        const partNumber = typeof req.query.part_number === 'string' ? req.query.part_number.trim() : '';
        const spesifik = typeof req.query.spesifik_part_ng === 'string' ? req.query.spesifik_part_ng.trim() : '';
        if (!partNumber) {
            return res.status(400).json({ success: false, message: 'part_number wajib diisi.' });
        }
        const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
        const scope = await getActorScopeConstraint(actor, pool);
        const plant = normalizePlacementPlantFilter(req.query.plant);

        const hasDefSubpart = Boolean(
            (
                await pool.query(
                    "SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'inspection_line_defects' AND column_name = 'subpart_name_snapshot'"
                )
            ).rowCount
        );
        const hasTrouble = Boolean(
            (
                await pool.query(
                    "SELECT to_regclass(quote_ident(current_schema()) || '.trouble_registrations') IS NOT NULL AS ok"
                )
            ).rows[0]?.ok
        );
        const hasDefectPhoto = Boolean(
            (
                await pool.query(
                    "SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'inspection_line_photos' AND column_name = 'defect_id'"
                )
            ).rowCount
        );

        const spExpr = hasDefSubpart
            ? "COALESCE(NULLIF(btrim(d.subpart_name_snapshot), ''), NULLIF(btrim(d.specified_ng_part), ''), 'Umum / Tanpa Spesifik')"
            : "COALESCE(NULLIF(btrim(d.specified_ng_part), ''), 'Umum / Tanpa Spesifik')";

        const params: unknown[] = [partNumber];
        const conds: string[] = ["b.status = 'active'", 'lower(l.part_number) = lower($1)'];
        if (spesifik) {
            params.push(spesifik);
            conds.push(`lower(${spExpr}) = lower($${params.length})`);
        }
        if (plant) {
            params.push(plant);
            conds.push(`upper(b.plant) = $${params.length}`);
        }
        if (!isSuper && !scope.unrestricted) {
            if (!scope.allowedAreaIds.length) {
                conds.push('1 = 0');
            } else {
                params.push(scope.allowedAreaIds);
                conds.push(`b.working_area_id = ANY($${params.length}::int[])`);
            }
        }

        const incidentsRes = await pool.query(
            `SELECT
                b.id AS batch_id, b.receipt_code, b.plant,
                to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
                b.shift_name_snapshot AS shift_name,
                b.working_area_name_snapshot AS working_area_name,
                COALESCE(b.qgate_name_snapshot, '') AS qgate_name,
                b.inspector_name_snapshot AS inspector_name,
                b.created_at,
                l.id AS line_id, l.part_number, l.part_name, l.model, l.customer,
                d.id AS defect_id, d.ng_type_name_snapshot AS ng_type_name,
                ${spExpr} AS spesifik_part_ng,
                d.ng_qty, d.repair_ok_qty,
                ${hasTrouble ? 'tr.id AS trouble_id, tr.status AS trouble_status, tr.severity AS trouble_severity' : 'NULL::int AS trouble_id, NULL::text AS trouble_status, NULL::text AS trouble_severity'}
             FROM inspection_batches b
             JOIN inspection_lines l ON l.batch_id = b.id
             JOIN inspection_line_defects d ON d.line_id = l.id
             ${hasTrouble ? 'LEFT JOIN trouble_registrations tr ON tr.batch_id = b.id' : ''}
             WHERE ${conds.join(' AND ')}
             ORDER BY b.working_date DESC, b.created_at DESC, d.id DESC
             LIMIT 100`,
            params
        );

        const defectIds = incidentsRes.rows.map((r) => r.defect_id);
        const lineIds = [...new Set(incidentsRes.rows.map((r) => r.line_id))];
        const photosByDefect = new Map<number, Array<{ id: number; original_name: string; view_url: string }>>();
        if (defectIds.length && hasDefectPhoto) {
            const pRes = await pool.query(
                `SELECT id, defect_id, line_id, original_name
                 FROM inspection_line_photos
                 WHERE defect_id = ANY($1::int[]) OR (defect_id IS NULL AND line_id = ANY($2::int[]))
                 ORDER BY photo_order ASC, id ASC`,
                [defectIds, lineIds]
            );
            for (const p of pRes.rows) {
                const targetKey = p.defect_id || -p.line_id;
                const list = photosByDefect.get(targetKey) || [];
                list.push({
                    id: p.id,
                    original_name: p.original_name,
                    view_url: generateSignedPhotoUrl(p.id),
                });
                photosByDefect.set(targetKey, list);
            }
        }

        const incidents = incidentsRes.rows.map((r) => ({
            ...r,
            photos: photosByDefect.get(r.defect_id) || photosByDefect.get(-r.line_id) || [],
        }));

        return res.json({
            success: true,
            part_number: partNumber,
            spesifik_part_ng: spesifik,
            total_incidents: incidents.length,
            total_ng_qty: incidents.reduce((sum, item) => sum + Number(item.ng_qty || 0), 0),
            incidents,
        });
    } catch (error) {
        return respondError(res, error);
    }
});

router.get(
    '/export',
    requirePermission('inspection_dashboard.export', 'inspection.dashboard'),
    async (req, res) => {
        try {
            const workbook = await exportInspectionDashboardWorkbook(req.user!, req.query);
            const filename = `dashboard_inspeksi_${new Date().toISOString().slice(0, 10)}.xlsx`;
            res.setHeader(
                'Content-Type',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            );
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            await workbook.xlsx.write(res);
            res.end();
        } catch (error) {
            if (!res.headersSent) {
                return respondError(res, error);
            }
        }
    }
);

export default router;
