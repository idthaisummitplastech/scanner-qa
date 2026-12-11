import { validatePasswordComplexity } from '../utils/password';
import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { assertTarget, audit, errorResponse, fail, mutation, pageParams, positiveId, userFields } from '../access/administration';
import { normalizeUser, validateUser, insertUser, hasUserCustomerAreaColumn } from '../access/userPolicy';
import { activeRolesForActor, userTemplate, previewImport, commitImport } from '../access/userImport';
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
router.get('/roles', requirePermission(['user.manage', 'user.import'], 'user.manage'), async (req, res) => {
    try {
            return res.json({ success: true, roles: await activeRolesForActor(req.user!) });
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
router.get('/placement-board', manage, async (req, res) => {
    try {
        const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
        const roleIdRaw = req.query.role_id ? Number(req.query.role_id) : null;
        const roleId = roleIdRaw && Number.isSafeInteger(roleIdRaw) && roleIdRaw > 0 ? roleIdRaw : null;
        const onlyActive = req.query.include_inactive !== 'true';
        const hasCustCol = await hasUserCustomerAreaColumn(pool);

        const conditions: string[] = [];
        const params: unknown[] = [];
        if (onlyActive) {
            conditions.push('u.is_active = true');
        }
        if (search) {
            params.push(`%${search}%`);
            conditions.push(
                `(u.name ILIKE $${params.length} OR u.username ILIKE $${params.length} OR COALESCE(u.employee_id, '') ILIKE $${params.length} OR r.name ILIKE $${params.length})`
            );
        }
        if (roleId) {
            params.push(roleId);
            conditions.push(`u.role_id = $${params.length}`);
        }
        const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

        const [usersRes, countsRes, rolesRes, areasRes] = await Promise.all([
            pool.query(
                `SELECT u.id, u.username, u.name, u.employee_id, u.plant, u.role_id, u.is_active,
                        u.assigned_computer_code, r.name AS role_name,
                        ${hasCustCol ? 'u.customer_working_area_id, a.name AS customer_working_area_name' : 'NULL::int AS customer_working_area_id, NULL::text AS customer_working_area_name'}
                 FROM users u
                 JOIN roles r ON r.id = u.role_id
                 ${hasCustCol ? 'LEFT JOIN inspection_working_areas a ON a.id = u.customer_working_area_id' : ''}
                 ${whereSql}
                 ORDER BY lower(u.name) ASC, u.id ASC
                 LIMIT 500`,
                params
            ),
            pool.query(
                `SELECT upper(COALESCE(u.plant, 'KIIC')) AS plant, COUNT(*)::int AS cnt
                 FROM users u
                 JOIN roles r ON r.id = u.role_id
                 ${whereSql}
                 GROUP BY 1`,
                params
            ),
            activeRolesForActor(req.user!),
            hasCustCol
                ? pool.query(
                      `SELECT id, code, name, area_type, site_plant
                       FROM inspection_working_areas
                       WHERE is_active AND (area_type = 'external' OR site_plant = 'CUSTOMER')
                       ORDER BY sort_order ASC, lower(name) ASC`
                  )
                : Promise.resolve({ rows: [] }),
        ]);

        const assignableRoleIds = new Set(rolesRes.filter((r) => r.assignable).map((r) => r.id));
        const usersWithAccess = (usersRes.rows as Array<{ role_id: number } & Record<string, unknown>>).map((u) => ({
            ...u,
            manageable: assignableRoleIds.has(u.role_id),
        }));

        const counts = { KIIC: 0, GIIC: 0, CUSTOMER: 0 };
        for (const row of countsRes.rows as { plant: string; cnt: number }[]) {
            if (row.plant === 'GIIC') counts.GIIC = row.cnt;
            else if (row.plant === 'CUSTOMER') counts.CUSTOMER = row.cnt;
            else counts.KIIC += row.cnt;
        }

        res.json({
            success: true,
            users: usersWithAccess,
            counts,
            roles: rolesRes,
            customer_areas: areasRes.rows,
        });
    } catch (e) {
        respondError(res, e);
    }
});

router.put('/placement/bulk', manage, async (req, res) => {
    try {
        const result = await mutation(req.user!.id, 'user.manage', 'user.manage', async (db, actor) => {
            const rawIds: unknown[] = Array.isArray(req.body?.user_ids) ? req.body.user_ids : [];
            const userIds: number[] = [...new Set<number>(rawIds.map((v) => positiveId(v)))];
            if (!userIds.length) fail(400, 'Pilih minimal 1 operator untuk dipindahkan.');
            if (userIds.length > 200) fail(400, 'Maksimal 200 user per sekali pindah.');

            const targetPlant =
                typeof req.body?.plant === 'string' ? req.body.plant.trim().toUpperCase() : '';
            if (!['KIIC', 'GIIC', 'CUSTOMER'].includes(targetPlant)) {
                fail(400, 'Penempatan harus KIIC, GIIC, atau CUSTOMER.');
            }

            const hasCustCol = await hasUserCustomerAreaColumn(db);
            let customerAreaId: number | null = null;
            if (targetPlant === 'CUSTOMER' && hasCustCol) {
                const rawArea = req.body?.customer_working_area_id;
                if (rawArea !== undefined && rawArea !== null && rawArea !== '') {
                    customerAreaId = positiveId(rawArea);
                    const areaCheck = await db.query(
                        'SELECT id FROM inspection_working_areas WHERE id = $1 AND is_active',
                        [customerAreaId]
                    );
                    if (!areaCheck.rowCount) {
                        fail(400, 'Area Customer tidak ditemukan atau tidak aktif.');
                    }
                }
            }

            const updated: Record<string, unknown>[] = [];
            for (const uid of userIds) {
                const before = await assertTarget(db, actor, uid);
                const after = hasCustCol
                    ? (
                          await db.query(
                              `UPDATE users
                               SET plant = $1, customer_working_area_id = $2, updated_at = now()
                               WHERE id = $3
                               RETURNING ${userFields}, customer_working_area_id`,
                              [targetPlant, targetPlant === 'CUSTOMER' ? customerAreaId : null, uid]
                          )
                      ).rows[0]
                    : (
                          await db.query(
                              `UPDATE users
                               SET plant = $1, updated_at = now()
                               WHERE id = $2
                               RETURNING ${userFields}`,
                              [targetPlant, uid]
                          )
                      ).rows[0];
                await audit(db, actor.id, 'user.placement.update', 'user', uid, before, after, targetPlant);
                updated.push(after);
            }
            return { updated_count: updated.length, plant: targetPlant, customer_working_area_id: customerAreaId, users: updated };
        });
        res.json({
            success: true,
            ...result,
            message: `${result.updated_count} user berhasil dipindahkan ke ${result.plant === 'CUSTOMER' ? 'Customer (Luar Plant)' : result.plant}.`,
        });
    } catch (e) {
        respondError(res, e);
    }
});

router.get('/', manage, async (req, res) => {
    try {
        const { page, limit, offset } = pageParams(req.query);
        const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
        const plantFilterRaw = typeof req.query.plant === 'string' ? req.query.plant.trim().toUpperCase() : '';
        const plantFilter = ['KIIC', 'GIIC', 'CUSTOMER'].includes(plantFilterRaw) ? plantFilterRaw : '';
        const hasCustCol = await hasUserCustomerAreaColumn(pool);

        const params: unknown[] = ['%' + search + '%'];
        const whereParts = ['(u.name ILIKE $1 OR u.username ILIKE $1 OR COALESCE(u.employee_id, \'\') ILIKE $1)'];
        if (plantFilter) {
            params.push(plantFilter);
            whereParts.push(`u.plant = $${params.length}`);
        }
        const whereSql = whereParts.join(' AND ');

        const listParams = [...params, limit, offset];
        const result = await pool.query(
            `SELECT ${userFields.split(',').map(f => 'u.' + f).join(',')}${
                hasCustCol ? ',u.customer_working_area_id,a.name AS customer_working_area_name' : ''
            },r.name role_name,r.is_active role_active,r.workstation_bound,r.requires_employee_id
             FROM users u
             JOIN roles r ON r.id=u.role_id
             ${hasCustCol ? 'LEFT JOIN inspection_working_areas a ON a.id=u.customer_working_area_id' : ''}
             WHERE ${whereSql}
             ORDER BY u.id
             LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
            listParams
        );
        const [totalRes, rolesForActor] = await Promise.all([
            pool.query(`SELECT count(*)::int total FROM users u WHERE ${whereSql}`, params),
            activeRolesForActor(req.user!),
        ]);
        const assignableRoleIds = new Set(rolesForActor.filter((r) => r.assignable).map((r) => r.id));
        const usersWithAccess = (result.rows as Array<{ role_id: number } & Record<string, unknown>>).map((u) => ({
            ...u,
            manageable: assignableRoleIds.has(u.role_id),
        }));
        res.json({ success: true, users: usersWithAccess, page, limit, total: totalRes.rows[0].total });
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
        const result = await mutation(req.user!.id, 'user.manage', 'user.manage', async (db, actor) => {
            const id = positiveId(req.params.id);
            const before = await assertTarget(db, actor, id);
            const user = normalizeUser(req.body, before);
            const role = await validateUser(db, actor, user, id);
            const hasCustCol = await hasUserCustomerAreaColumn(db);
            if (hasCustCol && user.plant === 'CUSTOMER' && user.customer_working_area_id) {
                const areaCheck = await db.query(
                    'SELECT id FROM inspection_working_areas WHERE id = $1 AND is_active',
                    [user.customer_working_area_id]
                );
                if (!areaCheck.rowCount) fail(400, 'Area Customer tidak ditemukan atau tidak aktif.');
            }
            const after = hasCustCol
                ? (
                      await db.query(
                          'UPDATE users SET username=$1,email=$2,name=$3,role=$4,role_id=$5,employee_id=$6,assigned_computer_code=$7,plant=$8,customer_working_area_id=$9,is_active=$10,updated_at=now() WHERE id=$11 RETURNING ' +
                              userFields +
                              ',customer_working_area_id',
                          [
                              user.username,
                              user.email,
                              user.name,
                              role.permissions.includes('role.manage') ? 'admin' : 'operator',
                              user.role_id,
                              user.employee_id,
                              user.assigned_computer_code,
                              user.plant,
                              user.plant === 'CUSTOMER' ? user.customer_working_area_id ?? null : null,
                              user.is_active,
                              id,
                          ]
                      )
                  ).rows[0]
                : (
                      await db.query(
                          'UPDATE users SET username=$1,email=$2,name=$3,role=$4,role_id=$5,employee_id=$6,assigned_computer_code=$7,plant=$8,is_active=$9,updated_at=now() WHERE id=$10 RETURNING ' +
                              userFields,
                          [
                              user.username,
                              user.email,
                              user.name,
                              role.permissions.includes('role.manage') ? 'admin' : 'operator',
                              user.role_id,
                              user.employee_id,
                              user.assigned_computer_code,
                              user.plant,
                              user.is_active,
                              id,
                          ]
                      )
                  ).rows[0];
            await audit(db, actor.id, 'user.update', 'user', id, before, after, user.plant);
            return after;
        });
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
