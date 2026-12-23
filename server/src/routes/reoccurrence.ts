import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { requireAuth } from '../middleware/auth';
import { errorResponse } from '../access/administration';
import { MAX_INSPECTION_PHOTO_BYTES } from '../irq/validation';
import {
    createTemporaryAction,
    deleteTemporaryAction,
    exportReoccurrenceExcel,
    getReoccurrenceAlerts,
    getReoccurrenceAnalytics,
    getTemporaryActionPhotoAccess,
    isNonOperatorActor,
    listTemporaryActionsForBatch,
} from '../irq/reoccurrence';

const router = Router();
router.use(requireAuth);

const tempActionUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_INSPECTION_PHOTO_BYTES, files: 90 },
});

function parseTempActionMultipart(req: Request, res: Response, next: NextFunction) {
    if (!req.is('multipart/form-data')) return next();
    return tempActionUpload.any()(req, res, (err) => {
        if (err) {
            if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
                return res.status(400).json({ success: false, message: 'Ukuran setiap foto maksimal 1 MB.' });
            }
            if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_COUNT') {
                return res.status(400).json({ success: false, message: 'Terlalu banyak lampiran foto untuk Temporary Action.' });
            }
            return res.status(400).json({ success: false, message: err instanceof Error ? err.message : 'Gagal membaca foto.' });
        }
        if (typeof req.body?.payload === 'string') {
            try {
                req.body = JSON.parse(req.body.payload);
            } catch {
                return res.status(400).json({ success: false, message: 'Format payload Temporary Action tidak valid.' });
            }
        }
        return next();
    });
}

function respondErr(res: Response, error: unknown) {
    const mapped = errorResponse(error);
    return res.status(mapped.status).json({ success: false, message: mapped.message });
}

function csvEscape(val: unknown): string {
    const raw = val === null || val === undefined ? '' : String(val);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

router.get('/', async (req: Request, res: Response) => {
    try {
        const data = await getReoccurrenceAnalytics(req.user!, req.query as Record<string, unknown>);
        return res.json({ success: true, ...data });
    } catch (error) {
        return respondErr(res, error);
    }
});

router.get('/alerts', async (req: Request, res: Response) => {
    try {
        const data = await getReoccurrenceAlerts(req.user!, req.query as Record<string, unknown>);
        return res.json({ success: true, ...data });
    } catch (error) {
        return respondErr(res, error);
    }
});

router.get('/export', async (req: Request, res: Response) => {
    try {
        if (!isNonOperatorActor(req.user!)) {
            return res.status(403).json({ success: false, message: 'Ekspor Re-Occurrence hanya untuk role selain Operator.' });
        }
        const fmt = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'xlsx';
        const stamp = new Date().toISOString().slice(0, 10);
        if (fmt === 'json') {
            const data = await getReoccurrenceAnalytics(req.user!, req.query as Record<string, unknown>);
            return res.json({ success: true, ...data });
        }
        if (fmt === 'csv') {
            const data = await getReoccurrenceAnalytics(req.user!, req.query as Record<string, unknown>);
            const headers = [
                'No', 'Date', 'Working Shift', 'Plant', 'Location', 'Working Area',
                'Part Number', 'Part Name', 'Model', 'Checking Method',
                'Total OK', 'Total NG', 'Total OK Instant Repair',
                'Jenis NG', 'Problem (Spesifik Part NG)', 'Qty NG Detail', 'Repair OK Detail',
                'Re-Occurrence Time Problem', 'Last Occurred Date', 'Jumlah Foto', 'Inspector', 'Receipt Code',
            ];
            const lines = [
                headers.join(','),
                ...data.items.map((i) =>
                    [
                        i.no, i.working_date, i.working_shift, i.plant, i.location, i.working_area,
                        i.part_number, i.part_name, i.model, i.checking_method,
                        i.total_ok, i.total_ng, i.total_ok_instant_repair,
                        i.ng_type_name, i.problem, i.defect_ng_qty, i.defect_repair_ok,
                        i.reoccurrence_time_problem, i.last_occurred_date, i.photos.length, i.inspector_name, i.receipt_code,
                    ]
                        .map(csvEscape)
                        .join(',')
                ),
            ];
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="reoccurrence_report_${stamp}.csv"`);
            return res.send('\uFEFF' + lines.join('\r\n'));
        }
        const buf = await exportReoccurrenceExcel(req.user!, req.query as Record<string, unknown>);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="reoccurrence_report_${stamp}.xlsx"`);
        return res.send(buf);
    } catch (error) {
        return respondErr(res, error);
    }
});

// Standalone Temporary Action routes
router.get('/temporary-actions/:batchId', async (req: Request, res: Response) => {
    try {
        const data = await listTemporaryActionsForBatch(req.params.batchId, req.user!);
        return res.json({ success: true, ...data });
    } catch (error) {
        return respondErr(res, error);
    }
});

router.post('/temporary-actions/:batchId', parseTempActionMultipart, async (req: Request, res: Response) => {
    try {
        const files = Array.isArray(req.files) ? (req.files as Express.Multer.File[]) : [];
        const created = await createTemporaryAction(req.params.batchId, req.body || {}, files, req.user!);
        if (Array.isArray(created)) {
            return res.status(201).json({ success: true, item: created[0] || null, items: created, count: created.length });
        }
        return res.status(201).json({ success: true, item: created, items: [created], count: 1 });
    } catch (error) {
        return respondErr(res, error);
    }
});

router.delete('/temporary-actions/:actionId', async (req: Request, res: Response) => {
    try {
        const deleted = await deleteTemporaryAction(req.params.actionId, req.user!);
        return res.json({ success: true, ...deleted });
    } catch (error) {
        return respondErr(res, error);
    }
});

router.get('/temp-action-photos/:photoId', async (req: Request, res: Response) => {
    try {
        const info = await getTemporaryActionPhotoAccess(req.params.photoId);
        res.setHeader('Content-Type', info.mimeType);
        res.setHeader('Cache-Control', 'private, max-age=300');
        return res.sendFile(info.absPath);
    } catch (error) {
        return respondErr(res, error);
    }
});

export default router;
