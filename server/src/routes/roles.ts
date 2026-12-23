import { Router } from 'express';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { assertAssignable, audit, errorResponse, fail, getKnownAreas, mutation, pageParams, positiveId, roleDetail } from '../access/administration';
const router = Router();
router.use(requireAuth, requirePermission('role.manage', 'role.manage'));
router.get('/metadata', async (_req, res) => {
    try {
        const [p, m, areas] = await Promise.all([pool.query('SELECT key,label,permission_group FROM permissions ORDER BY permission_group,key'), pool.query('SELECT * FROM menu_registry WHERE is_active ORDER BY sort_order,key'), getKnownAreas(pool)]);
        res.json({ success: true, permissions: p.rows, menus: m.rows, area_references: areas.filter(a => a.is_active).map(a => a.name) });
    }
    catch(e) {
        const x = errorResponse(e);
        res.status(x.status).json({ success: false, message: x.message });
    }
});
router.get('/', async (req, res) => {
    try {
        const { page, limit, offset } = pageParams(req.query);
        const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
        const result = await pool.query(`SELECT r.*,(SELECT count(*)::int FROM users u WHERE u.role_id=r.id) user_count,COALESCE((SELECT json_agg(p.key ORDER BY p.key) FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=r.id),'[]') permissions FROM roles r WHERE name ILIKE $1 ORDER BY lower(name),id LIMIT $2 OFFSET $3`, ['%' + search + '%', limit, offset]);
        const total = (await pool.query('SELECT count(*)::int total FROM roles WHERE name ILIKE $1', ['%' + search + '%'])).rows[0].total;
        res.json({ success: true, roles: result.rows, page, limit, total });
    }
    catch(e) {
        const x = errorResponse(e);
        res.status(x.status).json({ success: false, message: x.message });
    }
});
router.get('/:id', async (req, res) => {
    try {
        res.json({
            success: true, role: await roleDetail(pool, positiveId((req.params as {
                id?: string;
            }).id))
        });
    }
    catch(e) {
        const x = errorResponse(e);
        res.status(x.status).json({ success: false, message: x.message });
    }
});
function strings(value: unknown, field: string): string[] {
    if(!Array.isArray(value) || value.length > 100 || value.some(v => typeof v !== 'string'))
        fail(400, field + ' tidak valid.'); return [...new Set(value as string[])];
}
for(const method of ['post', 'put'] as const)
    router[method](method === 'post' ? '/' : '/:id', async (req, res) => {
        try {
            const role = await mutation(req.user!.id, 'role.manage', 'role.manage', async (db, actor) => {
                const before = method === 'put' ? await roleDetail(db, positiveId((req.params as {
                    id?: string;
                }).id)) : null;
                if(before)
                    await assertAssignable(db, actor, before);
                const source = req.body.copy_from ? await roleDetail(db, positiveId(req.body.copy_from)) : null;
                if(source)
                    await assertAssignable(db, actor, source);
                const input = { ...(source || {}), ...req.body };
                if(typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 100)
                    fail(400, 'Nama role wajib diisi, maksimal 100 karakter.');
                if(typeof input.description !== 'undefined' && input.description !== null && (typeof input.description !== 'string' || input.description.length > 2000))
                    fail(400, 'Deskripsi maksimal 2000 karakter.');
                for(const key of ['is_active', 'workstation_bound', 'requires_employee_id'])
                    if(input[key] !== undefined && typeof input[key] !== 'boolean')
                        fail(400, key + ' harus boolean.');
                const permissions = strings(input.permissions ?? [], 'Permission'), menus = strings(input.menus ?? [], 'Menu'), area_scopes = strings(input.area_scopes ?? [], 'Area');
                await assertAssignable(db, actor, { permissions, area_scopes });
                const areas = await getKnownAreas(db);
                const areaByName = new Map(areas.map(a => [a.name, a]));
                if(area_scopes.some(a => !areaByName.has(a)))
                    fail(400, 'Referensi area tidak dikenal.');
                const known = (await db.query('SELECT key FROM permissions')).rows.map(p => p.key);
                if(permissions.some(p => !known.includes(p)))
                    fail(400, 'Permission tidak dikenal.');
                const catalog = (await db.query('SELECT * FROM menu_registry WHERE is_active')).rows;
                for(const key of menus) {
                    let current = key;
                    const seen = new Set<string>();
                    while (current) {
                        const m = catalog.find(menu => menu.key === current);
                        if (!m || seen.has(current)) fail(400, 'Hierarki menu tidak valid.');
                        if (!hasMenuPermission(permissions, m.key, m.required_permission))
                            fail(400, 'Menu ' + m.label + ' memerlukan permission terkait.');
                        seen.add(current);
                        current = m.parent_key;
                    }
                }
                if(before?.is_system && before.name === 'Super Admin') {
                    if(input.name.trim() !== before.name || input.is_active === false || input.workstation_bound || input.requires_employee_id || area_scopes.length || known.some(p => !permissions.includes(p)) || catalog.some(m => !menus.includes(m.key)))
                        fail(409, 'Grant dan kebijakan Super Admin tidak dapat dikurangi.');
                }
                const id = before?.id || (await db.query('INSERT INTO roles(name) VALUES($1) RETURNING id', [input.name.trim()])).rows[0].id;
                await db.query('UPDATE roles SET name=$1,description=$2,is_active=$3,workstation_bound=$4,requires_employee_id=$5,updated_at=now() WHERE id=$6', [input.name.trim(), input.description || null, input.is_active ?? true, input.workstation_bound ?? false, input.requires_employee_id ?? false, id]);
                for(const table of ['role_permissions', 'role_menus', 'role_area_scopes'])
                    await db.query('DELETE FROM ' + table + ' WHERE role_id=$1', [id]);
                for(const p of permissions)
                    await db.query('INSERT INTO role_permissions SELECT $1,id FROM permissions WHERE key=$2', [id, p]);
                for(const m of menus)
                    await db.query('INSERT INTO role_menus VALUES($1,$2)', [id, m]);
                const hasWorkingAreaIdCol = areaByName.size > 0 && Array.from(areaByName.values())[0]?.id !== null;
                for(const a of area_scopes) {
                    if (hasWorkingAreaIdCol) {
                        await db.query('INSERT INTO role_area_scopes(role_id,area_reference,working_area_id) VALUES($1,$2,$3)', [id, a, areaByName.get(a)!.id]);
                    } else {
                        await db.query('INSERT INTO role_area_scopes(role_id,area_reference) VALUES($1,$2)', [id, a]);
                    }
                }
                const after = await roleDetail(db, id);
                await audit(db, actor.id, before ? 'role.update' : source ? 'role.copy' : 'role.create', 'role', id, before, after);
                return after;
            });
            res.status(method === 'post' ? 201 : 200).json({ success: true, role, message: 'Role disimpan.' });
        }
        catch(e) {
            const x = errorResponse(e);
            res.status(x.status).json({ success: false, message: x.message });
        }
    });
import { hasMenuPermission } from '../access/menus';
router.delete('/:id', async (req, res) => {
    try {
        await mutation(req.user!.id, 'role.manage', 'role.manage', async (db, actor) => {
            const before = await roleDetail(db, positiveId((req.params as {
                id?: string;
            }).id)); await assertAssignable(db, actor, before); if(before.is_system || before.user_count)
                fail(409, 'Role bawaan atau role yang dipakai user tidak dapat dihapus. Nonaktifkan atau pindahkan user terlebih dahulu.'); for(const table of ['role_permissions', 'role_menus', 'role_area_scopes'])
                await db.query('DELETE FROM ' + table + ' WHERE role_id=$1', [before.id]); await db.query('DELETE FROM roles WHERE id=$1', [before.id]); await audit(db, actor.id, 'role.delete', 'role', before.id, before, null);
        });
        res.json({ success: true, message: 'Role dihapus.' });
    }
    catch(e) {
        const x = errorResponse(e);
        res.status(x.status).json({ success: false, message: x.message });
    }
});
export default router;
