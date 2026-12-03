import { Router, Response } from 'express';
import { requireAuth, requirePermission } from '../middleware/auth';
import { errorResponse } from '../access/administration';
import { InspectionValidationError } from '../irq/validation';
import {
    approveEditRequest,
    createEditRequest,
    createInspectionBatch,
    getInspectionDetail,
    getInspectionOperationStatus,
    listEditRequests,
    listInspections,
    rejectEditRequest,
    restoreInspection,
    softDeleteInspection,
    updateInspectionDirect,
} from '../irq/inspections';

const router = Router();
router.use(requireAuth);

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

// Form submission & operation recovery
router.post(
    '/',
    requirePermission('inspection.create', 'inspection.form'),
    async (req, res) => {
        try {
            const result = await createInspectionBatch(req.user!, req.body);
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
    async (req, res) => {
        try {
            const result = await createEditRequest(req.user!, req.params.id, req.body);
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
    async (req, res) => {
        try {
            const result = await updateInspectionDirect(req.user!, req.params.id, req.body);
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
