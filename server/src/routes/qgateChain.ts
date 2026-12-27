import { Router, Response } from 'express';
import { pool } from '../db';
import { requireAuth } from '../middleware/auth';
import type { AccessUser } from '../access/repository';
import { errorResponse } from '../access/administration';
import { isNonOperatorActor } from '../irq/reoccurrence';
import { ensurePhase3Bootstrap } from '../irq/phase3Bootstrap';
import { listWorkingAreas, normalizePlantFilter } from '../irq/masters';
import {
    assignPartsToFlowTemplate,
    createFlowTemplate,
    deleteFlowTemplate,
    listFlowTemplates,
    listNgOriginDefaults,
    saveNgOriginDefaults,
    updateFlowTemplate,
} from '../irq/flowTemplates';

const router = Router();

function isSuperAdmin(actor: AccessUser | null | undefined): boolean {
    return (actor?.role_name || '').trim().toLowerCase() === 'super admin';
}

function hasAnyPerm(actor: AccessUser | null | undefined, keys: string[]): boolean {
    if (!actor || !isNonOperatorActor(actor)) return false;
    if (isSuperAdmin(actor)) return true;
    const perms = Array.isArray(actor.permissions) ? actor.permissions : [];
    return keys.some((k) => perms.includes(k));
}

const canView = (u: AccessUser | undefined) =>
    hasAnyPerm(u, [
        'qgate_chain.view',
        'qgate_chain.create',
        'qgate_chain.edit',
        'qgate_chain.delete',
        'qgate_chain.export',
        'master.manage',
    ]);
const canCreate = (u: AccessUser | undefined) => hasAnyPerm(u, ['qgate_chain.create', 'master.manage']);
const canEdit = (u: AccessUser | undefined) => hasAnyPerm(u, ['qgate_chain.edit', 'master.manage']);
const canDelete = (u: AccessUser | undefined) => hasAnyPerm(u, ['qgate_chain.delete', 'master.manage']);

function respondError(res: Response, error: unknown) {
    const mapped = errorResponse(error);
    return res.status(mapped.status).json({ success: false, message: mapped.message });
}

router.use(requireAuth);
router.use(async (req, res, next) => {
    if (!isNonOperatorActor(req.user!)) {
        return res.status(403).json({
            success: false,
            message: 'Pengaturan Alur Q-Gate Chain hanya dapat diakses oleh role selain Operator.',
        });
    }
    await ensurePhase3Bootstrap(pool);
    return next();
});

router.get('/areas', async (req, res) => {
    try {
        if (!canView(req.user)) {
            return res.status(403).json({ success: false, message: 'Tidak memiliki izin melihat Alur Q-Gate Chain.' });
        }
        const items = await listWorkingAreas(req.query as Record<string, unknown>);
        return res.json({ success: true, items });
    } catch (e) {
        return respondError(res, e);
    }
});

router.get('/parts', async (req, res) => {
    try {
        if (!canView(req.user)) {
            return res.status(403).json({ success: false, message: 'Tidak memiliki izin melihat Part Alur Q-Gate Chain.' });
        }
        const plant = normalizePlantFilter(req.query.plant);
        const params: unknown[] = [];
        const conds: string[] = ['is_active = true'];
        if (plant) {
            params.push(plant);
            conds.push(`plant = $${params.length}`);
        }
        const resParts = await pool.query(
            `SELECT id, part_number, material_description, model, customer, plant, flow_template_id
             FROM part_variants
             WHERE ${conds.join(' AND ')}
             ORDER BY part_number ASC, id ASC
             LIMIT 500`,
            params
        );
        return res.json({ success: true, items: resParts.rows });
    } catch (e) {
        return respondError(res, e);
    }
});

router.get('/flow-templates', async (req, res) => {
    try {
        if (!canView(req.user)) {
            return res.status(403).json({ success: false, message: 'Tidak memiliki izin melihat Alur Q-Gate Chain.' });
        }
        const items = await listFlowTemplates(req.query as Record<string, unknown>);
        return res.json({
            success: true,
            items,
            capabilities: {
                can_create: canCreate(req.user),
                can_edit: canEdit(req.user),
                can_delete: canDelete(req.user),
            },
        });
    } catch (e) {
        return respondError(res, e);
    }
});

router.post('/flow-templates', async (req, res) => {
    try {
        if (!canCreate(req.user)) {
            return res.status(403).json({ success: false, message: 'Role Anda tidak memiliki izin membuat template alur Q-Gate.' });
        }
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const item = await createFlowTemplate(client, req.user!.id, (req.body || {}) as Record<string, unknown>);
            await client.query('COMMIT');
            return res.status(201).json({ success: true, item, message: 'Template alur Q-Gate berhasil dibuat.' });
        } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw err;
        } finally {
            client.release();
        }
    } catch (e) {
        return respondError(res, e);
    }
});

router.put('/flow-templates/:id', async (req, res) => {
    try {
        if (!canEdit(req.user)) {
            return res.status(403).json({ success: false, message: 'Role Anda tidak memiliki izin mengubah template alur Q-Gate.' });
        }
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const item = await updateFlowTemplate(
                client,
                req.user!.id,
                req.params.id,
                (req.body || {}) as Record<string, unknown>
            );
            await client.query('COMMIT');
            return res.json({ success: true, item, message: 'Template alur Q-Gate berhasil diperbarui.' });
        } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw err;
        } finally {
            client.release();
        }
    } catch (e) {
        return respondError(res, e);
    }
});

router.delete('/flow-templates/:id', async (req, res) => {
    try {
        if (!canDelete(req.user)) {
            return res.status(403).json({ success: false, message: 'Role Anda tidak memiliki izin menghapus template alur Q-Gate.' });
        }
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const deleted = await deleteFlowTemplate(client, req.user!.id, req.params.id);
            await client.query('COMMIT');
            return res.json({ success: true, deleted, message: `Template "${deleted.name}" berhasil dihapus.` });
        } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw err;
        } finally {
            client.release();
        }
    } catch (e) {
        return respondError(res, e);
    }
});

router.post('/flow-templates/:id/assign-parts', async (req, res) => {
    try {
        if (!canEdit(req.user)) {
            return res.status(403).json({ success: false, message: 'Role Anda tidak memiliki izin menautkan Part ke alur Q-Gate.' });
        }
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const result = await assignPartsToFlowTemplate(
                client,
                req.user!.id,
                req.params.id,
                (req.body || {}) as Record<string, unknown>
            );
            await client.query('COMMIT');
            return res.json({
                success: true,
                ...result,
                message: `${result.updated_count} Part Number berhasil ditautkan ke template alur.`,
            });
        } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw err;
        } finally {
            client.release();
        }
    } catch (e) {
        return respondError(res, e);
    }
});

router.get('/ng-origin-defaults', async (req, res) => {
    try {
        if (!canView(req.user)) {
            return res.status(403).json({ success: false, message: 'Tidak memiliki izin melihat pemetaan Area Asal NG.' });
        }
        const data = await listNgOriginDefaults(req.query as Record<string, unknown>);
        return res.json({ success: true, ...data, can_edit: canEdit(req.user) });
    } catch (e) {
        return respondError(res, e);
    }
});

router.put('/ng-origin-defaults', async (req, res) => {
    try {
        if (!canEdit(req.user)) {
            return res.status(403).json({ success: false, message: 'Role Anda tidak memiliki izin mengubah pemetaan Area Asal NG.' });
        }
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const result = await saveNgOriginDefaults(
                client,
                req.user!.id,
                (req.body || {}) as Record<string, unknown>
            );
            await client.query('COMMIT');
            return res.json({
                success: true,
                ...result,
                message: `${result.saved} pemetaan default area asal NG berhasil disimpan.`,
            });
        } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw err;
        } finally {
            client.release();
        }
    } catch (e) {
        return respondError(res, e);
    }
});

export default router;
