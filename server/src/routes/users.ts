import { validatePasswordComplexity } from '../utils/password';
import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { assertTarget, audit, errorResponse, fail, mutation, pageParams, positiveId, userFields } from '../access/administration';
import { normalizeUser, validateUser, insertUser } from '../access/userPolicy';
import { activeRoles, userTemplate, previewImport, commitImport } from '../access/userImport';
import multer from 'multer';
import { getDefaultUserPassword } from '../config';
import { resetLockout, resetAllAuthLockouts, getActiveLockouts } from '../middleware/rateLimit';
const router = Router();
// Import and account actions have separate permissions, sharing the same menu entry.
router.use(requireAuth);
const manage = requirePermission('user.manage', 'user.manage');
const importing = requirePermission('user.import', 'user.manage');
const upload = multer({
    storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 }, fileFilter: (_req, file, cb) => {
        if(!file.originalname.toLowerCase().endsWith('.xlsx'))
            return cb(new Error('Hanya file .xlsx yang didukung.')); cb(null, true);
    }
});
const respondError = (res: Response, e: unknown) => { const x = errorResponse(e); return res.status(x.status).json({ success: false, message: x.message }); };
router.get('/roles', requirePermission(['user.manage', 'user.import'], 'user.manage'), async (_req, res) => {
    try {
            return res.json({ success: true, roles: await activeRoles() });
        }
    catch(e) {
        return respondError(res, e);
    }
});
router.get('/template', importing, async (_req, res) => {
    try {
        const workbook = await userTemplate();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Template_User_QGate.xlsx"');
        await workbook.xlsx.write(res);
        res.end();
    }
    catch(e) {
        if(!res.headersSent)
            respondError(res, e);
    }
});
router.post('/bulk-import', importing, (_req, res) => res.status(409).json({ success: false, code: 'template_migration_required', message: 'Template lama berisi password tidak didukung. Gunakan pratinjau dan konfirmasi impor tanpa password.' }));
router.post('/import/preview', importing, (req, res, next) => upload.single('file')(req, res, error => {
    if(error)
        return res.status(400).json({ success: false, message: 'Hanya .xlsx maksimal 5 MB yang didukung.' }); next();
}), async (req, res) => {
    try {
        if(!req.file)
            fail(400, 'Pilih file .xlsx.');
        res.json({ success: true, ...await previewImport(req.file!.buffer, req.user!) });
    }
    catch(e) {
        respondError(res, e);
    }
});
router.post('/import/commit', importing, async (req, res) => {
    try {
        res.json({ success: true, ...await commitImport(req.user!.id, req.body) });
    }
    catch(e) {
        respondError(res, e);
    }
});
router.get('/import/status/:operation', importing, async (req, res) => {
    try {
        const result = await pool.query('SELECT operation_id,inserted_count,completed_at FROM user_import_operations WHERE operation_id=$1 AND actor_user_id=$2', [req.params.operation, req.user!.id]);
        res.json({ success: true, status: result.rowCount ? 'completed' : 'unknown', receipt: result.rows[0] || null });
    }
    catch(e) {
        respondError(res, e);
    }
});
router.get('/', manage, async (req, res) => {
    try {
        const { page, limit, offset } = pageParams(req.query);
        const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
        const result = await pool.query('SELECT ' + userFields.split(',').map(f => 'u.' + f).join(',') + ',r.name role_name,r.is_active role_active,r.workstation_bound,r.requires_employee_id FROM users u JOIN roles r ON r.id=u.role_id WHERE u.name ILIKE $1 OR u.username ILIKE $1 ORDER BY u.id LIMIT $2 OFFSET $3', ['%' + search + '%', limit, offset]);
        const total = (await pool.query('SELECT count(*)::int total FROM users WHERE name ILIKE $1 OR username ILIKE $1', ['%' + search + '%'])).rows[0].total;
        res.json({ success: true, users: result.rows, page, limit, total });
    }
    catch(e) {
        respondError(res, e);
    }
});
router.post('/', manage, async (req, res) => {
    try {
        const result = await mutation(req.user!.id, 'user.manage', 'user.manage', async (db, actor) => {
            const user = normalizeUser(req.body); const custom = typeof req.body.password === 'string' && Boolean(req.body.password.trim()); const password = custom ? req.body.password.trim() : getDefaultUserPassword(); if(custom) {
                const complexity = validatePasswordComplexity(password);
                if(!complexity.valid)
                    fail(400, complexity.message || 'Password tidak valid.');
            } const created = await insertUser(db, actor, user, await bcrypt.hash(password, 10), !custom); await audit(db, actor.id, 'user.create', 'user', created.id, null, created); return created;
        });
        res.status(201).json({ success: true, user: result, message: result.must_change_password ? 'User berhasil dibuat. Password wajib diganti saat login pertama.' : 'User berhasil dibuat.' });
    }
    catch(e) {
        respondError(res, e);
    }
});
router.put('/:id', manage, async (req, res) => {
    try {
        const result = await mutation(req.user!.id, 'user.manage', 'user.manage', async (db, actor) => { const id = positiveId(req.params.id); const before = await assertTarget(db, actor, id); const user = normalizeUser(req.body, before); const role = await validateUser(db, actor, user, id); const after = (await db.query('UPDATE users SET username=$1,email=$2,name=$3,role=$4,role_id=$5,employee_id=$6,assigned_computer_code=$7,plant=$8,is_active=$9,updated_at=now() WHERE id=$10 RETURNING ' + userFields, [user.username, user.email, user.name, role.permissions.includes('role.manage') ? 'admin' : 'operator', user.role_id, user.employee_id, user.assigned_computer_code, user.plant, user.is_active, id])).rows[0]; await audit(db, actor.id, 'user.update', 'user', id, before, after); return after; });
        res.json({ success: true, user: result, message: 'User berhasil diperbarui.' });
    }
    catch(e) {
        respondError(res, e);
    }
});
// Existing password/MFA controls retain their semantics and now audit atomically.
router.put('/:id/reset-password', manage, async (req, res) => {
    try {
        await mutation(req.user!.id, 'user.manage', 'user.manage', async (db, actor) => {
            const id = positiveId(req.params.id); await assertTarget(db, actor, id); if(req.body.new_password !== undefined && typeof req.body.new_password !== 'string')
                fail(400, 'Password tidak valid.'); const custom = Boolean(req.body.new_password?.trim()); const password = custom ? req.body.new_password.trim() : getDefaultUserPassword(); if(custom) {
                    const complexity = validatePasswordComplexity(password);
                    if(!complexity.valid)
                        fail(400, complexity.message || 'Password tidak valid.');
                } await db.query('UPDATE users SET password_hash=$1,must_change_password=$2,updated_at=now() WHERE id=$3', [await bcrypt.hash(password, 10), !custom, id]); await audit(db, actor.id, 'user.reset_password', 'user', id, null, { must_change_password: !custom });
        });
        res.json({ success: true, message: 'Password user berhasil direset.' });
    }
    catch(e) {
        respondError(res, e);
    }
});
router.put('/:id/reset-mfa', manage, async (req, res) => {
    try {
        await mutation(req.user!.id, 'user.manage', 'user.manage', async (db, actor) => { const id = positiveId(req.params.id); await assertTarget(db, actor, id); await db.query('UPDATE users SET mfa_enabled=false,mfa_secret=NULL,updated_at=now() WHERE id=$1', [id]); await audit(db, actor.id, 'user.reset_mfa', 'user', id, null, { mfa_enabled: false }); });
        res.json({ success: true, message: 'MFA user berhasil direset.' });
    }
    catch(e) {
        respondError(res, e);
    }
});
router.delete('/:id', manage, async (req, res) => {
    try {
        await mutation(req.user!.id, 'user.manage', 'user.manage', async (db, actor) => {
            const id = positiveId(req.params.id); if(id === actor.id)
                fail(400, 'Anda tidak dapat menghapus akun sendiri.'); const before = await assertTarget(db, actor, id); await db.query('DELETE FROM users WHERE id=$1', [id]); await audit(db, actor.id, 'user.delete', 'user', id, before, null);
        });
        res.json({ success: true, message: 'User dihapus.' });
    }
    catch(e) {
        respondError(res, e);
    }
});
// 7. Get active lockout status
router.get('/lockout-status', manage, async (_req: Request, res: Response) => {
    try {
        const activeLockouts = await getActiveLockouts();
        return res.json({
            success: true,
            lockouts: activeLockouts,
        });
    }
    catch {
        return res.status(500).json({ success: false, message: 'Failed to retrieve lockout status.' });
    }
});
// Lockout resets are idempotent memory-store actions; audit intent commits before the reset.
router.post('/:id/reset-lockout', manage, async (req, res) => {
    try {
        const target = await mutation(req.user!.id, 'user.manage', 'user.manage', async (db, actor) => { const id = positiveId(req.params.id); const user = await assertTarget(db, actor, id); const workstation = (await db.query('SELECT ip_address FROM computers WHERE computer_code=$1', [user.assigned_computer_code])).rows[0]; await audit(db, actor.id, 'user.reset_lockout', 'user', id, null, { requested: true }); return { ...user, ip_address: workstation?.ip_address }; });
        const result = await resetLockout({ ip: target.ip_address, identifiers: [target.username, target.email, target.employee_id].filter(Boolean) });
        res.json({ success: true, message: 'Login lockout berhasil direset.', reset_ips: result.resetIps });
    }
    catch(e) {
        respondError(res, e);
    }
});
router.post('/reset-all-lockouts', manage, async (req, res) => {
    try {
        await mutation(req.user!.id, 'user.manage', 'user.manage', async (db, actor) => {
            const accounts = (await db.query('SELECT id FROM users')).rows; for(const account of accounts)
                await assertTarget(db, actor, account.id); await audit(db, actor.id, 'user.reset_all_lockouts', 'user', null, null, { requested: true });
        });
        await resetAllAuthLockouts();
        res.json({ success: true, message: 'Semua login lockout berhasil direset.' });
    }
    catch(e) {
        respondError(res, e);
    }
});
export default router;
