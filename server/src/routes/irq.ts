import { Router, Response } from 'express';
import { requireAuth, requirePermission } from '../middleware/auth';
import { errorResponse } from '../access/administration';
import {
    getIrqOptionsForActor,
    resolveBarcodeForActor,
    searchPartsForActor,
} from '../irq/masters';

const router = Router();
router.use(
    requireAuth,
    requirePermission([
        'inspection.create',
        'inspection.view_own',
        'inspection.view_all',
        'inspection_dashboard.view',
        'master.manage',
    ])
);

const respondError = (res: Response, e: unknown) => {
    const x = errorResponse(e);
    return res.status(x.status).json({ success: false, message: x.message });
};

router.get('/options', async (req, res) => {
    try {
        res.json({ success: true, ...(await getIrqOptionsForActor(req.user!)) });
    } catch (e) {
        respondError(res, e);
    }
});

router.get('/parts/search', async (req, res) => {
    try {
        const items = await searchPartsForActor(req.user!, req.query);
        res.json({ success: true, items });
    } catch (e) {
        respondError(res, e);
    }
});

router.get('/parts/resolve-barcode', async (req, res) => {
    try {
        const result = await resolveBarcodeForActor(req.user!, req.query);
        res.json({ success: true, ...result });
    } catch (e) {
        respondError(res, e);
    }
});

export default router;
