import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
const router = Router();
router.get('/menus', requireAuth, (req, res) => res.json({ success: true, menus: req.user!.menus, permissions: req.user!.permissions, role_id: req.user!.role_id, role_name: req.user!.role_name, workstation_bound: req.user!.workstation_bound, requires_employee_id: req.user!.requires_employee_id, landing_route: req.user!.landing_route }));
export default router;
