import { Router, Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { pool, UPLOAD_DIR } from '../db';
import { requireAuth } from '../middleware/auth';
import { audit, errorResponse, fail } from '../access/administration';
import { cleanText, parseStrictPositiveInt } from '../irq/validation';
import { normalizePlacementPlantFilter } from '../irq/masters';
import { ensurePhase3Bootstrap } from '../irq/phase3Bootstrap';
import { isNonOperatorActor } from '../irq/reoccurrence';

const router = Router();
router.use(requireAuth);
router.use(async (req, res, next) => {
    if (!isNonOperatorActor(req.user!)) {
        return res.status(403).json({
            success: false,
            message: 'Menu CARS & Shorting Reports hanya dapat diakses oleh role selain Operator.',
        });
    }
    await ensurePhase3Bootstrap(pool);
    return next();
});

const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_DOC_EXTS = new Set([
    '.pdf', '.xlsx', '.xls', '.csv', '.docx', '.doc', '.pptx', '.ppt',
    '.jpg', '.jpeg', '.png', '.webp', '.txt',
]);

const VALID_FIELD_TYPES = new Set([
    'section', 'text', 'textarea', 'number', 'date', 'select', 'checkbox_group', 'table', 'signature',
]);

const docUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_DOC_BYTES, files: 1 },
});

function parseDocMultipart(req: Request, res: Response, next: NextFunction) {
    return docUpload.single('file')(req, res, (err) => {
        if (err) {
            if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
                return res.status(400).json({ success: false, message: 'Ukuran dokumen maksimal 10 MB per file.' });
            }
            return res.status(400).json({ success: false, message: err instanceof Error ? err.message : 'Gagal membaca file unggahan.' });
        }
        return next();
    });
}

function respondErr(res: Response, error: unknown) {
    const mapped = errorResponse(error);
    return res.status(mapped.status).json({ success: false, message: mapped.message });
}

export function sanitizeTemplateSchema(raw: unknown) {
    if (!Array.isArray(raw)) return fail(400, 'Struktur field template harus berupa daftar (array).');
    if (raw.length === 0) return fail(400, 'Template minimal harus memiliki 1 elemen field.');
    if (raw.length > 80) return fail(400, 'Maksimal 80 elemen field per template.');

    return raw.map((item: unknown, idx: number) => {
        const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const type = typeof obj.type === 'string' && VALID_FIELD_TYPES.has(obj.type) ? obj.type : 'text';
        const id = cleanText(obj.id || `field_${idx + 1}`, 64).replace(/[^a-zA-Z0-9_-]/g, '_') || `field_${idx + 1}`;
        const label = cleanText(obj.label || `Field ${idx + 1}`, 160);
        const placeholder = cleanText(obj.placeholder, 200);
        const required = Boolean(obj.required);
        const options = Array.isArray(obj.options)
            ? obj.options.map((o) => cleanText(o, 120)).filter(Boolean).slice(0, 30)
            : undefined;
        const columns = Array.isArray(obj.columns)
            ? obj.columns.map((c) => cleanText(c, 80)).filter(Boolean).slice(0, 12)
            : undefined;
        return {
            id,
            type,
            label,
            required,
            ...(placeholder ? { placeholder } : {}),
            ...(options ? { options } : {}),
            ...(columns ? { columns } : {}),
        };
    });
}

export function hasSafeDocSignature(buf: Buffer, ext: string): boolean {
    if (buf.length < 4) return ext === '.txt' || ext === '.csv';
    if (ext === '.pdf') return buf.slice(0, 4).toString('ascii') === '%PDF';
    if (ext === '.xlsx' || ext === '.docx' || ext === '.pptx') {
        return buf[0] === 0x50 && buf[1] === 0x4b; // ZIP container (OOXML)
    }
    if (ext === '.xls' || ext === '.doc' || ext === '.ppt') {
        return buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0; // OLE2
    }
    if (ext === '.png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    if (ext === '.jpg' || ext === '.jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (ext === '.webp') return buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
    if (ext === '.csv' || ext === '.txt') return true;
    return false;
}

async function recordCarsAudit(
    actorId: number,
    action: string,
    entity: string,
    id: number | null,
    before: unknown,
    after: unknown,
    plant?: string | null
) {
    const client = await pool.connect();
    try {
        await audit(client, actorId, action, entity, id, before, after, plant || null);
    } catch {
        // non-blocking audit
    } finally {
        client.release();
    }
}

// ============================================================================
// 1. DRAG & DROP TEMPLATES (release_cars & shorting_report)
// ============================================================================

router.get('/templates', async (req: Request, res: Response) => {
    try {
        const tType = typeof req.query.template_type === 'string' ? req.query.template_type.trim() : '';
        const params: unknown[] = [];
        const where = tType === 'release_cars' || tType === 'shorting_report' ? (params.push(tType), 'WHERE is_active = true AND template_type = $1') : 'WHERE is_active = true';
        const rows = await pool.query(
            `SELECT id, template_type, name, description, schema_json, is_default, created_at, updated_at
             FROM cars_templates
             ${where}
             ORDER BY is_default DESC, updated_at DESC, id DESC`,
            params
        );
        return res.json({ success: true, items: rows.rows });
    } catch (error) {
        return respondErr(res, error);
    }
});

router.post('/templates', async (req: Request, res: Response) => {
    try {
        const templateType = req.body?.template_type === 'shorting_report' ? 'shorting_report' : 'release_cars';
        const name = cleanText(req.body?.name, 160);
        if (!name) fail(400, 'Nama template wajib diisi.');
        const description = cleanText(req.body?.description, 500);
        const schema = sanitizeTemplateSchema(req.body?.schema_json);
        const isDefault = Boolean(req.body?.is_default);

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            if (isDefault) {
                await client.query('UPDATE cars_templates SET is_default = false WHERE template_type = $1', [templateType]);
            }
            const ins = await client.query(
                `INSERT INTO cars_templates (template_type, name, description, schema_json, is_default, created_by, updated_by)
                 VALUES ($1, $2, $3, $4::jsonb, $5, $6, $6)
                 RETURNING *`,
                [templateType, name, description, JSON.stringify(schema), isDefault, req.user!.id]
            );
            await audit(client, req.user!.id, 'cars_template.create', 'cars_templates', ins.rows[0].id, null, { name, templateType, fields: schema.length });
            await client.query('COMMIT');
            return res.status(201).json({ success: true, item: ins.rows[0] });
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    } catch (error) {
        return respondErr(res, error);
    }
});

router.put('/templates/:id', async (req: Request, res: Response) => {
    try {
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) fail(400, 'ID template tidak valid.');
        const curRes = await pool.query('SELECT * FROM cars_templates WHERE id = $1', [id]);
        if (!curRes.rowCount) fail(404, 'Template tidak ditemukan.');
        const cur = curRes.rows[0];

        const name = req.body?.name !== undefined ? cleanText(req.body.name, 160) : cur.name;
        if (!name) fail(400, 'Nama template tidak boleh kosong.');
        const description = req.body?.description !== undefined ? cleanText(req.body.description, 500) : cur.description;
        const schema = req.body?.schema_json !== undefined ? sanitizeTemplateSchema(req.body.schema_json) : cur.schema_json;
        const isDefault = req.body?.is_default !== undefined ? Boolean(req.body.is_default) : cur.is_default;

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            if (isDefault) {
                await client.query('UPDATE cars_templates SET is_default = false WHERE template_type = $1 AND id <> $2', [cur.template_type, id]);
            }
            const upd = await client.query(
                `UPDATE cars_templates
                 SET name = $1, description = $2, schema_json = $3::jsonb, is_default = $4, updated_by = $5, updated_at = now()
                 WHERE id = $6
                 RETURNING *`,
                [name, description, JSON.stringify(schema), isDefault, req.user!.id, id]
            );
            await audit(client, req.user!.id, 'cars_template.update', 'cars_templates', id, { name: cur.name }, { name, fields: Array.isArray(schema) ? schema.length : 0 });
            await client.query('COMMIT');
            return res.json({ success: true, item: upd.rows[0] });
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    } catch (error) {
        return respondErr(res, error);
    }
});

router.delete('/templates/:id', async (req: Request, res: Response) => {
    try {
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) fail(400, 'ID template tidak valid.');
        const del = await pool.query('UPDATE cars_templates SET is_active = false, updated_at = now() WHERE id = $1 RETURNING id, name', [id]);
        if (!del.rowCount) fail(404, 'Template tidak ditemukan.');
        await recordCarsAudit(req.user!.id, 'cars_template.delete', 'cars_templates', id, { name: del.rows[0].name }, null);
        return res.json({ success: true, id });
    } catch (error) {
        return respondErr(res, error);
    }
});

// ============================================================================
// 2. RELEASE CARS & SHORTING REPORTS
// ============================================================================

router.get('/reports', async (req: Request, res: Response) => {
    try {
        const conditions: string[] = ['1 = 1'];
        const params: unknown[] = [];

        const rType = typeof req.query.report_type === 'string' ? req.query.report_type.trim() : '';
        if (rType === 'release_cars' || rType === 'shorting_report') {
            params.push(rType);
            conditions.push(`r.report_type = $${params.length}`);
        }
        const plant = normalizePlacementPlantFilter(req.query.plant);
        if (plant) {
            params.push(plant);
            conditions.push(`r.plant = $${params.length}`);
        }
        const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
        if (['open', 'in_progress', 'submitted', 'closed'].includes(status)) {
            params.push(status);
            conditions.push(`r.status = $${params.length}`);
        }
        const q = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
        if (q) {
            params.push(`%${q}%`);
            conditions.push(`(r.report_number ILIKE $${params.length} OR r.title ILIKE $${params.length} OR r.part_number ILIKE $${params.length} OR r.part_name ILIKE $${params.length})`);
        }

        const rows = await pool.query(
            `SELECT
                r.*,
                (SELECT COUNT(*)::int FROM cars_report_attachments a WHERE a.report_id = r.id) AS attachment_count
             FROM cars_reports r
             WHERE ${conditions.join(' AND ')}
             ORDER BY r.created_at DESC, r.id DESC
             LIMIT 200`,
            params
        );
        return res.json({ success: true, items: rows.rows });
    } catch (error) {
        return respondErr(res, error);
    }
});

router.post('/reports', async (req: Request, res: Response) => {
    try {
        const reportType = req.body?.report_type === 'shorting_report' ? 'shorting_report' : 'release_cars';
        const templateId = parseStrictPositiveInt(req.body?.template_id);
        let templateName = cleanText(req.body?.template_name, 160);
        let templateSchema: unknown = [];

        if (templateId) {
            const tplRes = await pool.query('SELECT id, name, schema_json FROM cars_templates WHERE id = $1', [templateId]);
            if (tplRes.rows[0]) {
                templateName = tplRes.rows[0].name;
                templateSchema = tplRes.rows[0].schema_json;
            }
        }
        const troubleId = parseStrictPositiveInt(req.body?.trouble_id);
        const plant = normalizePlacementPlantFilter(req.body?.plant) || 'KIIC';
        const title = cleanText(req.body?.title, 200) || (reportType === 'release_cars' ? 'Release CARS Baru' : 'Shorting Report Baru');
        const partNumber = cleanText(req.body?.part_number, 120);
        const partName = cleanText(req.body?.part_name, 240);
        const status = ['open', 'in_progress', 'submitted', 'closed'].includes(String(req.body?.status || '').toLowerCase())
            ? String(req.body.status).toLowerCase()
            : 'open';
        const valuesObj = req.body?.values_json && typeof req.body.values_json === 'object' ? req.body.values_json : {};

        const prefix = reportType === 'release_cars' ? 'CARS' : 'SRT';
        const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
        const reportNumber = `${prefix}-${stamp}-${rand}`;

        const ins = await pool.query(
            `INSERT INTO cars_reports (
                report_number, report_type, template_id, template_name_snapshot, template_schema_snapshot,
                trouble_id, plant, title, part_number, part_name, status, values_json,
                created_by, created_by_name, updated_by
             ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$13)
             RETURNING *`,
            [
                reportNumber, reportType, templateId, templateName, JSON.stringify(templateSchema),
                troubleId, plant, title, partNumber, partName, status, JSON.stringify(valuesObj),
                req.user!.id, req.user!.name || req.user!.username,
            ]
        );
        await recordCarsAudit(req.user!.id, 'cars_report.create', 'cars_reports', ins.rows[0].id, null, { reportNumber, reportType, plant }, plant);
        return res.status(201).json({ success: true, item: ins.rows[0] });
    } catch (error) {
        return respondErr(res, error);
    }
});

router.put('/reports/:id', async (req: Request, res: Response) => {
    try {
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) fail(400, 'ID laporan CARS/Shorting tidak valid.');
        const curRes = await pool.query('SELECT * FROM cars_reports WHERE id = $1', [id]);
        if (!curRes.rowCount) fail(404, 'Laporan tidak ditemukan.');
        const cur = curRes.rows[0];

        const title = req.body?.title !== undefined ? cleanText(req.body.title, 200) : cur.title;
        const partNumber = req.body?.part_number !== undefined ? cleanText(req.body.part_number, 120) : cur.part_number;
        const partName = req.body?.part_name !== undefined ? cleanText(req.body.part_name, 240) : cur.part_name;
        const plant = req.body?.plant !== undefined ? normalizePlacementPlantFilter(req.body.plant) || cur.plant : cur.plant;
        const status = req.body?.status && ['open', 'in_progress', 'submitted', 'closed'].includes(String(req.body.status).toLowerCase())
            ? String(req.body.status).toLowerCase()
            : cur.status;
        const valuesObj = req.body?.values_json && typeof req.body.values_json === 'object' ? req.body.values_json : cur.values_json;

        const upd = await pool.query(
            `UPDATE cars_reports
             SET title = $1, part_number = $2, part_name = $3, plant = $4, status = $5,
                 values_json = $6::jsonb, updated_by = $7, updated_at = now()
             WHERE id = $8
             RETURNING *`,
            [title, partNumber, partName, plant, status, JSON.stringify(valuesObj), req.user!.id, id]
        );
        await recordCarsAudit(req.user!.id, 'cars_report.update', 'cars_reports', id, { status: cur.status, title: cur.title }, { status, title }, plant);
        return res.json({ success: true, item: upd.rows[0] });
    } catch (error) {
        return respondErr(res, error);
    }
});

router.delete('/reports/:id', async (req: Request, res: Response) => {
    try {
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) fail(400, 'ID laporan tidak valid.');
        const attRes = await pool.query('SELECT storage_path FROM cars_report_attachments WHERE report_id = $1', [id]);
        const del = await pool.query('DELETE FROM cars_reports WHERE id = $1 RETURNING id, report_number, plant', [id]);
        if (!del.rowCount) fail(404, 'Laporan tidak ditemukan.');
        for (const a of attRes.rows) {
            const abs = path.resolve(UPLOAD_DIR, String(a.storage_path || ''));
            if (abs.startsWith(path.resolve(UPLOAD_DIR) + path.sep) && fs.existsSync(abs)) {
                try { fs.unlinkSync(abs); } catch { /* ignore */ }
            }
        }
        await recordCarsAudit(req.user!.id, 'cars_report.delete', 'cars_reports', id, { report_number: del.rows[0].report_number }, null, del.rows[0].plant);
        return res.json({ success: true, id });
    } catch (error) {
        return respondErr(res, error);
    }
});

// ============================================================================
// 3. UPLOAD DOKUMEN: CARS ANSWER & INVESTIGATION REPORT (PDF/Excel/Word/Image)
// ============================================================================

router.get('/attachments', async (req: Request, res: Response) => {
    try {
        const conditions: string[] = ['1 = 1'];
        const params: unknown[] = [];

        const cat = typeof req.query.category === 'string' ? req.query.category.trim() : '';
        if (cat === 'cars_answer' || cat === 'investigation_report') {
            params.push(cat);
            conditions.push(`a.category = $${params.length}`);
        }
        const reportId = parseStrictPositiveInt(req.query.report_id);
        if (reportId) {
            params.push(reportId);
            conditions.push(`a.report_id = $${params.length}`);
        }
        const plant = normalizePlacementPlantFilter(req.query.plant);
        if (plant) {
            params.push(plant);
            conditions.push(`a.plant = $${params.length}`);
        }

        const rows = await pool.query(
            `SELECT a.*, r.report_number
             FROM cars_report_attachments a
             LEFT JOIN cars_reports r ON r.id = a.report_id
             WHERE ${conditions.join(' AND ')}
             ORDER BY a.uploaded_at DESC, a.id DESC
             LIMIT 200`,
            params
        );
        return res.json({ success: true, items: rows.rows });
    } catch (error) {
        return respondErr(res, error);
    }
});

router.post('/attachments', parseDocMultipart, async (req: Request, res: Response) => {
    try {
        const file = req.file;
        if (!file) return fail(400, 'Pilih dokumen PDF, Excel, Word, atau gambar terlebih dahulu.');

        const ext = path.extname(file.originalname || '').toLowerCase();
        if (!ALLOWED_DOC_EXTS.has(ext)) {
            fail(400, `Format file "${ext || 'tidak dikenal'}" tidak diizinkan. Gunakan PDF, Excel (.xlsx/.xls), CSV, Word (.docx/.doc), PowerPoint, atau gambar.`);
        }
        if (!hasSafeDocSignature(file.buffer, ext)) {
            fail(400, 'Isi file tidak cocok dengan ekstensinya. Pastikan file tidak rusak atau diganti ekstensinya.');
        }

        const category = req.body?.category === 'investigation_report' ? 'investigation_report' : 'cars_answer';
        const reportId = parseStrictPositiveInt(req.body?.report_id);
        const troubleId = parseStrictPositiveInt(req.body?.trouble_id);
        const plant = normalizePlacementPlantFilter(req.body?.plant) || 'KIIC';
        const title = cleanText(req.body?.title || file.originalname, 200);
        const notes = cleanText(req.body?.notes, 1000);

        const targetDir = path.join(UPLOAD_DIR, 'cars-documents', category);
        await fs.promises.mkdir(targetDir, { recursive: true });
        const safeFileName = `${category}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
        const fullPath = path.join(targetDir, safeFileName);
        await fs.promises.writeFile(fullPath, file.buffer);
        const relPath = path.relative(UPLOAD_DIR, fullPath).replace(/\\/g, '/');

        const ins = await pool.query(
            `INSERT INTO cars_report_attachments (
                report_id, trouble_id, category, plant, title, notes,
                original_name, mime_type, file_size, storage_path,
                uploaded_by, uploaded_by_name
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
             RETURNING *`,
            [
                reportId, troubleId, category, plant, title, notes,
                cleanText(file.originalname, 240), file.mimetype || 'application/octet-stream',
                file.size, relPath, req.user!.id, req.user!.name || req.user!.username,
            ]
        );
        await recordCarsAudit(req.user!.id, 'cars_attachment.upload', 'cars_report_attachments', ins.rows[0].id, null, {
            category,
            original_name: file.originalname,
            size: file.size,
        }, plant);
        return res.status(201).json({ success: true, item: ins.rows[0] });
    } catch (error) {
        return respondErr(res, error);
    }
});

router.get('/attachments/:id/download', async (req: Request, res: Response) => {
    try {
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) fail(400, 'ID dokumen tidak valid.');
        const rowRes = await pool.query('SELECT * FROM cars_report_attachments WHERE id = $1', [id]);
        if (!rowRes.rowCount) fail(404, 'Dokumen tidak ditemukan.');
        const row = rowRes.rows[0];
        const abs = path.resolve(UPLOAD_DIR, String(row.storage_path || ''));
        if (!abs.startsWith(path.resolve(UPLOAD_DIR) + path.sep) || !fs.existsSync(abs)) {
            fail(404, 'File dokumen tidak tersedia di server.');
        }
        const safeDispName = String(row.original_name || 'document').replace(/["\r\n]/g, '_');
        res.setHeader('Content-Type', String(row.mime_type || 'application/octet-stream'));
        res.setHeader('Content-Disposition', `attachment; filename="${safeDispName}"`);
        return res.sendFile(abs);
    } catch (error) {
        return respondErr(res, error);
    }
});

router.delete('/attachments/:id', async (req: Request, res: Response) => {
    try {
        const id = parseStrictPositiveInt(req.params.id);
        if (!id) fail(400, 'ID dokumen tidak valid.');
        const del = await pool.query('DELETE FROM cars_report_attachments WHERE id = $1 RETURNING id, storage_path, original_name, plant', [id]);
        if (!del.rowCount) fail(404, 'Dokumen tidak ditemukan.');
        const abs = path.resolve(UPLOAD_DIR, String(del.rows[0].storage_path || ''));
        if (abs.startsWith(path.resolve(UPLOAD_DIR) + path.sep) && fs.existsSync(abs)) {
            try { fs.unlinkSync(abs); } catch { /* ignore */ }
        }
        await recordCarsAudit(req.user!.id, 'cars_attachment.delete', 'cars_report_attachments', id, { original_name: del.rows[0].original_name }, null, del.rows[0].plant);
        return res.json({ success: true, id });
    } catch (error) {
        return respondErr(res, error);
    }
});

export default router;
