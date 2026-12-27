import type { Pool, PoolClient } from 'pg';
import { pool as defaultPool } from '../db';
import { audit, fail as adminFail } from '../access/administration';
import { cleanText, parseStrictNonNegInt, parseStrictPositiveInt, validateIsoDateString } from './validation';
import { normalizePlacementPlantFilter, normalizePlantFilter } from './masters';
import { ensurePhase3Bootstrap } from './phase3Bootstrap';

function fail(status: number, message: string): never {
    adminFail(status, message);
    throw new Error(message);
}

export interface FlowStagePayload {
    stage_order: number;
    stage_label?: string;
    working_area_id: number;
    is_optional?: boolean;
}

export async function listFlowTemplates(query: Record<string, unknown>, db: Pick<Pool, 'query'> = defaultPool) {
    await ensurePhase3Bootstrap(db);
    const plant = normalizePlantFilter(query.plant);
    const params: unknown[] = [];
    const conds: string[] = [];
    if (plant) {
        params.push(plant);
        conds.push(`t.plant = $${params.length}`);
    }
    const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const tplRes = await db.query(
        `SELECT t.id, t.plant, t.code, t.name, t.description, t.is_default, t.is_active, t.sort_order,
                (SELECT COUNT(*)::int FROM part_variants pv WHERE pv.flow_template_id = t.id) AS linked_parts_count
         FROM process_flow_templates t
         ${whereSql}
         ORDER BY t.plant ASC, t.is_default DESC, t.sort_order ASC, t.id ASC`,
        params
    );

    const tplIds = tplRes.rows.map((r) => Number(r.id));
    const stagesByTpl = new Map<number, Array<Record<string, unknown>>>();
    const partsByTpl = new Map<number, Array<Record<string, unknown>>>();

    if (tplIds.length) {
        const [stRes, pvRes] = await Promise.all([
            db.query(
                `SELECT s.id, s.template_id, s.stage_order, s.stage_label, s.working_area_id, s.is_optional,
                        a.code AS working_area_code, a.name AS working_area_name, a.area_type, a.site_plant,
                        COALESCE(
                          (SELECT json_agg(json_build_object('id', q.id, 'code', q.code, 'name', q.name) ORDER BY q.sort_order, q.id)
                           FROM inspection_qgates q
                           WHERE q.is_active = true AND q.working_area_id = a.id),
                          '[]'::json
                        ) AS qgates
                 FROM process_flow_stages s
                 JOIN inspection_working_areas a ON a.id = s.working_area_id
                 WHERE s.template_id = ANY($1::int[])
                 ORDER BY s.stage_order ASC, s.id ASC`,
                [tplIds]
            ),
            db.query(
                `SELECT id, part_number, material_description, model, customer, plant, flow_template_id
                 FROM part_variants
                 WHERE flow_template_id = ANY($1::int[]) AND is_active = true
                 ORDER BY part_number ASC
                 LIMIT 500`,
                [tplIds]
            ),
        ]);

        for (const r of stRes.rows) {
            const list = stagesByTpl.get(Number(r.template_id)) || [];
            list.push(r);
            stagesByTpl.set(Number(r.template_id), list);
        }
        for (const p of pvRes.rows) {
            const list = partsByTpl.get(Number(p.flow_template_id)) || [];
            list.push(p);
            partsByTpl.set(Number(p.flow_template_id), list);
        }
    }

    return tplRes.rows.map((t) => ({
        ...t,
        stages: stagesByTpl.get(Number(t.id)) || [],
        linked_parts: partsByTpl.get(Number(t.id)) || [],
    }));
}

function sanitizeStages(raw: unknown): FlowStagePayload[] {
    if (!Array.isArray(raw)) fail(400, 'Daftar tahap (stages) wajib berupa array.');
    if (raw.length > 40) fail(400, 'Maksimal 40 area dalam satu template alur.');

    const seenArea = new Set<number>();
    const out: FlowStagePayload[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        const areaId = parseStrictPositiveInt(obj.working_area_id);
        const stageOrder = parseStrictPositiveInt(obj.stage_order);
        if (!areaId || !stageOrder) {
            fail(400, 'Setiap tahap wajib memiliki working_area_id dan stage_order (> 0) yang valid.');
        }
        if (seenArea.has(areaId)) {
            fail(400, 'Satu Area Kerja tidak boleh muncul lebih dari 1 kali dalam template yang sama.');
        }
        seenArea.add(areaId);
        out.push({
            stage_order: stageOrder,
            stage_label: cleanText(obj.stage_label, 120),
            working_area_id: areaId,
            is_optional: Boolean(obj.is_optional),
        });
    }
    return out;
}

export async function createFlowTemplate(
    db: PoolClient,
    actorId: number,
    raw: Record<string, unknown>
) {
    await ensurePhase3Bootstrap(db);
    const plant = normalizePlantFilter(raw.plant) || 'KIIC';
    const name = cleanText(raw.name, 150);
    if (!name) fail(400, 'Nama template alur wajib diisi.');
    const rawCode = cleanText(raw.code, 60).toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    const code = rawCode || name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 50) || `FLOW_${Date.now()}`;
    const description = cleanText(raw.description, 500);
    const isDefault = Boolean(raw.is_default);
    const isActive = raw.is_active === undefined ? true : Boolean(raw.is_active);
    const stages = sanitizeStages(raw.stages ?? []);

    if (isDefault) {
        await db.query('UPDATE process_flow_templates SET is_default = false WHERE plant = $1', [plant]);
    }

    const ins = await db.query(
        `INSERT INTO process_flow_templates (plant, code, name, description, is_default, is_active)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [plant, code, name, description, isDefault, isActive]
    );
    const tpl = ins.rows[0];

    for (const s of stages) {
        await db.query(
            `INSERT INTO process_flow_stages (template_id, stage_order, stage_label, working_area_id, is_optional)
             VALUES ($1, $2, $3, $4, $5)`,
            [tpl.id, s.stage_order, s.stage_label || '', s.working_area_id, Boolean(s.is_optional)]
        );
    }

    await audit(db, actorId, 'flow_template.create', 'process_flow_template', tpl.id, null, { ...tpl, stages }, plant);
    const all = await listFlowTemplates({ plant }, db);
    return all.find((x) => Number(x.id) === Number(tpl.id)) || tpl;
}

export async function updateFlowTemplate(
    db: PoolClient,
    actorId: number,
    idRaw: unknown,
    raw: Record<string, unknown>
) {
    await ensurePhase3Bootstrap(db);
    const id = parseStrictPositiveInt(idRaw);
    if (!id) fail(400, 'ID template alur tidak valid.');

    const exRes = await db.query('SELECT * FROM process_flow_templates WHERE id = $1 FOR UPDATE', [id]);
    const existing = exRes.rows[0];
    if (!existing) fail(404, 'Template alur tidak ditemukan.');

    const plant = normalizePlantFilter(raw.plant) || existing.plant;
    const name = raw.name !== undefined ? cleanText(raw.name, 150) : existing.name;
    if (!name) fail(400, 'Nama template alur wajib diisi.');
    const description = raw.description !== undefined ? cleanText(raw.description, 500) : existing.description;
    const isDefault = raw.is_default !== undefined ? Boolean(raw.is_default) : existing.is_default;
    const isActive = raw.is_active !== undefined ? Boolean(raw.is_active) : existing.is_active;

    if (isDefault) {
        await db.query('UPDATE process_flow_templates SET is_default = false WHERE plant = $1 AND id <> $2', [plant, id]);
    }

    const upd = await db.query(
        `UPDATE process_flow_templates
         SET plant = $1, name = $2, description = $3, is_default = $4, is_active = $5, updated_at = now()
         WHERE id = $6
         RETURNING *`,
        [plant, name, description, isDefault, isActive, id]
    );
    const updated = upd.rows[0];

    if (raw.stages !== undefined) {
        const stages = sanitizeStages(raw.stages);
        await db.query('DELETE FROM process_flow_stages WHERE template_id = $1', [id]);
        for (const s of stages) {
            await db.query(
                `INSERT INTO process_flow_stages (template_id, stage_order, stage_label, working_area_id, is_optional)
                 VALUES ($1, $2, $3, $4, $5)`,
                [id, s.stage_order, s.stage_label || '', s.working_area_id, Boolean(s.is_optional)]
            );
        }
    }

    await audit(db, actorId, 'flow_template.update', 'process_flow_template', id, existing, updated, plant);
    const all = await listFlowTemplates({ plant }, db);
    return all.find((x) => Number(x.id) === id) || updated;
}

export async function deleteFlowTemplate(db: PoolClient, actorId: number, idRaw: unknown) {
    await ensurePhase3Bootstrap(db);
    const id = parseStrictPositiveInt(idRaw);
    if (!id) fail(400, 'ID template alur tidak valid.');

    const exRes = await db.query('SELECT * FROM process_flow_templates WHERE id = $1 FOR UPDATE', [id]);
    const existing = exRes.rows[0];
    if (!existing) fail(404, 'Template alur tidak ditemukan.');

    await db.query('UPDATE part_variants SET flow_template_id = NULL WHERE flow_template_id = $1', [id]);
    await db.query('DELETE FROM process_flow_templates WHERE id = $1', [id]);
    await audit(db, actorId, 'flow_template.delete', 'process_flow_template', id, existing, null, existing.plant);
    return existing;
}

export async function assignPartsToFlowTemplate(
    db: PoolClient,
    actorId: number,
    templateIdRaw: unknown,
    raw: Record<string, unknown>
) {
    await ensurePhase3Bootstrap(db);
    const templateId = parseStrictPositiveInt(templateIdRaw);
    if (!templateId) fail(400, 'ID template alur tidak valid.');

    const tplRes = await db.query('SELECT * FROM process_flow_templates WHERE id = $1', [templateId]);
    const tpl = tplRes.rows[0];
    if (!tpl) fail(404, 'Template alur tidak ditemukan.');

    const partIdsRaw = Array.isArray(raw.part_variant_ids) ? raw.part_variant_ids : [];
    const partIds = partIdsRaw
        .map((v) => parseStrictPositiveInt(v))
        .filter((v): v is number => v !== null);
    const mode = raw.mode === 'replace' ? 'replace' : 'add';

    if (mode === 'replace') {
        await db.query('UPDATE part_variants SET flow_template_id = NULL WHERE flow_template_id = $1', [templateId]);
    }
    let updatedCount = 0;
    if (partIds.length) {
        const res = await db.query(
            `UPDATE part_variants
             SET flow_template_id = $1, updated_at = now()
             WHERE id = ANY($2::int[])
             RETURNING id`,
            [templateId, partIds]
        );
        updatedCount = res.rowCount || 0;
    }

    await audit(
        db,
        actorId,
        'flow_template.assign_parts',
        'process_flow_template',
        templateId,
        null,
        { mode, part_count: updatedCount },
        tpl.plant
    );
    return { template_id: templateId, updated_count: updatedCount };
}

/* ─── NG Type Default Origin Area Mapping (per Plant) ─── */

export async function listNgOriginDefaults(query: Record<string, unknown>, db: Pick<Pool, 'query'> = defaultPool) {
    await ensurePhase3Bootstrap(db);
    const plant = normalizePlantFilter(query.plant) || 'KIIC';
    const res = await db.query(
        `SELECT nt.id AS ng_type_id,
                nt.code AS ng_type_code,
                nt.name AS ng_type_name,
                nt.ng_group,
                d.origin_area_id,
                a.name AS origin_area_name,
                a.code AS origin_area_code
         FROM ng_types nt
         LEFT JOIN ng_type_origin_defaults d
           ON d.ng_type_id = nt.id AND d.plant = $1
         LEFT JOIN inspection_working_areas a
           ON a.id = d.origin_area_id
         WHERE nt.is_active = true
           AND (nt.plant = 'ALL' OR nt.plant = $1)
         ORDER BY nt.ng_group ASC, nt.sort_order ASC, lower(nt.name) ASC`,
        [plant]
    );
    return { plant, items: res.rows };
}

export async function saveNgOriginDefaults(
    db: PoolClient,
    actorId: number,
    raw: Record<string, unknown>
) {
    await ensurePhase3Bootstrap(db);
    const plant = normalizePlantFilter(raw.plant) || 'KIIC';
    const mappings = Array.isArray(raw.mappings) ? raw.mappings : [];
    if (!mappings.length) fail(400, 'Minimal 1 pemetaan Jenis NG wajib dikirim.');

    let saved = 0;
    for (const item of mappings) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const ngTypeId = parseStrictPositiveInt(rec.ng_type_id);
        if (!ngTypeId) continue;
        const originAreaId =
            rec.origin_area_id === null || rec.origin_area_id === '' || rec.origin_area_id === undefined
                ? null
                : parseStrictPositiveInt(rec.origin_area_id);
        if (originAreaId === null) {
            await db.query(
                'DELETE FROM ng_type_origin_defaults WHERE ng_type_id = $1 AND plant = $2',
                [ngTypeId, plant]
            );
        } else {
            await db.query(
                `INSERT INTO ng_type_origin_defaults (ng_type_id, plant, origin_area_id, updated_at)
                 VALUES ($1, $2, $3, now())
                 ON CONFLICT (ng_type_id, plant)
                 DO UPDATE SET origin_area_id = EXCLUDED.origin_area_id, updated_at = now()`,
                [ngTypeId, plant, originAreaId]
            );
        }
        saved += 1;
    }

    await audit(db, actorId, 'ng_origin_defaults.update', 'ng_type_origin_defaults', null, null, { plant, saved }, plant);
    return { plant, saved };
}

/* ─── Customer Delivery & Claim Logs (for Customer PPM) ─── */

export async function listCustomerDeliveryLogs(
    query: Record<string, unknown>,
    db: Pick<Pool, 'query'> = defaultPool
) {
    await ensurePhase3Bootstrap(db);
    const conds: string[] = [];
    const params: unknown[] = [];

    const plant = normalizePlacementPlantFilter(query.plant);
    if (plant) {
        params.push(plant);
        conds.push(`plant = $${params.length}`);
    }
    const from = typeof query.from === 'string' && query.from.trim() ? validateIsoDateString(query.from.trim()) : null;
    if (from) {
        params.push(from);
        conds.push(`delivery_date >= $${params.length}::date`);
    }
    const to = typeof query.to === 'string' && query.to.trim() ? validateIsoDateString(query.to.trim()) : null;
    if (to) {
        params.push(to);
        conds.push(`delivery_date <= $${params.length}::date`);
    }
    const q = cleanText(query.q, 100);
    if (q) {
        params.push(`%${q}%`);
        const idx = params.length;
        conds.push(`(customer ILIKE $${idx} OR part_number ILIKE $${idx} OR do_number ILIKE $${idx})`);
    }

    const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const res = await db.query(
        `SELECT id, plant, to_char(delivery_date, 'YYYY-MM-DD') AS delivery_date,
                customer, part_variant_id, part_number, part_name,
                qty_delivery, qty_claim, do_number, notes,
                created_by, created_by_name, created_at
         FROM customer_delivery_logs
         ${whereSql}
         ORDER BY delivery_date DESC, id DESC
         LIMIT 200`,
        params
    );
    return res.rows;
}

export async function createCustomerDeliveryLog(
    db: PoolClient,
    actor: { id: number; name?: string; username?: string; plant?: string },
    raw: Record<string, unknown>
) {
    await ensurePhase3Bootstrap(db);
    const plant =
        normalizePlacementPlantFilter(raw.plant) ||
        normalizePlacementPlantFilter(actor.plant) ||
        'KIIC';
    const rawDate = typeof raw.delivery_date === 'string' ? raw.delivery_date.trim() : '';
    const deliveryDate = rawDate
        ? validateIsoDateString(rawDate) || fail(400, 'Format tanggal delivery harus YYYY-MM-DD.')
        : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const customer = cleanText(raw.customer, 150);
    if (!customer) fail(400, 'Nama Customer wajib diisi.');

    const qtyDelivery = parseStrictNonNegInt(raw.qty_delivery);
    if (qtyDelivery === null) fail(400, 'Qty Delivery wajib berupa bilangan bulat >= 0.');
    const qtyClaim =
        raw.qty_claim === undefined || raw.qty_claim === null || raw.qty_claim === ''
            ? 0
            : parseStrictNonNegInt(raw.qty_claim);
    if (qtyClaim === null) fail(400, 'Qty Claim wajib berupa bilangan bulat >= 0.');
    if (qtyDelivery === 0 && qtyClaim === 0) {
        fail(400, 'Isi minimal Qty Delivery atau Qty Claim lebih dari 0.');
    }

    const partVariantId =
        raw.part_variant_id !== undefined && raw.part_variant_id !== null && String(raw.part_variant_id).trim() !== ''
            ? parseStrictPositiveInt(raw.part_variant_id)
            : null;
    let partNumber = cleanText(raw.part_number, 120);
    let partName = cleanText(raw.part_name, 200);
    if (partVariantId) {
        const pv = await db.query('SELECT part_number, material_description FROM part_variants WHERE id = $1', [partVariantId]);
        if (pv.rows[0]) {
            partNumber = String(pv.rows[0].part_number || partNumber);
            partName = String(pv.rows[0].material_description || partName);
        }
    }

    const doNumber = cleanText(raw.do_number, 80);
    const notes = cleanText(raw.notes, 500);
    const creatorName = cleanText(actor.name || actor.username, 150) || `User #${actor.id}`;

    const ins = await db.query(
        `INSERT INTO customer_delivery_logs (
            plant, delivery_date, customer, part_variant_id, part_number, part_name,
            qty_delivery, qty_claim, do_number, notes, created_by, created_by_name
         )
         VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id, plant, to_char(delivery_date, 'YYYY-MM-DD') AS delivery_date,
                   customer, part_variant_id, part_number, part_name,
                   qty_delivery, qty_claim, do_number, notes, created_by, created_by_name, created_at`,
        [
            plant,
            deliveryDate,
            customer,
            partVariantId,
            partNumber,
            partName,
            qtyDelivery,
            qtyClaim,
            doNumber,
            notes,
            actor.id,
            creatorName,
        ]
    );
    const created = ins.rows[0];
    await audit(db, actor.id, 'customer_delivery.create', 'customer_delivery_log', created.id, null, created, plant);
    return created;
}

export async function deleteCustomerDeliveryLog(
    db: PoolClient,
    actorId: number,
    idRaw: unknown
) {
    await ensurePhase3Bootstrap(db);
    const id = parseStrictPositiveInt(idRaw);
    if (!id) fail(400, 'ID log delivery tidak valid.');
    const ex = await db.query('SELECT * FROM customer_delivery_logs WHERE id = $1 FOR UPDATE', [id]);
    if (!ex.rows[0]) fail(404, 'Log delivery tidak ditemukan.');
    await db.query('DELETE FROM customer_delivery_logs WHERE id = $1', [id]);
    await audit(db, actorId, 'customer_delivery.delete', 'customer_delivery_log', id, ex.rows[0], null, ex.rows[0].plant);
    return ex.rows[0];
}
