import { Router, Request, Response } from 'express';
import { createHash, randomBytes } from 'crypto';
import rateLimit from 'express-rate-limit';
import type { PoolClient } from 'pg';
import { pool } from '../db';
import { requireAuth, requirePermission } from '../middleware/auth';
import { audit, errorResponse, fail } from '../access/administration';
import { getClientIp } from '../utils/ip';
import { cleanText, parseStrictPositiveInt } from '../irq/validation';

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,79}$/;
const PARAM_TOKEN_RE = /\{\{([a-zA-Z_][a-zA-Z0-9_]{0,39})\}\}/g;

const FORBIDDEN_SQL_RE =
    /\b(insert|update|delete|drop|alter|truncate|create|grant|revoke|copy|execute|call|do|lock|vacuum|analyze|reindex|cluster|refresh|merge|comment|security|listen|notify|prepare|deallocate|discard|set\s+role|set\s+session|reset\s+role|pg_read_file|pg_write_file|pg_ls_dir|pg_stat_file|lo_import|lo_export|dblink|pg_sleep)\b/i;

const FORBIDDEN_IDENT_RE =
    /\b(password_hash|mfa_secret|external_api_keys|key_hash|pg_authid|pg_shadow|pg_roles|pg_user|pg_proc)\b/i;

const EXPLORER_TABLES = [
    {
        table: 'inspection_batches',
        label: 'Batch Inspeksi',
        columns: ['id', 'receipt_code', 'plant', 'working_date', 'shift_name_snapshot', 'working_area_name_snapshot', 'qgate_name_snapshot', 'inspector_name_snapshot', 'status', 'created_at', 'client_submitted_at'],
    },
    {
        table: 'inspection_lines',
        label: 'Baris Part Inspeksi',
        columns: ['id', 'batch_id', 'part_number', 'part_name', 'model', 'product_type', 'customer', 'manufactured_by', 'method_name_snapshot', 'total_ok', 'total_ng', 'total_instant_repair'],
    },
    {
        table: 'inspection_line_defects',
        label: 'Detail NG & Spesifik Part NG',
        columns: ['id', 'line_id', 'ng_type_id', 'ng_type_name_snapshot', 'subpart_id', 'subpart_name_snapshot', 'specified_ng_part', 'ng_qty', 'repair_ok_qty'],
    },
    {
        table: 'trouble_registrations',
        label: 'Trouble Registration',
        columns: ['id', 'batch_id', 'plant', 'status', 'severity', 'title', 'root_cause', 'countermeasure', 'pic_name', 'due_date', 'registered_at', 'closed_at'],
    },
    {
        table: 'part_variants',
        label: 'Master Part',
        columns: ['id', 'part_number', 'check_area_code', 'plant', 'material_description', 'model', 'product_type', 'customer', 'supplier_name', 'is_active'],
    },
    {
        table: 'inspection_working_areas',
        label: 'Master Area Kerja',
        columns: ['id', 'code', 'name', 'area_type', 'site_plant', 'is_active'],
    },
    {
        table: 'inspection_qgates',
        label: 'Master QGate',
        columns: ['id', 'code', 'name', 'plant', 'working_area_id', 'is_active'],
    },
    {
        table: 'ng_types',
        label: 'Master Jenis NG',
        columns: ['id', 'code', 'name', 'ng_group', 'plant', 'is_active'],
    },
    {
        table: 'subparts',
        label: 'Master Spesifik Part NG',
        columns: ['id', 'code', 'name', 'plant', 'is_active'],
    },
];

function stripSqlComments(sql: string): string {
    return sql
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/--[^\n\r]*/g, ' ')
        .trim();
}

export function validateReadOnlySql(rawSql: string): string {
    const cleaned = stripSqlComments(rawSql).replace(/;+\s*$/, '').trim();
    if (!cleaned) fail(400, 'Query SQL tidak boleh kosong.');
    if (cleaned.length > 8000) fail(400, 'Query SQL terlalu panjang (maksimal 8.000 karakter).');
    if (cleaned.includes(';')) {
        fail(400, 'Hanya 1 perintah SELECT yang diizinkan (tidak boleh memakai tanda titik koma ";" ganda).');
    }
    if (!/^(select|with)\b/i.test(cleaned)) {
        fail(400, 'API Studio hanya mengizinkan query baca-saja (dimulai dengan SELECT atau WITH).');
    }
    if (FORBIDDEN_SQL_RE.test(cleaned)) {
        fail(400, 'Query mengandung perintah tulis/sistem yang dilarang demi keamanan database.');
    }
    if (FORBIDDEN_IDENT_RE.test(cleaned)) {
        fail(400, 'Query tidak diizinkan mengakses kolom sensitif (password/MFA/API key/sistem PostgreSQL).');
    }
    return cleaned;
}

export function extractParamNames(sql: string): string[] {
    const names = new Set<string>();
    let m: RegExpExecArray | null;
    const re = new RegExp(PARAM_TOKEN_RE.source, 'g');
    while ((m = re.exec(sql)) !== null) {
        names.add(m[1]);
    }
    return [...names];
}

function compileParameterizedSql(
    sql: string,
    providedParams: Record<string, unknown>,
    defaultParams: Record<string, unknown>,
    maxRows: number
): { text: string; values: string[] } {
    const values: string[] = [];
    const indexByName = new Map<string, number>();

    const replaced = sql.replace(PARAM_TOKEN_RE, (_full, name: string) => {
        let idx = indexByName.get(name);
        if (!idx) {
            const rawVal =
                providedParams[name] !== undefined
                    ? providedParams[name]
                    : defaultParams[name] !== undefined
                      ? defaultParams[name]
                      : '';
            values.push(rawVal === null || rawVal === undefined ? '' : String(rawVal).slice(0, 200));
            idx = values.length;
            indexByName.set(name, idx);
        }
        return `$${idx}::text`;
    });

    const cappedLimit = Math.min(5000, Math.max(1, maxRows || 500));
    const wrapped = `SELECT * FROM (${replaced}) AS _qgate_api_result LIMIT ${cappedLimit}`;
    return { text: wrapped, values };
}

async function executeReadOnlyEndpointQuery(
    sql: string,
    providedParams: Record<string, unknown>,
    defaultParams: Record<string, unknown>,
    maxRows: number
) {
    const safeSql = validateReadOnlySql(sql);
    const { text, values } = compileParameterizedSql(safeSql, providedParams, defaultParams, maxRows);
    const started = Date.now();
    const client = await pool.connect();
    try {
        await client.query('BEGIN TRANSACTION READ ONLY');
        await client.query("SET LOCAL statement_timeout = '5000'");
        const result = await client.query(text, values);
        await client.query('ROLLBACK');
        const durationMs = Date.now() - started;
        return {
            columns: result.fields.map((f) => f.name),
            rows: result.rows,
            row_count: result.rows.length,
            duration_ms: durationMs,
        };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        const msg = err instanceof Error ? err.message : 'Query gagal dijalankan.';
        fail(400, `Query gagal dijalankan: ${msg}`);
        throw err;
    } finally {
        client.release();
    }
}

const respondError = (res: Response, error: unknown) => {
    const mapped = errorResponse(error);
    return res.status(mapped.status).json({ success: false, message: mapped.message });
};

function hashApiKey(rawKey: string): string {
    return createHash('sha256').update(rawKey).digest('hex');
}

async function studioAudit(
    actorId: number,
    action: string,
    entityType: string,
    entityId: string | number,
    beforeVal: unknown,
    afterVal: unknown
) {
    const client: PoolClient = await pool.connect();
    try {
        await audit(client, actorId, action, entityType, entityId, beforeVal, afterVal);
    } finally {
        client.release();
    }
}

/* ============================================================================
   1. Super Admin Management Router (/api/studio)
   ============================================================================ */
export const apiStudioAdminRouter = Router();
apiStudioAdminRouter.use(requireAuth, requirePermission('api.studio', 'api.studio'));

apiStudioAdminRouter.get('/schema', (_req, res) => {
    return res.json({ success: true, tables: EXPLORER_TABLES });
});

apiStudioAdminRouter.get('/endpoints', async (_req, res) => {
    try {
        const rows = (
            await pool.query(
                `SELECT e.*, cu.name AS created_by_name, uu.name AS updated_by_name
                 FROM external_api_endpoints e
                 LEFT JOIN users cu ON cu.id = e.created_by
                 LEFT JOIN users uu ON uu.id = e.updated_by
                 ORDER BY e.category ASC, e.name ASC, e.id ASC`
            )
        ).rows.map((r) => ({
            ...r,
            detected_params: extractParamNames(r.sql_query || ''),
        }));
        return res.json({ success: true, items: rows });
    } catch (error) {
        return respondError(res, error);
    }
});

apiStudioAdminRouter.post('/endpoints/preview', async (req, res) => {
    try {
        const sql = typeof req.body?.sql_query === 'string' ? req.body.sql_query : '';
        const params =
            req.body?.params && typeof req.body.params === 'object' && !Array.isArray(req.body.params)
                ? (req.body.params as Record<string, unknown>)
                : {};
        const maxRows = Math.min(200, Math.max(1, Number(req.body?.max_rows) || 50));
        const preview = await executeReadOnlyEndpointQuery(sql, params, {}, maxRows);
        return res.json({
            success: true,
            detected_params: extractParamNames(sql),
            ...preview,
        });
    } catch (error) {
        return respondError(res, error);
    }
});

apiStudioAdminRouter.post('/endpoints', async (req, res) => {
    try {
        const actor = req.user!;
        const slug = cleanText(req.body?.slug, 80).toLowerCase();
        if (!SLUG_RE.test(slug)) {
            fail(400, 'Slug endpoint wajib huruf kecil, angka, "-" atau "_" (2–80 karakter), contoh: ng-rate-kiic.');
        }
        const name = cleanText(req.body?.name, 140);
        if (!name) fail(400, 'Nama API endpoint wajib diisi.');
        const description = cleanText(req.body?.description, 1000);
        const category = cleanText(req.body?.category || 'quality', 60) || 'quality';
        const sqlQuery = validateReadOnlySql(typeof req.body?.sql_query === 'string' ? req.body.sql_query : '');
        const maxRows = Math.min(5000, Math.max(1, Number(req.body?.max_rows) || 500));
        const defaultParams =
            req.body?.default_params && typeof req.body.default_params === 'object' && !Array.isArray(req.body.default_params)
                ? req.body.default_params
                : {};
        const isActive = req.body?.is_active !== false;

        // Dry-run execute once to guarantee query syntax is valid before saving
        await executeReadOnlyEndpointQuery(sqlQuery, {}, defaultParams as Record<string, unknown>, 5);

        const ins = await pool.query(
            `INSERT INTO external_api_endpoints (slug, name, description, category, sql_query, default_params, max_rows, is_active, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $9)
             RETURNING *`,
            [slug, name, description, category, sqlQuery, JSON.stringify(defaultParams), maxRows, isActive, actor.id]
        );
        await studioAudit(actor.id, 'api_studio.endpoint.create', 'external_api_endpoint', ins.rows[0].id, null, { slug, name });
        return res.status(201).json({
            success: true,
            item: { ...ins.rows[0], detected_params: extractParamNames(sqlQuery) },
            message: `Endpoint "/api/external/v1/${slug}" berhasil dibuat dan terverifikasi.`,
        });
    } catch (error) {
        return respondError(res, error);
    }
});

apiStudioAdminRouter.put('/endpoints/:id', async (req, res) => {
    try {
        const actor = req.user!;
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) return fail(400, 'ID endpoint tidak valid.');
        const curRes = await pool.query('SELECT * FROM external_api_endpoints WHERE id = $1', [id]);
        if (!curRes.rowCount) fail(404, 'Endpoint tidak ditemukan.');
        const cur = curRes.rows[0];

        const slug = req.body?.slug !== undefined ? cleanText(req.body.slug, 80).toLowerCase() : cur.slug;
        if (!SLUG_RE.test(slug)) fail(400, 'Format slug tidak valid.');
        const name = req.body?.name !== undefined ? cleanText(req.body.name, 140) : cur.name;
        if (!name) fail(400, 'Nama API endpoint wajib diisi.');
        const description = req.body?.description !== undefined ? cleanText(req.body.description, 1000) : cur.description;
        const category = req.body?.category !== undefined ? cleanText(req.body.category, 60) || 'quality' : cur.category;
        const sqlQuery =
            req.body?.sql_query !== undefined ? validateReadOnlySql(String(req.body.sql_query)) : cur.sql_query;
        const maxRows = req.body?.max_rows !== undefined ? Math.min(5000, Math.max(1, Number(req.body.max_rows) || 500)) : cur.max_rows;
        const defaultParams =
            req.body?.default_params && typeof req.body.default_params === 'object' && !Array.isArray(req.body.default_params)
                ? req.body.default_params
                : cur.default_params || {};
        const isActive = req.body?.is_active !== undefined ? Boolean(req.body.is_active) : cur.is_active;

        await executeReadOnlyEndpointQuery(sqlQuery, {}, defaultParams as Record<string, unknown>, 5);

        const upd = await pool.query(
            `UPDATE external_api_endpoints
             SET slug = $1, name = $2, description = $3, category = $4, sql_query = $5,
                 default_params = $6::jsonb, max_rows = $7, is_active = $8, updated_by = $9, updated_at = now()
             WHERE id = $10
             RETURNING *`,
            [slug, name, description, category, sqlQuery, JSON.stringify(defaultParams), maxRows, isActive, actor.id, id]
        );
        await studioAudit(actor.id, 'api_studio.endpoint.update', 'external_api_endpoint', id, { slug: cur.slug }, { slug, name });
        return res.json({
            success: true,
            item: { ...upd.rows[0], detected_params: extractParamNames(sqlQuery) },
            message: `Endpoint "/api/external/v1/${slug}" berhasil diperbarui.`,
        });
    } catch (error) {
        return respondError(res, error);
    }
});

apiStudioAdminRouter.delete('/endpoints/:id', async (req, res) => {
    try {
        const actor = req.user!;
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) return fail(400, 'ID endpoint tidak valid.');
        const del = await pool.query('DELETE FROM external_api_endpoints WHERE id = $1 RETURNING slug, name', [id]);
        if (!del.rowCount) fail(404, 'Endpoint tidak ditemukan.');
        await studioAudit(actor.id, 'api_studio.endpoint.delete', 'external_api_endpoint', id, del.rows[0], null);
        return res.json({ success: true, message: `Endpoint "${del.rows[0].name}" berhasil dihapus.` });
    } catch (error) {
        return respondError(res, error);
    }
});

// API Keys Management
apiStudioAdminRouter.get('/keys', async (_req, res) => {
    try {
        const rows = (
            await pool.query(
                `SELECT k.id, k.name, k.key_prefix, k.description, k.allowed_endpoints,
                        k.is_active, k.expires_at, k.last_used_at, k.request_count, k.created_at,
                        u.name AS created_by_name
                 FROM external_api_keys k
                 LEFT JOIN users u ON u.id = k.created_by
                 ORDER BY k.created_at DESC, k.id DESC`
            )
        ).rows;
        return res.json({ success: true, items: rows });
    } catch (error) {
        return respondError(res, error);
    }
});

apiStudioAdminRouter.post('/keys', async (req, res) => {
    try {
        const actor = req.user!;
        const name = cleanText(req.body?.name, 120);
        if (!name) fail(400, 'Nama penerima / sistem API Key wajib diisi.');
        const description = cleanText(req.body?.description, 500);
        const allowedEndpoints = Array.isArray(req.body?.allowed_endpoints)
            ? req.body.allowed_endpoints.map((s: unknown) => cleanText(s, 80).toLowerCase()).filter((s: string) => SLUG_RE.test(s))
            : [];
        const expiresDays = Number(req.body?.expires_days) || 0;
        const expiresAt = expiresDays > 0 ? new Date(Date.now() + expiresDays * 86400 * 1000).toISOString() : null;

        const rawKey = `qgate_live_${randomBytes(24).toString('hex')}`;
        const keyPrefix = rawKey.slice(0, 18) + '...';
        const keyHash = hashApiKey(rawKey);

        const ins = await pool.query(
            `INSERT INTO external_api_keys (name, key_prefix, key_hash, description, allowed_endpoints, is_active, expires_at, created_by)
             VALUES ($1, $2, $3, $4, $5::text[], true, $6::timestamptz, $7)
             RETURNING id, name, key_prefix, description, allowed_endpoints, is_active, expires_at, request_count, created_at`,
            [name, keyPrefix, keyHash, description, allowedEndpoints, expiresAt, actor.id]
        );
        await studioAudit(actor.id, 'api_studio.key.create', 'external_api_key', ins.rows[0].id, null, { name, key_prefix: keyPrefix });
        return res.status(201).json({
            success: true,
            item: ins.rows[0],
            raw_api_key: rawKey,
            message: 'API Key berhasil dibuat. Simpan kunci ini sekarang karena tidak dapat ditampilkan lagi.',
        });
    } catch (error) {
        return respondError(res, error);
    }
});

apiStudioAdminRouter.patch('/keys/:id/toggle', async (req, res) => {
    try {
        const actor = req.user!;
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) return fail(400, 'ID API Key tidak valid.');
        const upd = await pool.query(
            'UPDATE external_api_keys SET is_active = NOT is_active WHERE id = $1 RETURNING id, name, is_active',
            [id]
        );
        if (!upd.rowCount) fail(404, 'API Key tidak ditemukan.');
        await studioAudit(actor.id, 'api_studio.key.toggle', 'external_api_key', id, null, upd.rows[0]);
        return res.json({
            success: true,
            item: upd.rows[0],
            message: `API Key "${upd.rows[0].name}" kini ${upd.rows[0].is_active ? 'AKTIF' : 'DINONAKTIFKAN'}.`,
        });
    } catch (error) {
        return respondError(res, error);
    }
});

apiStudioAdminRouter.delete('/keys/:id', async (req, res) => {
    try {
        const actor = req.user!;
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) return fail(400, 'ID API Key tidak valid.');
        const del = await pool.query('DELETE FROM external_api_keys WHERE id = $1 RETURNING id, name', [id]);
        if (!del.rowCount) fail(404, 'API Key tidak ditemukan.');
        await studioAudit(actor.id, 'api_studio.key.delete', 'external_api_key', id, del.rows[0], null);
        return res.json({ success: true, message: `API Key "${del.rows[0].name}" berhasil dicabut dan dihapus.` });
    } catch (error) {
        return respondError(res, error);
    }
});

apiStudioAdminRouter.get('/logs', async (_req, res) => {
    try {
        const rows = (
            await pool.query(
                `SELECT l.id, l.endpoint_slug, l.status_code, l.row_count, l.duration_ms, l.ip_address, l.created_at,
                        k.name AS api_key_name, k.key_prefix
                 FROM external_api_logs l
                 LEFT JOIN external_api_keys k ON k.id = l.api_key_id
                 ORDER BY l.created_at DESC, l.id DESC
                 LIMIT 100`
            )
        ).rows;
        return res.json({ success: true, items: rows });
    } catch (error) {
        return respondError(res, error);
    }
});

/* ============================================================================
   2. External IT Consumer Router (/api/external/v1/:slug)
   ============================================================================ */
export const externalApiConsumerRouter = Router();

const externalApiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Batas permintaan API tercapai (maks. 120 request/menit).' },
});

externalApiConsumerRouter.use(externalApiLimiter);

async function handleExternalConsume(req: Request, res: Response) {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const ip = getClientIp(req).slice(0, 64);
    const headerKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
    const bearerKey =
        typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer qgate_live_')
            ? req.headers.authorization.slice(7).trim()
            : '';
    const rawKey = headerKey || bearerKey;

    if (!rawKey) {
        return res.status(401).json({
            success: false,
            message: 'API Key wajib dikirim pada header "x-api-key" (atau Authorization: Bearer <key>).',
        });
    }

    let keyId: number | null = null;
    try {
        const keyRes = await pool.query(
            `SELECT id, name, allowed_endpoints, is_active, expires_at
             FROM external_api_keys
             WHERE key_hash = $1 LIMIT 1`,
            [hashApiKey(rawKey)]
        );
        if (!keyRes.rowCount) {
            return res.status(401).json({ success: false, message: 'API Key tidak valid.' });
        }
        const apiKey = keyRes.rows[0];
        keyId = apiKey.id;
        if (!apiKey.is_active) {
            return res.status(403).json({ success: false, message: 'API Key sedang dinonaktifkan.' });
        }
        if (apiKey.expires_at && new Date(apiKey.expires_at).getTime() < Date.now()) {
            return res.status(403).json({ success: false, message: 'Masa berlaku API Key telah habis.' });
        }
        const allowed: string[] = Array.isArray(apiKey.allowed_endpoints) ? apiKey.allowed_endpoints : [];
        if (allowed.length > 0 && !allowed.includes(slug)) {
            return res.status(403).json({
                success: false,
                message: `API Key ini tidak memiliki izin akses untuk endpoint "${slug}".`,
            });
        }

        const epRes = await pool.query(
            'SELECT id, slug, name, sql_query, default_params, max_rows, is_active FROM external_api_endpoints WHERE slug = $1 LIMIT 1',
            [slug]
        );
        if (!epRes.rowCount || !epRes.rows[0].is_active) {
            return res.status(404).json({ success: false, message: `Endpoint "/api/external/v1/${slug}" tidak ditemukan atau tidak aktif.` });
        }
        const ep = epRes.rows[0];

        const mergedParams: Record<string, unknown> = {
            ...(req.query as Record<string, unknown>),
            ...(req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}),
        };

        const exec = await executeReadOnlyEndpointQuery(
            ep.sql_query,
            mergedParams,
            (ep.default_params || {}) as Record<string, unknown>,
            Number(ep.max_rows) || 500
        );

        await pool
            .query('UPDATE external_api_keys SET last_used_at = now(), request_count = request_count + 1 WHERE id = $1', [keyId])
            .catch(() => undefined);
        await pool
            .query(
                `INSERT INTO external_api_logs (endpoint_slug, api_key_id, status_code, row_count, duration_ms, ip_address)
                 VALUES ($1, $2, 200, $3, $4, $5)`,
                [slug, keyId, exec.row_count, exec.duration_ms, ip]
            )
            .catch(() => undefined);

        return res.json({
            success: true,
            endpoint: ep.slug,
            title: ep.name,
            row_count: exec.row_count,
            duration_ms: exec.duration_ms,
            generated_at: new Date().toISOString(),
            columns: exec.columns,
            data: exec.rows,
        });
    } catch (error) {
        const mapped = errorResponse(error);
        await pool
            .query(
                `INSERT INTO external_api_logs (endpoint_slug, api_key_id, status_code, row_count, duration_ms, ip_address)
                 VALUES ($1, $2, $3, 0, 0, $4)`,
                [slug, keyId, mapped.status, ip]
            )
            .catch(() => undefined);
        return res.status(mapped.status).json({ success: false, message: mapped.message });
    }
}

externalApiConsumerRouter.get('/:slug', (req, res) => void handleExternalConsume(req, res));
externalApiConsumerRouter.post('/:slug', (req, res) => void handleExternalConsume(req, res));
