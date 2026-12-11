import { Router, Response } from 'express';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { errorResponse, fail } from '../access/administration';
import { cleanText, parseStrictPositiveInt, validateIsoDateString } from '../irq/validation';
import { hasSimplificationSchema, normalizePlacementPlantFilter } from '../irq/masters';

const router = Router();
router.use(requireAuth, requirePermission('audit.view', 'audit.log'));

const respondError = (res: Response, error: unknown) => {
    const mapped = errorResponse(error);
    return res.status(mapped.status).json({ success: false, message: mapped.message });
};

router.get('/', async (req, res) => {
    try {
        const page = parseStrictPositiveInt(req.query.page) || 1;
        const rawLimit = parseStrictPositiveInt(req.query.limit) || 20;
        const limit = Math.min(100, Math.max(1, rawLimit));
        const offset = (page - 1) * limit;

        const hasExt = await hasSimplificationSchema(pool);
        const conditions: string[] = [];
        const params: unknown[] = [];

        const plantFilter = normalizePlacementPlantFilter(req.query.plant);
        if (plantFilter && hasExt) {
            params.push(plantFilter);
            conditions.push(`al.plant = $${params.length}`);
        }

        const action = cleanText(req.query.action, 100);
        if (action) {
            params.push(action);
            conditions.push(`al.action = $${params.length}`);
        }

        const entityType = cleanText(req.query.entity_type, 100);
        if (entityType) {
            params.push(entityType);
            conditions.push(`al.entity_type = $${params.length}`);
        }

        if (req.query.from_date) {
            const d = validateIsoDateString(req.query.from_date);
            if (!d) fail(400, 'from_date harus berformat YYYY-MM-DD.');
            params.push(d);
            conditions.push(`al.created_at >= $${params.length}::date`);
        }

        if (req.query.to_date) {
            const d = validateIsoDateString(req.query.to_date);
            if (!d) fail(400, 'to_date harus berformat YYYY-MM-DD.');
            params.push(d);
            conditions.push(`al.created_at < ($${params.length}::date + interval '1 day')`);
        }

        const actorQ = cleanText(req.query.actor_q, 100);
        if (actorQ) {
            params.push(`%${actorQ}%`);
            conditions.push(
                `(COALESCE(u.name, '') ILIKE $${params.length} OR COALESCE(u.username, '') ILIKE $${params.length})`
            );
        }

        const search = cleanText(req.query.search, 120);
        if (search) {
            params.push(`%${search}%`);
            conditions.push(
                `(al.action ILIKE $${params.length} OR al.entity_type ILIKE $${params.length} OR COALESCE(al.entity_id, '') ILIKE $${params.length} OR COALESCE(u.name, '') ILIKE $${params.length})`
            );
        }

        const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

        const countRes = await pool.query(
            `SELECT COUNT(*)::int AS total
             FROM audit_logs al
             LEFT JOIN users u ON u.id = al.actor_user_id
             ${whereSql}`,
            params
        );
        const total = countRes.rows[0].total as number;

        const listParams = [...params, limit, offset];
        const rowsRes = await pool.query(
            `SELECT al.id, ${hasExt ? 'al.plant,' : 'NULL::text AS plant,'}
                    al.actor_user_id, u.name AS actor_name, u.username AS actor_username,
                    al.action, al.entity_type, al.entity_id, al.before_value, al.after_value, al.created_at
             FROM audit_logs al
             LEFT JOIN users u ON u.id = al.actor_user_id
             ${whereSql}
             ORDER BY al.created_at DESC, al.id DESC
             LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
            listParams
        );

        const [actionsRes, entitiesRes] = await Promise.all([
            pool.query('SELECT DISTINCT action FROM audit_logs ORDER BY action ASC LIMIT 200'),
            pool.query('SELECT DISTINCT entity_type FROM audit_logs ORDER BY entity_type ASC LIMIT 200'),
        ]);

        return res.json({
            success: true,
            items: rowsRes.rows,
            pagination: {
                page,
                limit,
                total,
                total_pages: Math.max(1, Math.ceil(total / limit)),
            },
            filter_options: {
                actions: actionsRes.rows.map((r: { action: string }) => r.action),
                entity_types: entitiesRes.rows.map((r: { entity_type: string }) => r.entity_type),
            },
        });
    } catch (error) {
        return respondError(res, error);
    }
});

export default router;
