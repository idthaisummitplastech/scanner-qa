import { Router, Response } from 'express';
import { requireAuth, requirePermission } from '../middleware/auth';
import { errorResponse } from '../access/administration';
import {
    exportInspectionDashboardWorkbook,
    getInspectionDashboardRecords,
    getInspectionDashboardSummary,
} from '../irq/dashboard';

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
