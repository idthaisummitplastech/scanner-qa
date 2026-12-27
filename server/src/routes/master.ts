import { Router, Response } from 'express';
import multer from 'multer';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { errorResponse, fail, mutation } from '../access/administration';
import {
    listWorkingAreas,
    createWorkingArea,
    updateWorkingArea,
    deleteWorkingArea,
    bulkDeleteWorkingAreas,
    syncWorkingAreaPartLinks,
    listWorkingAreaParts,
    mutateWorkingAreaPartLinks,
    lookupMasterByCode,
    listShifts,
    createShift,
    updateShift,
    listInspectionTypes,
    createInspectionType,
    updateInspectionType,
    listMethods,
    createMethod,
    updateMethod,
    listNgTypes,
    createNgType,
    updateNgType,
    deleteNgType,
    bulkDeleteNgTypes,
    listQGates,
    createQGate,
    updateQGate,
    deleteQGate,
    bulkDeleteQGates,
    copyMasterItemsToPlant,
    listSubparts,
    createSubpart,
    updateSubpart,
    deleteSubpart,
    bulkDeleteSubparts,
    listParts,
    getPartDetail,
    createPart,
    updatePart,
    deletePart,
    bulkDeleteParts,
} from '../irq/masters';
import {
    commitMasterImport,
    masterTemplate,
    normalizeTarget,
    previewMasterImport,
} from '../irq/masterImport';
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
router.use(requireAuth, requirePermission('master.manage', 'master'));

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
        if (!file.originalname.toLowerCase().endsWith('.xlsx')) {
            return cb(new Error('Hanya file .xlsx maksimal 5 MB yang didukung.'));
        }
        cb(null, true);
    },
});

const respondError = (res: Response, e: unknown) => {
    const x = errorResponse(e);
    return res.status(x.status).json({ success: false, message: x.message });
};

/* ─── Working Areas ─── */
router.get('/areas', async (req, res) => {
    try {
        res.json({ success: true, items: await listWorkingAreas(req.query) });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/areas', async (req, res) => {
    try {
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            createWorkingArea(db, actor.id, req.body)
        );
        res.status(201).json({ success: true, item, message: 'Area kerja ditambahkan.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.put('/areas/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            updateWorkingArea(db, actor.id, idParam, req.body)
        );
        res.json({ success: true, item, message: 'Area kerja berhasil diperbarui.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.delete('/areas/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const deleted = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            deleteWorkingArea(db, actor.id, idParam)
        );
        res.json({ success: true, deleted, message: `Area kerja "${deleted.name}" berhasil dihapus permanen.` });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/areas/bulk-delete', async (req, res) => {
    try {
        const result = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            bulkDeleteWorkingAreas(db, actor.id, req.body?.ids)
        );
        res.json({
            success: true,
            ...result,
            message: result.blocked_count
                ? `${result.deleted_count} area kerja dihapus, ${result.blocked_count} dilewati karena masih dipakai.`
                : `${result.deleted_count} area kerja berhasil dihapus permanen.`,
        });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/areas/:id/sync-parts', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const modeRaw = req.body?.mode;
        const mode =
            modeRaw === 'supplier' || modeRaw === 'customer' ? modeRaw : 'check_area';
        const keyword = typeof req.body?.keyword === 'string' ? req.body.keyword : '';
        const result = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            syncWorkingAreaPartLinks(db, actor.id, idParam, mode, keyword)
        );
        res.json({
            success: true,
            ...result,
            message: `${result.linked_count} part baru ditautkan ke area kerja ini.`,
        });
    } catch (e) {
        respondError(res, e);
    }
});

router.get('/areas/:id/parts', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        res.json({ success: true, ...(await listWorkingAreaParts(idParam, req.query)) });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/areas/:id/parts', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const result = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            mutateWorkingAreaPartLinks(db, actor.id, idParam, req.body)
        );
        res.json({
            success: true,
            ...result,
            message: 'Tautan part pada area kerja berhasil diperbarui.',
        });
    } catch (e) {
        respondError(res, e);
    }
});

router.get('/lookup-code', async (req, res) => {
    try {
        res.json({ success: true, ...(await lookupMasterByCode(req.query)) });
    } catch (e) {
        respondError(res, e);
    }
});

/* ─── Shifts ─── */
router.get('/shifts', async (_req, res) => {
    try {
        res.json({ success: true, items: await listShifts() });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/shifts', async (req, res) => {
    try {
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            createShift(db, actor.id, req.body)
        );
        res.status(201).json({ success: true, item, message: 'Shift ditambahkan.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.put('/shifts/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            updateShift(db, actor.id, idParam, req.body)
        );
        res.json({ success: true, item, message: 'Shift diperbarui.' });
    } catch (e) {
        respondError(res, e);
    }
});

/* ─── Inspection Types ─── */
router.get('/inspection-types', async (_req, res) => {
    try {
        res.json({ success: true, items: await listInspectionTypes() });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/inspection-types', async (req, res) => {
    try {
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            createInspectionType(db, actor.id, req.body)
        );
        res.status(201).json({ success: true, item, message: 'Jenis inspeksi ditambahkan.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.put('/inspection-types/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            updateInspectionType(db, actor.id, idParam, req.body)
        );
        res.json({ success: true, item, message: 'Jenis inspeksi diperbarui.' });
    } catch (e) {
        respondError(res, e);
    }
});

/* ─── Inspection Methods ─── */
router.get('/methods', async (_req, res) => {
    try {
        res.json({ success: true, items: await listMethods() });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/methods', async (req, res) => {
    try {
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            createMethod(db, actor.id, req.body)
        );
        res.status(201).json({ success: true, item, message: 'Metode pemeriksaan ditambahkan.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.put('/methods/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            updateMethod(db, actor.id, idParam, req.body)
        );
        res.json({ success: true, item, message: 'Metode pemeriksaan diperbarui.' });
    } catch (e) {
        respondError(res, e);
    }
});

/* ─── NG Types ─── */
router.get('/ng-types', async (req, res) => {
    try {
        res.json({ success: true, ...(await listNgTypes(req.query)) });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/ng-types', async (req, res) => {
    try {
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            createNgType(db, actor.id, req.body)
        );
        res.status(201).json({ success: true, item, message: 'Jenis NG ditambahkan.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.put('/ng-types/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            updateNgType(db, actor.id, idParam, req.body)
        );
        res.json({ success: true, item, message: 'Jenis NG berhasil diperbarui.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.delete('/ng-types/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const deleted = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            deleteNgType(db, actor.id, idParam)
        );
        res.json({ success: true, deleted, message: `Jenis NG "${deleted.name}" berhasil dihapus permanen.` });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/ng-types/bulk-delete', async (req, res) => {
    try {
        const result = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            bulkDeleteNgTypes(db, actor.id, req.body?.ids)
        );
        res.json({
            success: true,
            ...result,
            message: result.blocked_count
                ? `${result.deleted_count} jenis NG dihapus, ${result.blocked_count} dilewati karena sudah tercatat di inspeksi.`
                : `${result.deleted_count} jenis NG berhasil dihapus permanen.`,
        });
    } catch (e) {
        respondError(res, e);
    }
});

/* ─── QGates ─── */
router.get('/qgates', async (req, res) => {
    try {
        res.json({ success: true, items: await listQGates(req.query) });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/qgates', async (req, res) => {
    try {
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            createQGate(db, actor.id, req.body)
        );
        res.status(201).json({ success: true, item, message: 'QGate ditambahkan.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.put('/qgates/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            updateQGate(db, actor.id, idParam, req.body)
        );
        res.json({ success: true, item, message: 'QGate berhasil diperbarui.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.delete('/qgates/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const deleted = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            deleteQGate(db, actor.id, idParam)
        );
        res.json({ success: true, deleted, message: `QGate "${deleted.name}" berhasil dihapus permanen.` });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/qgates/bulk-delete', async (req, res) => {
    try {
        const result = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            bulkDeleteQGates(db, actor.id, req.body?.ids)
        );
        res.json({
            success: true,
            ...result,
            message: result.blocked_count
                ? `${result.deleted_count} QGate dihapus, ${result.blocked_count} dilewati karena sudah dipakai di riwayat inspeksi.`
                : `${result.deleted_count} QGate berhasil dihapus permanen.`,
        });
    } catch (e) {
        respondError(res, e);
    }
});

/* ─── Subparts ─── */
router.get('/subparts', async (req, res) => {
    try {
        res.json({ success: true, ...(await listSubparts(req.query)) });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/subparts', async (req, res) => {
    try {
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            createSubpart(db, actor.id, req.body)
        );
        res.status(201).json({ success: true, item, message: 'Subpart ditambahkan.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.put('/subparts/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            updateSubpart(db, actor.id, idParam, req.body)
        );
        res.json({ success: true, item, message: 'Spesifik Part NG berhasil diperbarui.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.delete('/subparts/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const deleted = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            deleteSubpart(db, actor.id, idParam)
        );
        res.json({ success: true, deleted, message: `Spesifik Part NG "${deleted.name}" berhasil dihapus permanen.` });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/subparts/bulk-delete', async (req, res) => {
    try {
        const result = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            bulkDeleteSubparts(db, actor.id, req.body?.ids)
        );
        res.json({
            success: true,
            ...result,
            message: result.blocked_count
                ? `${result.deleted_count} Spesifik Part NG dihapus, ${result.blocked_count} dilewati karena sudah tercatat di inspeksi.`
                : `${result.deleted_count} Spesifik Part NG berhasil dihapus permanen.`,
        });
    } catch (e) {
        respondError(res, e);
    }
});

/* ─── Part Variants ─── */
router.get('/parts', async (req, res) => {
    try {
        res.json({ success: true, ...(await listParts(req.query)) });
    } catch (e) {
        respondError(res, e);
    }
});

router.get('/parts/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        res.json({ success: true, item: await getPartDetail(pool, idParam) });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/parts', async (req, res) => {
    try {
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            createPart(db, actor.id, req.body)
        );
        res.status(201).json({ success: true, item, message: 'Part master ditambahkan.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.put('/parts/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            updatePart(db, actor.id, idParam, req.body)
        );
        res.json({ success: true, item, message: 'Part master berhasil diperbarui.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.delete('/parts/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const deleted = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            deletePart(db, actor.id, idParam)
        );
        res.json({ success: true, deleted, message: `Part "${deleted.part_number}" berhasil dihapus permanen.` });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/parts/bulk-delete', async (req, res) => {
    try {
        const result = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            bulkDeleteParts(db, actor.id, req.body?.ids)
        );
        res.json({
            success: true,
            ...result,
            message: result.blocked_count
                ? `${result.deleted_count} part dihapus, ${result.blocked_count} dilewati karena sudah dipakai di riwayat inspeksi.`
                : `${result.deleted_count} part berhasil dihapus permanen.`,
        });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/copy-to-plant', async (req, res) => {
    try {
        const result = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            copyMasterItemsToPlant(db, actor.id, req.body || {})
        );
        const entityLabel =
            result.entity === 'parts'
                ? 'Part Master'
                : result.entity === 'subparts'
                  ? 'Spesifik Part NG'
                  : result.entity === 'qgates'
                    ? 'Location'
                    : 'Jenis NG';
        const message =
            result.entity === 'ng_types'
                ? result.copied_count > 0
                    ? `${result.copied_count} ${entityLabel} diaktifkan untuk KIIC & GIIC${result.skipped_count ? ` (${result.skipped_count} dilewati)` : ''}.`
                    : `Semua ${entityLabel} terpilih sudah aktif untuk ${result.target_plant}.`
                : result.copied_count > 0
                  ? `${result.copied_count} ${entityLabel} berhasil disalin ke ${result.target_plant}${result.skipped_count ? ` (${result.skipped_count} sudah ada/dilewati)` : ''}.`
                  : `Tidak ada ${entityLabel} yang disalin karena data sudah terdaftar di ${result.target_plant}.`;
        res.json({
            success: true,
            ...result,
            message,
        });
    } catch (e) {
        respondError(res, e);
    }
});

/* ─── Master Excel Import ─── */
router.get('/import/template', async (req, res) => {
    try {
        const target = normalizeTarget(req.query.target);
        const workbook = await masterTemplate(target);
        const filename =
            target === 'parts'
                ? 'Template_Master_Part_QGate.xlsx'
                : 'Template_Master_JenisNG_QGate.xlsx';
        res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        await workbook.xlsx.write(res);
        res.end();
    } catch (e) {
        if (!res.headersSent) respondError(res, e);
    }
});

router.post(
    '/import/preview',
    (req, res, next) =>
        upload.single('file')(req, res, (err) => {
            if (err) {
                return res
                    .status(400)
                    .json({ success: false, message: 'Hanya .xlsx maksimal 5 MB yang didukung.' });
            }
            next();
        }),
    async (req, res) => {
        try {
            if (!req.file) fail(400, 'Pilih file .xlsx.');
            const target = normalizeTarget(req.query.target || req.body?.target);
            const plant = req.query.plant || req.body?.plant;
            const result = await previewMasterImport(target, req.file!.buffer, req.user!, plant);
            res.json({ success: true, ...result });
        } catch (e) {
            respondError(res, e);
        }
    }
);

router.post('/import/commit', async (req, res) => {
    try {
        const result = await commitMasterImport(req.user!.id, req.body);
        res.json({ success: true, ...result });
    } catch (e) {
        respondError(res, e);
    }
});

router.get('/import/status/:operation', async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT operation_id, import_target, inserted_count, updated_count, completed_at FROM master_import_operations WHERE operation_id=$1 AND actor_user_id=$2',
            [req.params.operation, req.user!.id]
        );
        res.json({
            success: true,
            status: result.rowCount ? 'completed' : 'unknown',
            receipt: result.rows[0] || null,
        });
    } catch (e) {
        respondError(res, e);
    }
});

/* ─── Process Flow Templates (Q-Gate Chain Routing) ─── */
router.get('/flow-templates', async (req, res) => {
    try {
        const items = await listFlowTemplates(req.query as Record<string, unknown>);
        res.json({ success: true, items });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/flow-templates', async (req, res) => {
    try {
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            createFlowTemplate(db, actor.id, (req.body || {}) as Record<string, unknown>)
        );
        res.status(201).json({ success: true, item, message: 'Template alur Q-Gate berhasil dibuat.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.put('/flow-templates/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const item = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            updateFlowTemplate(db, actor.id, idParam, (req.body || {}) as Record<string, unknown>)
        );
        res.json({ success: true, item, message: 'Template alur Q-Gate berhasil diperbarui.' });
    } catch (e) {
        respondError(res, e);
    }
});

router.delete('/flow-templates/:id', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const deleted = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            deleteFlowTemplate(db, actor.id, idParam)
        );
        res.json({ success: true, deleted, message: `Template "${deleted.name}" berhasil dihapus.` });
    } catch (e) {
        respondError(res, e);
    }
});

router.post('/flow-templates/:id/assign-parts', async (req, res) => {
    try {
        const idParam = (req.params as { id?: string }).id;
        const result = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            assignPartsToFlowTemplate(db, actor.id, idParam, (req.body || {}) as Record<string, unknown>)
        );
        res.json({
            success: true,
            ...result,
            message: `${result.updated_count} Part Number berhasil ditautkan ke template alur.`,
        });
    } catch (e) {
        respondError(res, e);
    }
});

/* ─── NG Type Default Origin Area per Plant ─── */
router.get('/ng-origin-defaults', async (req, res) => {
    try {
        const data = await listNgOriginDefaults(req.query as Record<string, unknown>);
        res.json({ success: true, ...data });
    } catch (e) {
        respondError(res, e);
    }
});

router.put('/ng-origin-defaults', async (req, res) => {
    try {
        const result = await mutation(req.user!.id, 'master.manage', 'master', (db, actor) =>
            saveNgOriginDefaults(db, actor.id, (req.body || {}) as Record<string, unknown>)
        );
        res.json({
            success: true,
            ...result,
            message: `${result.saved} pemetaan default area asal NG berhasil disimpan.`,
        });
    } catch (e) {
        respondError(res, e);
    }
});

export default router;
