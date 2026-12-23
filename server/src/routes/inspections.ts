import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { requireAuth, requirePermission } from '../middleware/auth';
import { errorResponse } from '../access/administration';
import {
    InspectionValidationError,
    MAX_INSPECTION_PHOTOS_PER_DEFECT,
    MAX_INSPECTION_PHOTOS_PER_LINE,
    MAX_INSPECTION_PHOTO_BYTES,
    MAX_REPLACEMENT_DOCUMENTS,
    MAX_REPLACEMENT_DOC_BYTES,
} from '../irq/validation';
import {
    UploadedPhotoInput,
    UploadedReplacementDocInput,
    approveEditRequest,
    approveReplacementRequest,
    createEditRequest,
    createInspectionBatch,
    deleteReplacementDocument,
    exportInspectionsCsv,
    exportInspectionsExcel,
    exportInspectionsJson,
    getInspectionDetail,
    getInspectionOperationStatus,
    getInspectionPhotoAccess,
    getReplacementDocumentAccess,
    getSupervisorNotifications,
    listEditRequests,
    listInspections,
    listReplacementRequests,
    rejectEditRequest,
    rejectReplacementRequest,
    restoreInspection,
    softDeleteInspection,
    updateInspectionDirect,
    updateReplacementDeliveryStatus,
    uploadReplacementDocuments,
} from '../irq/inspections';

interface InspectionMultipartRequest extends Request {
    inspectionPhotosByLine?: Map<number, UploadedPhotoInput[]>;
    inspectionPhotosByDefect?: Map<string, UploadedPhotoInput[]>;
}

const photoUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_INSPECTION_PHOTO_BYTES,
        files: 300,
    },
});

const replacementDocUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_REPLACEMENT_DOC_BYTES,
        files: MAX_REPLACEMENT_DOCUMENTS,
    },
});

function parseReplacementDocsMultipart(req: Request, res: Response, next: NextFunction) {
    return replacementDocUpload.array('files', MAX_REPLACEMENT_DOCUMENTS)(req, res, (err) => {
        if (err) {
            if (err instanceof multer.MulterError) {
                if (err.code === 'LIMIT_FILE_SIZE') {
                    return res.status(400).json({
                        success: false,
                        message: 'Ukuran setiap file surat jalan maksimal 10 MB.',
                    });
                }
                if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
                    return res.status(400).json({
                        success: false,
                        message: `Maksimal ${MAX_REPLACEMENT_DOCUMENTS} file surat jalan per permintaan pengganti.`,
                    });
                }
            }
            return res.status(400).json({
                success: false,
                message: err instanceof Error ? err.message : 'Gagal membaca file surat jalan.',
            });
        }
        return next();
    });
}

function parseInspectionMultipart(req: InspectionMultipartRequest, res: Response, next: NextFunction) {
    if (!req.is('multipart/form-data')) {
        return next();
    }
    return photoUpload.any()(req, res, (err) => {
        if (err) {
            if (err instanceof multer.MulterError) {
                if (err.code === 'LIMIT_FILE_SIZE') {
                    return res.status(400).json({
                        success: false,
                        message: 'Ukuran setiap foto maksimal 1 MB.',
                    });
                }
                if (err.code === 'LIMIT_FILE_COUNT') {
                    return res.status(400).json({
                        success: false,
                        message: 'Terlalu banyak lampiran foto dalam satu permintaan.',
                    });
                }
            }
            return res.status(400).json({
                success: false,
                message: err instanceof Error ? err.message : 'Gagal membaca lampiran foto.',
            });
        }

        if (typeof req.body?.payload === 'string') {
            try {
                req.body = JSON.parse(req.body.payload);
            } catch {
                return res.status(400).json({
                    success: false,
                    message: 'Format payload JSON pada form inspeksi tidak valid.',
                });
            }
        }

        const photoMap = new Map<number, UploadedPhotoInput[]>();
        const defectPhotoMap = new Map<string, UploadedPhotoInput[]>();
        const files = (req.files as Express.Multer.File[]) || [];
        for (const f of files) {
            const lineMatch = /^line_photos_(\d+)$/.exec(f.fieldname || '');
            const defMatch = /^defect_photos_(\d+)_(\d+)$/.exec(f.fieldname || '');
            if (lineMatch) {
                const lineIndex = Number(lineMatch[1]);
                const list = photoMap.get(lineIndex) || [];
                list.push({
                    buffer: f.buffer,
                    originalname: f.originalname,
                    mimetype: f.mimetype,
                    size: f.size,
                });
                if (list.length > MAX_INSPECTION_PHOTOS_PER_LINE) {
                    return res.status(400).json({
                        success: false,
                        message: `Maksimal ${MAX_INSPECTION_PHOTOS_PER_LINE} foto per baris part.`,
                    });
                }
                photoMap.set(lineIndex, list);
            } else if (defMatch) {
                const key = `${Number(defMatch[1])}:${Number(defMatch[2])}`;
                const list = defectPhotoMap.get(key) || [];
                list.push({
                    buffer: f.buffer,
                    originalname: f.originalname,
                    mimetype: f.mimetype,
                    size: f.size,
                });
                if (list.length > MAX_INSPECTION_PHOTOS_PER_DEFECT) {
                    return res.status(400).json({
                        success: false,
                        message: `Maksimal ${MAX_INSPECTION_PHOTOS_PER_DEFECT} foto untuk setiap detail NG.`,
                    });
                }
                defectPhotoMap.set(key, list);
            } else {
                return res.status(400).json({
                    success: false,
                    message: `Field lampiran "${f.fieldname}" tidak dikenali.`,
                });
            }
        }
        req.inspectionPhotosByLine = photoMap;
        req.inspectionPhotosByDefect = defectPhotoMap;
        return next();
    });
}

const router = Router();

function respondError(res: Response, error: unknown) {
    if (error instanceof InspectionValidationError) {
        return res.status(400).json({
            success: false,
            message: error.message,
            fieldErrors: error.fieldErrors,
        });
    }
    const mapped = errorResponse(error);
    return res.status(mapped.status).json({
        success: false,
        message: mapped.message,
    });
}

// Signed/authenticated inspection photo stream MUST precede router.use(requireAuth) so <img src="?token=..."> works
router.get('/photos/:photoId', async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : undefined;
    const expires = typeof req.query.expires === 'string' ? req.query.expires : undefined;
    const sendPhoto = async (actor?: Request['user']) => {
        const info = await getInspectionPhotoAccess(req.params.photoId, { token, expires, actor });
        res.setHeader('Content-Type', info.mimeType);
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.setHeader(
            'Content-Disposition',
            `inline; filename="${info.originalName.replace(/["\\\r\n]/g, '_')}"`
        );
        return res.sendFile(info.filePath);
    };

    if (token && expires) {
        try {
            return await sendPhoto(undefined);
        } catch (error) {
            if (!req.headers.authorization?.startsWith('Bearer ')) {
                return respondError(res, error);
            }
        }
    }

    return requireAuth(req, res, async () => {
        try {
            return await sendPhoto(req.user);
        } catch (error) {
            return respondError(res, error);
        }
    });
});

router.use(requireAuth);

// Supervisor notification counter/dropdown feed
router.get('/notifications', async (req, res) => {
    try {
        const result = await getSupervisorNotifications(req.user!, req.query);
        return res.json({ success: true, ...result });
    } catch (error) {
        return respondError(res, error);
    }
});

// Form submission & operation recovery
router.post(
    '/',
    requirePermission('inspection.create', 'inspection.form'),
    parseInspectionMultipart,
    async (req: InspectionMultipartRequest, res) => {
        try {
            const result = await createInspectionBatch(
                req.user!,
                req.body,
                undefined,
                req.inspectionPhotosByLine,
                req.inspectionPhotosByDefect
            );
            return res.status(result.idempotent_replay ? 200 : 201).json({
                success: true,
                ...result,
            });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.get(
    '/operations/:operationId',
    requirePermission('inspection.create', 'inspection.form'),
    async (req, res) => {
        try {
            const result = await getInspectionOperationStatus(req.user!, req.params.operationId);
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

// Approval queue endpoints MUST precede /:id routes
router.get(
    '/edit-requests',
    requirePermission('inspection.view_own', 'inspection.history'),
    async (req, res) => {
        try {
            const result = await listEditRequests(req.user!, req.query);
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.post(
    '/edit-requests/:reqId/approve',
    requirePermission('inspection.approve', 'inspection.history'),
    async (req, res) => {
        try {
            const result = await approveEditRequest(req.user!, req.params.reqId, req.body);
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.post(
    '/edit-requests/:reqId/reject',
    requirePermission('inspection.approve', 'inspection.history'),
    async (req, res) => {
        try {
            const result = await rejectEditRequest(req.user!, req.params.reqId, req.body);
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

// Form C Replacement requests & approval queue endpoints (MUST precede /:id)
router.get(
    '/replacements',
    requirePermission('inspection.view_own', 'inspection.history'),
    async (req, res) => {
        try {
            const result = await listReplacementRequests(req.user!, req.query);
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.post(
    '/replacements/:lineId/approve',
    requirePermission('inspection.approve', 'inspection.history'),
    async (req, res) => {
        try {
            const result = await approveReplacementRequest(req.user!, req.params.lineId, req.body);
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.post(
    '/replacements/:lineId/reject',
    requirePermission('inspection.approve', 'inspection.history'),
    async (req, res) => {
        try {
            const result = await rejectReplacementRequest(req.user!, req.params.lineId, req.body);
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.patch(
    '/replacements/:lineId/delivery',
    requirePermission('inspection.approve', 'inspection.history'),
    async (req, res) => {
        try {
            const result = await updateReplacementDeliveryStatus(req.user!, req.params.lineId, req.body);
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.post(
    '/replacements/:lineId/documents',
    requirePermission('inspection.approve', 'inspection.history'),
    parseReplacementDocsMultipart,
    async (req, res) => {
        try {
            const rawFiles = (req.files as Express.Multer.File[]) || [];
            const mappedFiles: UploadedReplacementDocInput[] = rawFiles.map((f) => ({
                buffer: f.buffer,
                originalname: f.originalname,
                mimetype: f.mimetype,
                size: f.size,
            }));
            const result = await uploadReplacementDocuments(
                req.user!,
                req.params.lineId,
                mappedFiles,
                req.body
            );
            return res.status(201).json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.delete(
    '/replacements/:lineId/documents/:docId',
    requirePermission('inspection.approve', 'inspection.history'),
    async (req, res) => {
        try {
            const result = await deleteReplacementDocument(
                req.user!,
                req.params.lineId,
                req.params.docId
            );
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.get(
    '/replacements/:lineId/documents/:docId',
    requirePermission('inspection.view_own', 'inspection.history'),
    async (req, res) => {
        try {
            const info = await getReplacementDocumentAccess(
                req.user!,
                req.params.lineId,
                req.params.docId
            );
            const inlineTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
            const disposition = inlineTypes.includes(info.mimeType) ? 'inline' : 'attachment';
            res.setHeader('Content-Type', info.mimeType);
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader(
                'Content-Disposition',
                `${disposition}; filename="${info.originalName.replace(/["\\\r\n]/g, '_')}"`
            );
            return res.sendFile(info.filePath);
        } catch (error) {
            return respondError(res, error);
        }
    }
);

// Export Riwayat Input (Excel .xlsx, CSV .csv, or JSON for client PDF) - MUST precede /:id
router.get(
    '/export',
    requirePermission('inspection.view_own', 'inspection.history'),
    async (req, res) => {
        try {
            const fmt = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'xlsx';
            const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            if (fmt === 'json') {
                const data = await exportInspectionsJson(req.user!, req.query);
                return res.json({ success: true, ...data });
            }
            if (fmt === 'csv') {
                const { csv, plantLabel } = await exportInspectionsCsv(req.user!, req.query);
                const plantTag = plantLabel !== 'ALL' ? `_${plantLabel.toLowerCase()}` : '';
                res.setHeader('Content-Type', 'text/csv; charset=utf-8');
                res.setHeader(
                    'Content-Disposition',
                    `attachment; filename="riwayat_inspeksi${plantTag}_${stamp}.csv"`
                );
                return res.send(csv);
            }
            const { workbook, plantLabel } = await exportInspectionsExcel(req.user!, req.query);
            const plantTag = plantLabel !== 'ALL' ? `_${plantLabel.toLowerCase()}` : '';
            res.setHeader(
                'Content-Type',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            );
            res.setHeader(
                'Content-Disposition',
                `attachment; filename="riwayat_inspeksi${plantTag}_${stamp}.xlsx"`
            );
            await workbook.xlsx.write(res);
            return res.end();
        } catch (error) {
            if (!res.headersSent) {
                return respondError(res, error);
            }
            return undefined;
        }
    }
);

// History & per-batch routes
router.get(
    '/',
    requirePermission('inspection.view_own', 'inspection.history'),
    async (req, res) => {
        try {
            const result = await listInspections(req.user!, req.query);
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.get(
    '/:id',
    requirePermission('inspection.view_own', 'inspection.history'),
    async (req, res) => {
        try {
            const item = await getInspectionDetail(req.user!, req.params.id);
            return res.json({ success: true, item });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.post(
    '/:id/edit-requests',
    requirePermission('inspection.edit_own', 'inspection.history'),
    parseInspectionMultipart,
    async (req: InspectionMultipartRequest, res) => {
        try {
            const result = await createEditRequest(
                req.user!,
                req.params.id,
                req.body,
                undefined,
                req.inspectionPhotosByLine,
                req.inspectionPhotosByDefect
            );
            return res.status(result.idempotent_replay ? 200 : 201).json({
                success: true,
                ...result,
            });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.put(
    '/:id',
    requirePermission('inspection.edit_all', 'inspection.history'),
    parseInspectionMultipart,
    async (req: InspectionMultipartRequest, res) => {
        try {
            const result = await updateInspectionDirect(
                req.user!,
                req.params.id,
                req.body,
                undefined,
                req.inspectionPhotosByLine,
                req.inspectionPhotosByDefect
            );
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.delete(
    '/:id',
    requirePermission('inspection.delete', 'inspection.history'),
    async (req, res) => {
        try {
            const body =
                req.body && Object.keys(req.body).length > 0
                    ? req.body
                    : { reason: req.query?.reason };
            const result = await softDeleteInspection(req.user!, req.params.id, body);
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

router.post(
    '/:id/restore',
    requirePermission('inspection.delete', 'inspection.history'),
    async (req, res) => {
        try {
            const result = await restoreInspection(req.user!, req.params.id, req.body);
            return res.json({ success: true, ...result });
        } catch (error) {
            return respondError(res, error);
        }
    }
);

export default router;
