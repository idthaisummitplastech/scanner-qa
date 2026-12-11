import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { requireAuth, requirePermission } from '../middleware/auth';
import { errorResponse } from '../access/administration';
import {
    commitHistoryImport,
    listImportJobs,
    listInspectorAliases,
    previewHistoryImport,
    updateInspectorAlias,
} from '../irq/historyImport';

const router = Router();
router.use(requireAuth, requirePermission('import.excel', 'import.excel'));

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
        const lower = (file.originalname || '').toLowerCase();
        if (!lower.endsWith('.xlsx')) {
            return cb(new Error('Hanya file .xlsx yang didukung untuk impor riwayat inspeksi.'));
        }
        cb(null, true);
    },
});

const respondError = (res: Response, error: unknown) => {
    const mapped = errorResponse(error);
    return res.status(mapped.status).json({ success: false, message: mapped.message });
};

function handleUpload(req: Request, res: Response, next: NextFunction) {
    upload.single('file')(req, res, (err: unknown) => {
        if (err) {
            return res.status(400).json({
                success: false,
                message: err instanceof Error ? err.message : 'Gagal mengunggah file Excel.',
            });
        }
        next();
    });
}

router.post('/preview', handleUpload, async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'Pilih file .xlsx terlebih dahulu.' });
        }
        const result = await previewHistoryImport(req.file.buffer, req.file.originalname, req.user!, {
            sheet_name: typeof req.body?.sheet_name === 'string' ? req.body.sheet_name : undefined,
            source_format: typeof req.body?.source_format === 'string' ? req.body.source_format : undefined,
            operation_id: typeof req.body?.operation_id === 'string' ? req.body.operation_id : undefined,
            plant: typeof req.body?.plant === 'string' ? req.body.plant : undefined,
        });
        return res.json({ success: true, ...result });
    } catch (error) {
        return respondError(res, error);
    }
});

router.post('/commit', async (req, res) => {
    try {
        const result = await commitHistoryImport(req.user!, req.body);
        return res.json({ success: true, ...result });
    } catch (error) {
        return respondError(res, error);
    }
});

router.get('/jobs', async (req, res) => {
    try {
        const result = await listImportJobs(req.query);
        return res.json({ success: true, ...result });
    } catch (error) {
        return respondError(res, error);
    }
});

router.get('/inspectors', async (req, res) => {
    try {
        const result = await listInspectorAliases(req.query);
        return res.json({ success: true, ...result });
    } catch (error) {
        return respondError(res, error);
    }
});

router.put('/inspectors/:id', async (req, res) => {
    try {
        const item = await updateInspectorAlias(req.user!, req.params.id, req.body);
        return res.json({ success: true, item });
    } catch (error) {
        return respondError(res, error);
    }
});

export default router;
