import type { PoolClient } from 'pg';
import { pool } from '../db';
import { AccessUser } from '../access/repository';
import { audit, fail, pageParams, positiveId } from '../access/administration';
import { ensureBarcodeFolderForPart } from '../utils/barcodeFolder';
import { computeJakartaShiftAndWorkingDate } from './shiftSchedule';

export type PlantCode = 'KIIC' | 'GIIC';
export type PlacementPlant = 'KIIC' | 'GIIC' | 'CUSTOMER';

export interface WorkingAreaInput {
    code: string;
    name: string;
    area_type?: 'internal' | 'external';
    plant?: string;
    site_plant?: PlacementPlant;
    source_check_areas?: string[];
    part_scope_mode?: 'mapped' | 'all_active';
    is_active?: boolean;
    sort_order?: number;
}

export interface ShiftInput {
    code: string;
    name: string;
    start_time?: string | null;
    end_time?: string | null;
    is_active?: boolean;
    sort_order?: number;
}

export interface InspectionTypeInput {
    code: string;
    name: string;
    category?: 'initial' | 'recheck';
    is_active?: boolean;
    sort_order?: number;
}

export interface MethodInput {
    code: string;
    name: string;
    is_active?: boolean;
    sort_order?: number;
}

export interface NgTypeInput {
    code: string;
    name: string;
    ng_group?: string;
    plant?: 'ALL' | PlantCode;
    part_variant_ids?: number[];
    is_active?: boolean;
    sort_order?: number;
}

export interface QGateInput {
    code: string;
    name: string;
    plant?: PlantCode;
    working_area_id?: number | null;
    is_active?: boolean;
    sort_order?: number;
}

export interface SubpartInput {
    code: string;
    name: string;
    plant?: PlantCode;
    part_variant_ids?: number[];
    is_active?: boolean;
    sort_order?: number;
}

export interface PartVariantInput {
    part_number: string;
    check_area_code: string;
    plant?: PlantCode;
    material_description?: string;
    model?: string;
    product_type?: string;
    manufactured_by?: string;
    customer?: string;
    delivery_by?: string;
    supplier_name?: string;
    supplier_nick_name?: string;
    unique_code?: string;
    is_active?: boolean;
    sort_order?: number;
    working_area_ids?: number[];
    barcode_aliases?: string[];
    subpart_ids?: number[];
    ng_type_ids?: number[];
}

function cleanStr(value: unknown, maxLen: number): string {
    if (typeof value !== 'string') return '';
    return value.trim().slice(0, maxLen);
}

function cleanCode(value: unknown, maxLen = 50): string {
    return cleanStr(value, maxLen).toUpperCase();
}

function cleanBool(value: unknown, fallback = true): boolean {
    return typeof value === 'boolean' ? value : fallback;
}

function cleanInt(value: unknown, fallback = 0): number {
    if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value.trim());
        if (Number.isSafeInteger(parsed)) return parsed;
    }
    return fallback;
}

function cleanStringArray(value: unknown, upper = false): string[] {
    if (!Array.isArray(value)) return [];
    const items = value
        .filter((v): v is string => typeof v === 'string')
        .map((v) => (upper ? v.trim().toUpperCase() : v.trim()))
        .filter(Boolean);
    return [...new Set(items)];
}

export function normalizePlantFilter(value: unknown): PlantCode | null {
    if (typeof value !== 'string') return null;
    const upper = value.trim().toUpperCase();
    if (upper === 'KIIC' || upper === 'GIIC') return upper;
    return null;
}

export function normalizePlacementPlantFilter(value: unknown): PlacementPlant | null {
    if (typeof value !== 'string') return null;
    const upper = value.trim().toUpperCase();
    if (upper === 'KIIC' || upper === 'GIIC' || upper === 'CUSTOMER') return upper;
    return null;
}

function normalizeRequiredPlant(value: unknown, fallback: PlantCode = 'KIIC'): PlantCode {
    return normalizePlantFilter(value) || fallback;
}

function normalizeRequiredPlacementPlant(
    value: unknown,
    fallback: PlacementPlant = 'KIIC'
): PlacementPlant {
    return normalizePlacementPlantFilter(value) || fallback;
}

function normalizeNgPlant(value: unknown, fallback: 'ALL' | PlantCode = 'ALL'): 'ALL' | PlantCode {
    if (typeof value !== 'string') return fallback;
    const upper = value.trim().toUpperCase();
    if (upper === 'KIIC' || upper === 'GIIC' || upper === 'ALL') return upper;
    return fallback;
}

let cachedSimplificationSchema: { value: boolean; expiresAt: number } | null = null;
let cachedPlacementSchema: { value: boolean; expiresAt: number } | null = null;

export async function hasSimplificationSchema(db: Pick<PoolClient, 'query'>): Promise<boolean> {
    const canCache = process.env.NODE_ENV !== 'test';
    if (canCache && cachedSimplificationSchema) {
        if (cachedSimplificationSchema.value || cachedSimplificationSchema.expiresAt > Date.now()) {
            return cachedSimplificationSchema.value;
        }
    }
    const res = await db.query(
        `SELECT to_regclass(current_schema() || '.inspection_qgates') AS qg,
                to_regclass(current_schema() || '.subparts') AS sp,
                to_regclass(current_schema() || '.part_ng_types') AS pnt`
    );
    const ok = Boolean(res.rows[0]?.qg && res.rows[0]?.sp && res.rows[0]?.pnt);
    if (canCache) {
        cachedSimplificationSchema = { value: ok, expiresAt: Date.now() + 30000 };
    }
    return ok;
}

export async function hasPlacementSchema(db: Pick<PoolClient, 'query'>): Promise<boolean> {
    const canCache = process.env.NODE_ENV !== 'test';
    if (canCache && cachedPlacementSchema) {
        if (cachedPlacementSchema.value || cachedPlacementSchema.expiresAt > Date.now()) {
            return cachedPlacementSchema.value;
        }
    }
    const res = await db.query(
        `SELECT COUNT(*)::int AS cnt
         FROM pg_attribute a
         JOIN pg_class c ON c.oid = a.attrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = current_schema()
           AND NOT a.attisdropped
           AND (
             (c.relname = 'users' AND a.attname = 'customer_working_area_id')
             OR (c.relname = 'computers' AND a.attname = 'plant')
             OR (c.relname = 'scan_logs' AND a.attname = 'plant')
           )`
    );
    const ok = Number(res.rows[0]?.cnt || 0) === 3;
    if (canCache) {
        cachedPlacementSchema = { value: ok, expiresAt: Date.now() + 30000 };
    }
    return ok;
}

/* ─── Working Areas ─── */

export async function listWorkingAreas(
    queryOrDb: Record<string, unknown> | Pick<PoolClient, 'query'> = pool,
    maybeDb?: Pick<PoolClient, 'query'>
) {
    const isDb = typeof (queryOrDb as Pick<PoolClient, 'query'>)?.query === 'function';
    const db = isDb ? (queryOrDb as Pick<PoolClient, 'query'>) : maybeDb || pool;
    const query = isDb ? {} : (queryOrDb as Record<string, unknown>);
    const plant = normalizePlacementPlantFilter(query.plant);
    const hasExt = await hasSimplificationSchema(db);

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (plant) {
        params.push(plant);
        if (hasExt) {
            conditions.push(`a.site_plant = $${params.length}`);
        } else {
            conditions.push(`upper(a.plant) = $${params.length}`);
        }
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await db.query(
        `SELECT a.*,
                (SELECT count(*)::int FROM part_variant_areas pva WHERE pva.working_area_id = a.id) AS linked_parts_count
         FROM inspection_working_areas a
         ${where}
         ORDER BY a.sort_order ASC, lower(a.name) ASC, a.id ASC`,
        params
    );
    return res.rows;
}

export async function createWorkingArea(db: PoolClient, actorId: number, raw: Record<string, unknown>) {
    const code = cleanCode(raw.code, 50);
    const name = cleanStr(raw.name, 150);
    if (!code || !name) fail(400, 'Kode dan nama area kerja wajib diisi.');
    const areaType = raw.area_type === 'external' ? 'external' : 'internal';
    const plant = cleanCode(raw.plant || (areaType === 'external' ? 'CUSTOMER' : 'KIIC'), 30) || 'KIIC';
    const hasPlace = await hasPlacementSchema(db);
    const sitePlant = hasPlace
        ? normalizeRequiredPlacementPlant(
              raw.site_plant,
              areaType === 'external' ? 'CUSTOMER' : plant === 'GIIC' ? 'GIIC' : 'KIIC'
          )
        : normalizeRequiredPlant(raw.site_plant, plant === 'GIIC' ? 'GIIC' : 'KIIC');
    const checkAreas = cleanStringArray(raw.source_check_areas, true);
    const partScopeMode = raw.part_scope_mode === 'all_active' ? 'all_active' : 'mapped';
    const isActive = cleanBool(raw.is_active, true);
    const sortOrder = cleanInt(raw.sort_order, 0);
    const hasExt = await hasSimplificationSchema(db);

    const inserted = hasExt
        ? await db.query(
              `INSERT INTO inspection_working_areas(code, name, area_type, plant, site_plant, source_check_areas, part_scope_mode, is_active, sort_order)
               VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9)
               RETURNING *`,
              [code, name, areaType, plant, sitePlant, checkAreas, partScopeMode, isActive, sortOrder]
          )
        : await db.query(
              `INSERT INTO inspection_working_areas(code, name, area_type, plant, source_check_areas, part_scope_mode, is_active, sort_order)
               VALUES($1, $2, $3, $4, $5, $6, $7, $8)
               RETURNING *`,
              [code, name, areaType, plant, checkAreas, partScopeMode, isActive, sortOrder]
          );
    const area = inserted.rows[0];
    await syncWorkingAreaPartLinks(db, actorId, area.id, 'check_area', '');
    await audit(db, actorId, 'master.area.create', 'inspection_working_area', area.id, null, area, sitePlant);
    return area;
}

export async function updateWorkingArea(db: PoolClient, actorId: number, idValue: unknown, raw: Record<string, unknown>) {
    const id = positiveId(idValue);
    const existing = await db.query('SELECT * FROM inspection_working_areas WHERE id=$1', [id]);
    if (!existing.rowCount) fail(404, 'Area kerja tidak ditemukan.');
    const before = existing.rows[0];

    const code = raw.code !== undefined ? cleanCode(raw.code, 50) : before.code;
    const name = raw.name !== undefined ? cleanStr(raw.name, 150) : before.name;
    if (!code || !name) fail(400, 'Kode dan nama area kerja wajib diisi.');
    const areaType = raw.area_type !== undefined ? (raw.area_type === 'external' ? 'external' : 'internal') : before.area_type;
    const plant = raw.plant !== undefined ? cleanCode(raw.plant, 30) || before.plant : before.plant;
    const hasExt = await hasSimplificationSchema(db);
    const hasPlace = await hasPlacementSchema(db);
    const sitePlant =
        raw.site_plant !== undefined
            ? hasPlace
                ? normalizeRequiredPlacementPlant(raw.site_plant, (before.site_plant as PlacementPlant) || 'KIIC')
                : normalizeRequiredPlant(raw.site_plant, before.site_plant === 'GIIC' ? 'GIIC' : 'KIIC')
            : areaType === 'external' && hasPlace
              ? 'CUSTOMER'
              : plant === 'GIIC'
                ? 'GIIC'
                : plant === 'KIIC'
                  ? 'KIIC'
                  : before.site_plant || 'KIIC';
    const checkAreas = raw.source_check_areas !== undefined ? cleanStringArray(raw.source_check_areas, true) : before.source_check_areas;
    const partScopeMode = raw.part_scope_mode !== undefined ? (raw.part_scope_mode === 'all_active' ? 'all_active' : 'mapped') : before.part_scope_mode;
    const isActive = raw.is_active !== undefined ? cleanBool(raw.is_active, before.is_active) : before.is_active;
    const sortOrder = raw.sort_order !== undefined ? cleanInt(raw.sort_order, before.sort_order) : before.sort_order;

    const updated = hasExt
        ? await db.query(
              `UPDATE inspection_working_areas
               SET code=$1, name=$2, area_type=$3, plant=$4, site_plant=$5, source_check_areas=$6, part_scope_mode=$7, is_active=$8, sort_order=$9, updated_at=now()
               WHERE id=$10
               RETURNING *`,
              [code, name, areaType, plant, sitePlant, checkAreas, partScopeMode, isActive, sortOrder, id]
          )
        : await db.query(
              `UPDATE inspection_working_areas
               SET code=$1, name=$2, area_type=$3, plant=$4, source_check_areas=$5, part_scope_mode=$6, is_active=$7, sort_order=$8, updated_at=now()
               WHERE id=$9
               RETURNING *`,
              [code, name, areaType, plant, checkAreas, partScopeMode, isActive, sortOrder, id]
          );
    const after = updated.rows[0];

    if (before.name !== after.name) {
        await db.query(
            `UPDATE role_area_scopes SET area_reference=$1 WHERE working_area_id=$2 OR lower(area_reference)=lower($3)`,
            [after.name, id, before.name]
        );
    }

    await audit(db, actorId, 'master.area.update', 'inspection_working_area', id, before, after, sitePlant);
    return after;
}

export async function syncWorkingAreaPartLinks(
    db: PoolClient,
    actorId: number,
    areaIdValue: unknown,
    mode: 'check_area' | 'supplier' | 'customer' = 'check_area',
    keyword = ''
) {
    const areaId = positiveId(areaIdValue);
    const areaRes = await db.query('SELECT * FROM inspection_working_areas WHERE id=$1', [areaId]);
    if (!areaRes.rowCount) fail(404, 'Area kerja tidak ditemukan.');
    const area = areaRes.rows[0];

    let linkedCount = 0;
    if (mode === 'check_area') {
        const codes: string[] = Array.isArray(area.source_check_areas) ? area.source_check_areas : [];
        if (codes.length) {
            const res = await db.query(
                `INSERT INTO part_variant_areas(part_variant_id, working_area_id)
                 SELECT id, $1 FROM part_variants WHERE upper(check_area_code) = ANY($2::text[])
                 ON CONFLICT DO NOTHING`,
                [areaId, codes.map((c) => c.toUpperCase())]
            );
            linkedCount = res.rowCount || 0;
        }
    } else if (mode === 'supplier' || mode === 'customer') {
        const term = cleanStr(keyword, 150) || cleanStr(area.name.replace(/^PT\.\s*/i, ''), 150);
        if (!term) fail(400, 'Kata kunci pencocokan wajib diisi.');
        const col = mode === 'supplier' ? 'supplier_name' : 'customer';
        const res = await db.query(
            `INSERT INTO part_variant_areas(part_variant_id, working_area_id)
             SELECT id, $1 FROM part_variants WHERE ${col} ILIKE $2 OR manufactured_by ILIKE $2
             ON CONFLICT DO NOTHING`,
            [areaId, `%${term}%`]
        );
        linkedCount = res.rowCount || 0;
    }

    const areaSitePlant = area.site_plant || (area.plant === 'GIIC' ? 'GIIC' : 'KIIC');
    await audit(
        db,
        actorId,
        'master.area.sync_parts',
        'inspection_working_area',
        areaId,
        null,
        {
            mode,
            keyword,
            linked_count: linkedCount,
            plant: areaSitePlant,
        },
        areaSitePlant
    );
    return { area_id: areaId, linked_count: linkedCount };
}

export async function listWorkingAreaParts(
    areaIdValue: unknown,
    query: Record<string, unknown>,
    db: Pick<PoolClient, 'query'> = pool
) {
    const areaId = positiveId(areaIdValue);
    const areaRes = await db.query('SELECT * FROM inspection_working_areas WHERE id = $1', [areaId]);
    if (!areaRes.rowCount) fail(404, 'Area kerja tidak ditemukan.');

    const { page, limit, offset } = pageParams(query);
    const search = cleanStr(query.search, 120);
    const conditions: string[] = ['pva.working_area_id = $1'];
    const params: unknown[] = [areaId];
    if (search) {
        params.push(`%${search}%`);
        conditions.push(
            `(p.part_number ILIKE $${params.length} OR p.material_description ILIKE $${params.length} OR p.model ILIKE $${params.length} OR p.customer ILIKE $${params.length})`
        );
    }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const countRes = await db.query(
        `SELECT count(*)::int AS total
         FROM part_variant_areas pva
         JOIN part_variants p ON p.id = pva.part_variant_id
         ${where}`,
        params
    );
    const listRes = await db.query(
        `SELECT p.id, p.part_number, p.check_area_code, p.material_description, p.model, p.customer, p.plant, p.is_active
         FROM part_variant_areas pva
         JOIN part_variants p ON p.id = pva.part_variant_id
         ${where}
         ORDER BY lower(p.part_number) ASC, p.id ASC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
    );
    return {
        area: areaRes.rows[0],
        items: listRes.rows,
        page,
        limit,
        total: countRes.rows[0].total,
    };
}

export async function mutateWorkingAreaPartLinks(
    db: PoolClient,
    actorId: number,
    areaIdValue: unknown,
    raw: Record<string, unknown>
) {
    const areaId = positiveId(areaIdValue);
    const areaRes = await db.query('SELECT * FROM inspection_working_areas WHERE id = $1', [areaId]);
    if (!areaRes.rowCount) fail(404, 'Area kerja tidak ditemukan.');
    const area = areaRes.rows[0];

    const addIds = Array.isArray(raw.add_part_ids)
        ? [...new Set(raw.add_part_ids.map((v) => positiveId(v)))]
        : [];
    const removeIds = Array.isArray(raw.remove_part_ids)
        ? [...new Set(raw.remove_part_ids.map((v) => positiveId(v)))]
        : [];

    if (!addIds.length && !removeIds.length) {
        fail(400, 'Pilih minimal 1 part untuk ditautkan atau dilepas.');
    }

    if (addIds.length) {
        const valid = await db.query('SELECT id FROM part_variants WHERE id = ANY($1::int[])', [addIds]);
        if (valid.rowCount !== addIds.length) fail(400, 'Salah satu Part tidak ditemukan.');
    }

    let addedCount = 0;
    for (const partId of addIds) {
        const ins = await db.query(
            'INSERT INTO part_variant_areas(part_variant_id, working_area_id) VALUES($1, $2) ON CONFLICT DO NOTHING',
            [partId, areaId]
        );
        addedCount += ins.rowCount || 0;
    }

    let removedCount = 0;
    if (removeIds.length) {
        const del = await db.query(
            'DELETE FROM part_variant_areas WHERE working_area_id = $1 AND part_variant_id = ANY($2::int[])',
            [areaId, removeIds]
        );
        removedCount = del.rowCount || 0;
    }

    const totalRes = await db.query(
        'SELECT count(*)::int AS cnt FROM part_variant_areas WHERE working_area_id = $1',
        [areaId]
    );
    const linkedPartsCount = Number(totalRes.rows[0]?.cnt || 0);
    const areaSitePlant = area.site_plant || (area.plant === 'GIIC' ? 'GIIC' : 'KIIC');
    await audit(
        db,
        actorId,
        'master.area.parts_update',
        'inspection_working_area',
        areaId,
        null,
        {
            add_part_ids: addIds,
            remove_part_ids: removeIds,
            added_count: addedCount,
            removed_count: removedCount,
            linked_parts_count: linkedPartsCount,
        },
        areaSitePlant
    );

    return {
        area_id: areaId,
        added_count: addedCount,
        removed_count: removedCount,
        linked_parts_count: linkedPartsCount,
    };
}

export async function lookupMasterByCode(
    query: Record<string, unknown>,
    db: Pick<PoolClient, 'query'> = pool
) {
    const code = cleanStr(query.code, 200);
    if (!code) fail(400, 'Kode barcode atau QR wajib diisi.');
    const kind = cleanStr(query.kind, 30).toLowerCase() || 'part';
    const plant = normalizePlantFilter(query.plant);
    const hasExt = await hasSimplificationSchema(db);

    if (kind === 'part') {
        const params: unknown[] = [code];
        const plantFilter = plant && hasExt ? (params.push(plant), ` AND p.plant = $${params.length}`) : '';
        const exactRes = await db.query(
            `SELECT p.id, p.part_number, p.check_area_code, p.material_description, p.model, p.customer,
                    ${hasExt ? 'p.plant,' : "'KIIC'::text AS plant,"} p.is_active
             FROM part_variants p
             WHERE (
                lower(p.part_number) = lower($1)
                OR lower(p.unique_code) = lower($1)
                OR EXISTS (
                    SELECT 1 FROM part_barcode_aliases ba
                    WHERE ba.part_variant_id = p.id AND ba.is_active AND lower(ba.barcode_value) = lower($1)
                )
             )${plantFilter}
             ORDER BY p.is_active DESC, lower(p.part_number) ASC, p.id ASC
             LIMIT 20`,
            params
        );
        if (exactRes.rowCount) {
            return { kind, code, match_type: exactRes.rowCount === 1 ? 'exact' : 'multiple', items: exactRes.rows };
        }
        const likeParams: unknown[] = [`%${code}%`];
        const likePlantFilter = plant && hasExt ? (likeParams.push(plant), ` AND p.plant = $${likeParams.length}`) : '';
        const partialRes = await db.query(
            `SELECT p.id, p.part_number, p.check_area_code, p.material_description, p.model, p.customer,
                    ${hasExt ? 'p.plant,' : "'KIIC'::text AS plant,"} p.is_active
             FROM part_variants p
             WHERE (p.part_number ILIKE $1 OR p.material_description ILIKE $1 OR p.unique_code ILIKE $1)${likePlantFilter}
             ORDER BY p.is_active DESC, lower(p.part_number) ASC, p.id ASC
             LIMIT 20`,
            likeParams
        );
        return {
            kind,
            code,
            match_type: partialRes.rowCount === 0 ? 'none' : partialRes.rowCount === 1 ? 'exact' : 'multiple',
            items: partialRes.rows,
        };
    }

    if (kind === 'subpart') {
        if (!hasExt) return { kind, code, match_type: 'none', items: [] };
        const params: unknown[] = [code];
        const plantFilter = plant ? (params.push(plant), ` AND s.plant = $${params.length}`) : '';
        const res = await db.query(
            `SELECT s.id, s.code, s.name, s.plant, s.is_active
             FROM subparts s
             WHERE (lower(s.code) = lower($1) OR lower(s.name) = lower($1))${plantFilter}
             ORDER BY s.is_active DESC, s.id ASC
             LIMIT 20`,
            params
        );
        return {
            kind,
            code,
            match_type: res.rowCount === 0 ? 'none' : res.rowCount === 1 ? 'exact' : 'multiple',
            items: res.rows,
        };
    }

    if (kind === 'ng_type') {
        const params: unknown[] = [code];
        const plantFilter = plant && hasExt ? (params.push(plant), ` AND (nt.plant = $${params.length} OR nt.plant = 'ALL')`) : '';
        const res = await db.query(
            `SELECT nt.id, nt.code, nt.name, nt.ng_group, ${hasExt ? 'nt.plant,' : "'ALL'::text AS plant,"} nt.is_active
             FROM ng_types nt
             WHERE (lower(nt.code) = lower($1) OR lower(nt.name) = lower($1))${plantFilter}
             ORDER BY nt.is_active DESC, nt.id ASC
             LIMIT 20`,
            params
        );
        return {
            kind,
            code,
            match_type: res.rowCount === 0 ? 'none' : res.rowCount === 1 ? 'exact' : 'multiple',
            items: res.rows,
        };
    }

    if (kind === 'area') {
        const res = await db.query(
            `SELECT a.id, a.code, a.name, a.area_type, a.plant, ${hasExt ? 'a.site_plant,' : 'a.plant AS site_plant,'} a.is_active
             FROM inspection_working_areas a
             WHERE lower(a.code) = lower($1) OR lower(a.name) = lower($1)
             ORDER BY a.is_active DESC, a.id ASC
             LIMIT 20`,
            [code]
        );
        return {
            kind,
            code,
            match_type: res.rowCount === 0 ? 'none' : res.rowCount === 1 ? 'exact' : 'multiple',
            items: res.rows,
        };
    }

    fail(400, 'Jenis lookup tidak dikenal.');
}

/* ─── Shifts ─── */

export async function listShifts(db: Pick<PoolClient, 'query'> = pool) {
    return (await db.query('SELECT * FROM inspection_shifts ORDER BY sort_order ASC, lower(name) ASC, id ASC')).rows;
}

export async function createShift(db: PoolClient, actorId: number, raw: Record<string, unknown>) {
    const code = cleanCode(raw.code, 50);
    const name = cleanStr(raw.name, 100);
    if (!code || !name) fail(400, 'Kode dan nama shift wajib diisi.');
    const startTime = cleanStr(raw.start_time, 10) || null;
    const endTime = cleanStr(raw.end_time, 10) || null;
    const isActive = cleanBool(raw.is_active, true);
    const sortOrder = cleanInt(raw.sort_order, 0);
    const inserted = await db.query(
        'INSERT INTO inspection_shifts(code, name, start_time, end_time, is_active, sort_order) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
        [code, name, startTime, endTime, isActive, sortOrder]
    );
    await audit(db, actorId, 'master.shift.create', 'inspection_shift', inserted.rows[0].id, null, inserted.rows[0]);
    return inserted.rows[0];
}

export async function updateShift(db: PoolClient, actorId: number, idValue: unknown, raw: Record<string, unknown>) {
    const id = positiveId(idValue);
    const existing = await db.query('SELECT * FROM inspection_shifts WHERE id=$1', [id]);
    if (!existing.rowCount) fail(404, 'Shift tidak ditemukan.');
    const before = existing.rows[0];
    const code = raw.code !== undefined ? cleanCode(raw.code, 50) : before.code;
    const name = raw.name !== undefined ? cleanStr(raw.name, 100) : before.name;
    if (!code || !name) fail(400, 'Kode dan nama shift wajib diisi.');
    const startTime = raw.start_time !== undefined ? (cleanStr(raw.start_time, 10) || null) : before.start_time;
    const endTime = raw.end_time !== undefined ? (cleanStr(raw.end_time, 10) || null) : before.end_time;
    const isActive = raw.is_active !== undefined ? cleanBool(raw.is_active, before.is_active) : before.is_active;
    const sortOrder = raw.sort_order !== undefined ? cleanInt(raw.sort_order, before.sort_order) : before.sort_order;
    const updated = await db.query(
        'UPDATE inspection_shifts SET code=$1, name=$2, start_time=$3, end_time=$4, is_active=$5, sort_order=$6, updated_at=now() WHERE id=$7 RETURNING *',
        [code, name, startTime, endTime, isActive, sortOrder, id]
    );
    await audit(db, actorId, 'master.shift.update', 'inspection_shift', id, before, updated.rows[0]);
    return updated.rows[0];
}

/* ─── Inspection Types ─── */

export async function listInspectionTypes(db: Pick<PoolClient, 'query'> = pool) {
    return (await db.query('SELECT * FROM inspection_types ORDER BY sort_order ASC, lower(name) ASC, id ASC')).rows;
}

export async function createInspectionType(db: PoolClient, actorId: number, raw: Record<string, unknown>) {
    const code = cleanCode(raw.code, 50);
    const name = cleanStr(raw.name, 150);
    if (!code || !name) fail(400, 'Kode dan nama jenis inspeksi wajib diisi.');
    const category = raw.category === 'recheck' ? 'recheck' : 'initial';
    const isActive = cleanBool(raw.is_active, true);
    const sortOrder = cleanInt(raw.sort_order, 0);
    const inserted = await db.query(
        'INSERT INTO inspection_types(code, name, category, is_active, sort_order) VALUES($1,$2,$3,$4,$5) RETURNING *',
        [code, name, category, isActive, sortOrder]
    );
    await audit(db, actorId, 'master.type.create', 'inspection_type', inserted.rows[0].id, null, inserted.rows[0]);
    return inserted.rows[0];
}

export async function updateInspectionType(db: PoolClient, actorId: number, idValue: unknown, raw: Record<string, unknown>) {
    const id = positiveId(idValue);
    const existing = await db.query('SELECT * FROM inspection_types WHERE id=$1', [id]);
    if (!existing.rowCount) fail(404, 'Jenis inspeksi tidak ditemukan.');
    const before = existing.rows[0];
    const code = raw.code !== undefined ? cleanCode(raw.code, 50) : before.code;
    const name = raw.name !== undefined ? cleanStr(raw.name, 150) : before.name;
    if (!code || !name) fail(400, 'Kode dan nama jenis inspeksi wajib diisi.');
    const category = raw.category !== undefined ? (raw.category === 'recheck' ? 'recheck' : 'initial') : before.category;
    const isActive = raw.is_active !== undefined ? cleanBool(raw.is_active, before.is_active) : before.is_active;
    const sortOrder = raw.sort_order !== undefined ? cleanInt(raw.sort_order, before.sort_order) : before.sort_order;
    const updated = await db.query(
        'UPDATE inspection_types SET code=$1, name=$2, category=$3, is_active=$4, sort_order=$5, updated_at=now() WHERE id=$6 RETURNING *',
        [code, name, category, isActive, sortOrder, id]
    );
    await audit(db, actorId, 'master.type.update', 'inspection_type', id, before, updated.rows[0]);
    return updated.rows[0];
}

/* ─── Inspection Methods ─── */

export async function listMethods(db: Pick<PoolClient, 'query'> = pool) {
    return (await db.query('SELECT * FROM inspection_methods ORDER BY sort_order ASC, lower(name) ASC, id ASC')).rows;
}

export async function createMethod(db: PoolClient, actorId: number, raw: Record<string, unknown>) {
    const code = cleanCode(raw.code, 50);
    const name = cleanStr(raw.name, 100);
    if (!code || !name) fail(400, 'Kode dan nama cara pemeriksaan wajib diisi.');
    const isActive = cleanBool(raw.is_active, true);
    const sortOrder = cleanInt(raw.sort_order, 0);
    const inserted = await db.query(
        'INSERT INTO inspection_methods(code, name, is_active, sort_order) VALUES($1,$2,$3,$4) RETURNING *',
        [code, name, isActive, sortOrder]
    );
    await audit(db, actorId, 'master.method.create', 'inspection_method', inserted.rows[0].id, null, inserted.rows[0]);
    return inserted.rows[0];
}

export async function updateMethod(db: PoolClient, actorId: number, idValue: unknown, raw: Record<string, unknown>) {
    const id = positiveId(idValue);
    const existing = await db.query('SELECT * FROM inspection_methods WHERE id=$1', [id]);
    if (!existing.rowCount) fail(404, 'Metode pemeriksaan tidak ditemukan.');
    const before = existing.rows[0];
    const code = raw.code !== undefined ? cleanCode(raw.code, 50) : before.code;
    const name = raw.name !== undefined ? cleanStr(raw.name, 100) : before.name;
    if (!code || !name) fail(400, 'Kode dan nama cara pemeriksaan wajib diisi.');
    const isActive = raw.is_active !== undefined ? cleanBool(raw.is_active, before.is_active) : before.is_active;
    const sortOrder = raw.sort_order !== undefined ? cleanInt(raw.sort_order, before.sort_order) : before.sort_order;
    const updated = await db.query(
        'UPDATE inspection_methods SET code=$1, name=$2, is_active=$3, sort_order=$4, updated_at=now() WHERE id=$5 RETURNING *',
        [code, name, isActive, sortOrder, id]
    );
    await audit(db, actorId, 'master.method.update', 'inspection_method', id, before, updated.rows[0]);
    return updated.rows[0];
}

/* ─── QGate Master ─── */

export async function listQGates(query: Record<string, unknown> = {}, db: Pick<PoolClient, 'query'> = pool) {
    if (!(await hasSimplificationSchema(db))) return [];
    const plant = normalizePlantFilter(query.plant);
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (plant) {
        params.push(plant);
        conditions.push(`q.plant = $${params.length}`);
    }
    if (query.active === 'true') conditions.push('q.is_active = true');
    if (query.active === 'false') conditions.push('q.is_active = false');
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await db.query(
        `SELECT q.*, wa.name AS working_area_name
         FROM inspection_qgates q
         LEFT JOIN inspection_working_areas wa ON wa.id = q.working_area_id
         ${where}
         ORDER BY q.plant ASC, q.sort_order ASC, lower(q.name) ASC, q.id ASC`,
        params
    );
    return res.rows;
}

export async function createQGate(db: PoolClient, actorId: number, raw: Record<string, unknown>) {
    const name = cleanStr(raw.name, 100);
    if (!name) fail(400, 'Nama QGate wajib diisi.');
    const autoCode = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50);
    const code = cleanCode(raw.code, 50) || autoCode;
    if (!code) fail(400, 'Kode QGate wajib diisi.');
    const plant = normalizeRequiredPlant(raw.plant, 'KIIC');
    const workingAreaId = raw.working_area_id ? positiveId(raw.working_area_id) : null;
    if (workingAreaId) {
        const waCheck = await db.query('SELECT id FROM inspection_working_areas WHERE id=$1', [workingAreaId]);
        if (!waCheck.rowCount) fail(400, 'Area kerja untuk QGate tidak ditemukan.');
    }
    const isActive = cleanBool(raw.is_active, true);
    const sortOrder = cleanInt(raw.sort_order, 0);

    const inserted = await db.query(
        `INSERT INTO inspection_qgates(code, name, plant, working_area_id, is_active, sort_order)
         VALUES($1, $2, $3, $4, $5, $6) RETURNING *`,
        [code, name, plant, workingAreaId, isActive, sortOrder]
    );
    await audit(db, actorId, 'master.qgate.create', 'inspection_qgate', inserted.rows[0].id, null, inserted.rows[0], plant);
    return inserted.rows[0];
}

export async function updateQGate(db: PoolClient, actorId: number, idValue: unknown, raw: Record<string, unknown>) {
    const id = positiveId(idValue);
    const existing = await db.query('SELECT * FROM inspection_qgates WHERE id=$1', [id]);
    if (!existing.rowCount) fail(404, 'QGate tidak ditemukan.');
    const before = existing.rows[0];
    const code = raw.code !== undefined ? cleanCode(raw.code, 50) : before.code;
    const name = raw.name !== undefined ? cleanStr(raw.name, 100) : before.name;
    if (!code || !name) fail(400, 'Kode dan nama QGate wajib diisi.');
    const plant = raw.plant !== undefined ? normalizeRequiredPlant(raw.plant, before.plant) : before.plant;
    const workingAreaId =
        raw.working_area_id === null || raw.working_area_id === ''
            ? null
            : raw.working_area_id !== undefined
              ? positiveId(raw.working_area_id)
              : before.working_area_id;
    if (workingAreaId) {
        const waCheck = await db.query('SELECT id FROM inspection_working_areas WHERE id=$1', [workingAreaId]);
        if (!waCheck.rowCount) fail(400, 'Area kerja untuk QGate tidak ditemukan.');
    }
    const isActive = raw.is_active !== undefined ? cleanBool(raw.is_active, before.is_active) : before.is_active;
    const sortOrder = raw.sort_order !== undefined ? cleanInt(raw.sort_order, before.sort_order) : before.sort_order;

    const updated = await db.query(
        `UPDATE inspection_qgates
         SET code=$1, name=$2, plant=$3, working_area_id=$4, is_active=$5, sort_order=$6, updated_at=now()
         WHERE id=$7 RETURNING *`,
        [code, name, plant, workingAreaId, isActive, sortOrder, id]
    );
    await audit(db, actorId, 'master.qgate.update', 'inspection_qgate', id, before, updated.rows[0], plant);
    return updated.rows[0];
}

/* ─── Subparts (Many-to-Many with Part Variants) ─── */

export async function listSubparts(query: Record<string, unknown>, db: Pick<PoolClient, 'query'> = pool) {
    if (!(await hasSimplificationSchema(db))) {
        return { items: [], page: 1, limit: 20, total: 0 };
    }
    const { page, limit, offset } = pageParams(query);
    const search = cleanStr(query.search, 120);
    const plant = normalizePlantFilter(query.plant);
    const partVariantId = query.part_variant_id ? positiveId(query.part_variant_id) : null;
    const active = query.active === 'true' ? true : query.active === 'false' ? false : null;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (search) {
        params.push(`%${search}%`);
        conditions.push(`(s.name ILIKE $${params.length} OR s.code ILIKE $${params.length})`);
    }
    if (plant) {
        params.push(plant);
        conditions.push(`s.plant = $${params.length}`);
    }
    if (partVariantId !== null) {
        params.push(partVariantId);
        conditions.push(
            `EXISTS (SELECT 1 FROM part_variant_subparts pvs WHERE pvs.subpart_id = s.id AND pvs.part_variant_id = $${params.length})`
        );
    }
    if (active !== null) {
        params.push(active);
        conditions.push(`s.is_active = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query(`SELECT count(*)::int AS total FROM subparts s ${where}`, params);
    const listRes = await db.query(
        `SELECT s.*,
                COALESCE((SELECT json_agg(json_build_object('id', p.id, 'part_number', p.part_number, 'check_area_code', p.check_area_code, 'material_description', p.material_description, 'model', p.model, 'plant', p.plant) ORDER BY lower(p.part_number), p.id)
                          FROM part_variant_subparts pvs JOIN part_variants p ON p.id = pvs.part_variant_id
                          WHERE pvs.subpart_id = s.id), '[]') AS parts,
                COALESCE((SELECT json_agg(pvs.part_variant_id ORDER BY pvs.part_variant_id)
                          FROM part_variant_subparts pvs WHERE pvs.subpart_id = s.id), '[]') AS part_variant_ids
         FROM subparts s
         ${where}
         ORDER BY s.sort_order ASC, lower(s.name) ASC, s.id ASC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
    );
    return { items: listRes.rows, page, limit, total: countRes.rows[0].total };
}

async function syncSubpartPartLinks(db: PoolClient, subpartId: number, rawIds: unknown) {
    if (!Array.isArray(rawIds)) return;
    const ids = [...new Set(rawIds.map((v) => positiveId(v)))];
    if (ids.length) {
        const valid = await db.query('SELECT id FROM part_variants WHERE id = ANY($1::int[])', [ids]);
        if (valid.rowCount !== ids.length) fail(400, 'Salah satu Part tidak ditemukan.');
    }
    await db.query('DELETE FROM part_variant_subparts WHERE subpart_id = $1', [subpartId]);
    for (let i = 0; i < ids.length; i++) {
        await db.query(
            'INSERT INTO part_variant_subparts(part_variant_id, subpart_id, sort_order) VALUES($1, $2, $3) ON CONFLICT DO NOTHING',
            [ids[i], subpartId, i]
        );
    }
}

export async function createSubpart(db: PoolClient, actorId: number, raw: Record<string, unknown>) {
    const name = cleanStr(raw.name, 150);
    if (!name) fail(400, 'Nama subpart wajib diisi.');
    const autoCode = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
    const code = cleanCode(raw.code, 80) || autoCode;
    if (!code) fail(400, 'Kode subpart wajib diisi.');
    const plant = normalizeRequiredPlant(raw.plant, 'KIIC');
    const isActive = cleanBool(raw.is_active, true);
    const sortOrder = cleanInt(raw.sort_order, 0);

    const inserted = await db.query(
        'INSERT INTO subparts(code, name, plant, is_active, sort_order) VALUES($1,$2,$3,$4,$5) RETURNING id',
        [code, name, plant, isActive, sortOrder]
    );
    const subpartId = inserted.rows[0].id as number;
    await syncSubpartPartLinks(db, subpartId, raw.part_variant_ids);
    const detail = (await listSubparts({ search: code, plant, limit: 100 }, db)).items.find((x: { id: number }) => x.id === subpartId)
        || (await db.query('SELECT * FROM subparts WHERE id = $1', [subpartId])).rows[0];
    await audit(db, actorId, 'master.subpart.create', 'subpart', subpartId, null, detail, plant);
    return detail;
}

export async function updateSubpart(db: PoolClient, actorId: number, idValue: unknown, raw: Record<string, unknown>) {
    const id = positiveId(idValue);
    const existing = await db.query('SELECT * FROM subparts WHERE id=$1', [id]);
    if (!existing.rowCount) fail(404, 'Subpart tidak ditemukan.');
    const before = existing.rows[0];

    const code = raw.code !== undefined ? cleanCode(raw.code, 80) : before.code;
    const name = raw.name !== undefined ? cleanStr(raw.name, 150) : before.name;
    if (!code || !name) fail(400, 'Kode dan nama subpart wajib diisi.');
    const plant = raw.plant !== undefined ? normalizeRequiredPlant(raw.plant, before.plant) : before.plant;
    const isActive = raw.is_active !== undefined ? cleanBool(raw.is_active, before.is_active) : before.is_active;
    const sortOrder = raw.sort_order !== undefined ? cleanInt(raw.sort_order, before.sort_order) : before.sort_order;

    await db.query(
        'UPDATE subparts SET code=$1, name=$2, plant=$3, is_active=$4, sort_order=$5, updated_at=now() WHERE id=$6',
        [code, name, plant, isActive, sortOrder, id]
    );
    await syncSubpartPartLinks(db, id, raw.part_variant_ids);
    const detail = (await listSubparts({ search: code, plant, limit: 100 }, db)).items.find((x: { id: number }) => x.id === id)
        || (await db.query('SELECT * FROM subparts WHERE id = $1', [id])).rows[0];
    await audit(db, actorId, 'master.subpart.update', 'subpart', id, before, detail, plant);
    return detail;
}

/* ─── NG Types ─── */

export async function listNgTypes(query: Record<string, unknown>, db: Pick<PoolClient, 'query'> = pool) {
    const { page, limit, offset } = pageParams(query);
    const search = cleanStr(query.search, 100);
    const group = cleanStr(query.group, 100);
    const plant = normalizePlantFilter(query.plant);
    const partVariantId = query.part_variant_id ? positiveId(query.part_variant_id) : null;
    const active = query.active === 'true' ? true : query.active === 'false' ? false : null;
    const hasExt = await hasSimplificationSchema(db);

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (search) {
        params.push(`%${search}%`);
        conditions.push(`(nt.name ILIKE $${params.length} OR nt.code ILIKE $${params.length} OR nt.ng_group ILIKE $${params.length})`);
    }
    if (group) {
        params.push(group);
        conditions.push(`lower(nt.ng_group) = lower($${params.length})`);
    }
    if (plant && hasExt) {
        params.push(plant);
        conditions.push(`(nt.plant = $${params.length} OR nt.plant = 'ALL')`);
    }
    if (partVariantId !== null && hasExt) {
        params.push(partVariantId);
        conditions.push(
            `EXISTS (SELECT 1 FROM part_ng_types pnt WHERE pnt.ng_type_id = nt.id AND pnt.part_variant_id = $${params.length})`
        );
    }
    if (active !== null) {
        params.push(active);
        conditions.push(`nt.is_active = $${params.length}`);
    }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    const countRes = await db.query(`SELECT count(*)::int AS total FROM ng_types nt ${where}`, params);
    const listParams = [...params, limit, offset];
    const listRes = hasExt
        ? await db.query(
              `SELECT nt.*,
                      COALESCE((SELECT json_agg(json_build_object('id', p.id, 'part_number', p.part_number, 'check_area_code', p.check_area_code, 'material_description', p.material_description, 'model', p.model, 'plant', p.plant) ORDER BY lower(p.part_number), p.id)
                                FROM part_ng_types pnt JOIN part_variants p ON p.id = pnt.part_variant_id
                                WHERE pnt.ng_type_id = nt.id), '[]') AS parts,
                      COALESCE((SELECT json_agg(pnt.part_variant_id ORDER BY pnt.part_variant_id)
                                FROM part_ng_types pnt WHERE pnt.ng_type_id = nt.id), '[]') AS part_variant_ids
               FROM ng_types nt ${where}
               ORDER BY nt.sort_order ASC, lower(nt.name) ASC, nt.id ASC
               LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
              listParams
          )
        : await db.query(
              `SELECT nt.* FROM ng_types nt ${where}
               ORDER BY nt.sort_order ASC, lower(nt.name) ASC, nt.id ASC
               LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
              listParams
          );
    const groupsRes = await db.query('SELECT DISTINCT ng_group FROM ng_types ORDER BY ng_group ASC');
    return {
        items: listRes.rows,
        groups: groupsRes.rows.map((r) => r.ng_group),
        page,
        limit,
        total: countRes.rows[0].total,
    };
}

async function syncNgTypePartLinks(db: PoolClient, ngTypeId: number, rawIds: unknown) {
    if (!Array.isArray(rawIds)) return;
    if (!(await hasSimplificationSchema(db))) return;
    const ids = [...new Set(rawIds.map((v) => positiveId(v)))];
    if (ids.length) {
        const valid = await db.query('SELECT id FROM part_variants WHERE id = ANY($1::int[])', [ids]);
        if (valid.rowCount !== ids.length) fail(400, 'Salah satu Part tidak ditemukan.');
    }
    await db.query('DELETE FROM part_ng_types WHERE ng_type_id = $1', [ngTypeId]);
    for (let i = 0; i < ids.length; i++) {
        await db.query(
            'INSERT INTO part_ng_types(part_variant_id, ng_type_id, sort_order) VALUES($1, $2, $3) ON CONFLICT DO NOTHING',
            [ids[i], ngTypeId, i]
        );
    }
}

export async function createNgType(db: PoolClient, actorId: number, raw: Record<string, unknown>) {
    const name = cleanStr(raw.name, 150);
    if (!name) fail(400, 'Nama jenis NG wajib diisi.');
    const autoCode = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
    const code = cleanCode(raw.code, 80) || autoCode;
    if (!code) fail(400, 'Kode jenis NG wajib diisi.');
    const ngGroup = cleanStr(raw.ng_group, 100) || 'Umum';
    const plant = normalizeNgPlant(raw.plant, 'ALL');
    const isActive = cleanBool(raw.is_active, true);
    const sortOrder = cleanInt(raw.sort_order, 0);
    const hasExt = await hasSimplificationSchema(db);

    const inserted = hasExt
        ? await db.query(
              'INSERT INTO ng_types(code, name, ng_group, plant, is_active, sort_order) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
              [code, name, ngGroup, plant, isActive, sortOrder]
          )
        : await db.query(
              'INSERT INTO ng_types(code, name, ng_group, is_active, sort_order) VALUES($1,$2,$3,$4,$5) RETURNING *',
              [code, name, ngGroup, isActive, sortOrder]
          );
    const row = inserted.rows[0];
    await syncNgTypePartLinks(db, row.id, raw.part_variant_ids);
    await audit(db, actorId, 'master.ng_type.create', 'ng_type', row.id, null, row, plant === 'ALL' ? null : plant);
    return row;
}

export async function updateNgType(db: PoolClient, actorId: number, idValue: unknown, raw: Record<string, unknown>) {
    const id = positiveId(idValue);
    const existing = await db.query('SELECT * FROM ng_types WHERE id=$1', [id]);
    if (!existing.rowCount) fail(404, 'Jenis NG tidak ditemukan.');
    const before = existing.rows[0];
    const code = raw.code !== undefined ? cleanCode(raw.code, 80) : before.code;
    const name = raw.name !== undefined ? cleanStr(raw.name, 150) : before.name;
    if (!code || !name) fail(400, 'Kode dan nama jenis NG wajib diisi.');
    const ngGroup = raw.ng_group !== undefined ? (cleanStr(raw.ng_group, 100) || 'Umum') : before.ng_group;
    const hasExt = await hasSimplificationSchema(db);
    const plant = raw.plant !== undefined ? normalizeNgPlant(raw.plant, before.plant || 'ALL') : (before.plant || 'ALL');
    const isActive = raw.is_active !== undefined ? cleanBool(raw.is_active, before.is_active) : before.is_active;
    const sortOrder = raw.sort_order !== undefined ? cleanInt(raw.sort_order, before.sort_order) : before.sort_order;
    const updated = hasExt
        ? await db.query(
              'UPDATE ng_types SET code=$1, name=$2, ng_group=$3, plant=$4, is_active=$5, sort_order=$6, updated_at=now() WHERE id=$7 RETURNING *',
              [code, name, ngGroup, plant, isActive, sortOrder, id]
          )
        : await db.query(
              'UPDATE ng_types SET code=$1, name=$2, ng_group=$3, is_active=$4, sort_order=$5, updated_at=now() WHERE id=$6 RETURNING *',
              [code, name, ngGroup, isActive, sortOrder, id]
          );
    await syncNgTypePartLinks(db, id, raw.part_variant_ids);
    await audit(db, actorId, 'master.ng_type.update', 'ng_type', id, before, updated.rows[0], plant === 'ALL' ? null : plant);
    return updated.rows[0];
}

/* ─── Part Variants ─── */

export function buildDefaultUniqueCode(partNumber: string, checkAreaCode: string, materialDescription: string, model: string): string {
    const base = `${partNumber} (${checkAreaCode})`;
    return [base, materialDescription || '-', model || '-'].join(' || ');
}

export async function listParts(query: Record<string, unknown>, db: Pick<PoolClient, 'query'> = pool) {
    const { page, limit, offset } = pageParams(query);
    const search = cleanStr(query.search, 120);
    const checkArea = cleanCode(query.check_area, 50);
    const model = cleanStr(query.model, 120);
    const customer = cleanStr(query.customer, 120);
    const plant = normalizePlantFilter(query.plant);
    const active = query.active === 'true' ? true : query.active === 'false' ? false : null;
    const workingAreaId = query.working_area_id ? positiveId(query.working_area_id) : null;
    const hasExt = await hasSimplificationSchema(db);

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (search) {
        params.push(`%${search}%`);
        conditions.push(
            `(p.part_number ILIKE $${params.length} OR p.material_description ILIKE $${params.length} OR p.model ILIKE $${params.length} OR p.unique_code ILIKE $${params.length} OR p.customer ILIKE $${params.length} OR EXISTS (SELECT 1 FROM part_barcode_aliases ba WHERE ba.part_variant_id = p.id AND ba.is_active AND ba.barcode_value ILIKE $${params.length}))`
        );
    }
    if (checkArea) {
        params.push(checkArea);
        conditions.push(`upper(p.check_area_code) = $${params.length}`);
    }
    if (model) {
        params.push(model);
        conditions.push(`lower(btrim(p.model)) = lower($${params.length})`);
    }
    if (customer) {
        params.push(customer);
        conditions.push(`lower(p.customer) = lower($${params.length})`);
    }
    if (plant && hasExt) {
        params.push(plant);
        conditions.push(`p.plant = $${params.length}`);
    }
    if (active !== null) {
        params.push(active);
        conditions.push(`p.is_active = $${params.length}`);
    }
    if (workingAreaId !== null) {
        params.push(workingAreaId);
        conditions.push(
            `EXISTS (SELECT 1 FROM part_variant_areas pva WHERE pva.part_variant_id = p.id AND pva.working_area_id = $${params.length})`
        );
    }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    const countRes = await db.query(`SELECT count(*)::int AS total FROM part_variants p ${where}`, params);
    const extraCols = hasExt
        ? `,
                COALESCE((SELECT json_agg(json_build_object('id', s.id, 'code', s.code, 'name', s.name) ORDER BY pvs.sort_order, lower(s.name), s.id)
                          FROM part_variant_subparts pvs JOIN subparts s ON s.id = pvs.subpart_id
                          WHERE pvs.part_variant_id = p.id AND s.is_active), '[]') AS subparts,
                COALESCE((SELECT json_agg(pvs.subpart_id ORDER BY pvs.sort_order, pvs.subpart_id)
                          FROM part_variant_subparts pvs WHERE pvs.part_variant_id = p.id), '[]') AS subpart_ids,
                COALESCE((SELECT json_agg(json_build_object('id', nt.id, 'name', nt.name, 'ng_group', nt.ng_group) ORDER BY pnt.sort_order, lower(nt.name), nt.id)
                          FROM part_ng_types pnt JOIN ng_types nt ON nt.id = pnt.ng_type_id
                          WHERE pnt.part_variant_id = p.id AND nt.is_active), '[]') AS ng_types,
                COALESCE((SELECT json_agg(pnt.ng_type_id ORDER BY pnt.sort_order, pnt.ng_type_id)
                          FROM part_ng_types pnt WHERE pnt.part_variant_id = p.id), '[]') AS ng_type_ids`
        : '';

    const listRes = await db.query(
        `SELECT p.*,
                COALESCE((SELECT json_agg(json_build_object('id', a.id, 'name', a.name, 'code', a.code) ORDER BY a.sort_order, a.id)
                          FROM part_variant_areas pva JOIN inspection_working_areas a ON a.id = pva.working_area_id
                          WHERE pva.part_variant_id = p.id), '[]') AS working_areas,
                COALESCE((SELECT json_agg(ba.barcode_value ORDER BY ba.id)
                          FROM part_barcode_aliases ba WHERE ba.part_variant_id = p.id AND ba.is_active), '[]') AS barcode_aliases
                ${extraCols}
         FROM part_variants p
         ${where}
         ORDER BY lower(p.part_number) ASC, p.sort_order ASC, p.id ASC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
    );
    const [checkAreasRes, modelsRes] = await Promise.all([
        plant && hasExt
            ? db.query(
                  'SELECT DISTINCT check_area_code FROM part_variants WHERE plant = $1 ORDER BY check_area_code ASC',
                  [plant]
              )
            : db.query(
                  'SELECT DISTINCT check_area_code FROM part_variants ORDER BY check_area_code ASC'
              ),
        plant && hasExt
            ? db.query(
                  `SELECT DISTINCT btrim(model) AS model
                   FROM part_variants
                   WHERE plant = $1 AND model IS NOT NULL AND btrim(model) <> ''
                   ORDER BY btrim(model) ASC`,
                  [plant]
              )
            : db.query(
                  `SELECT DISTINCT btrim(model) AS model
                   FROM part_variants
                   WHERE model IS NOT NULL AND btrim(model) <> ''
                   ORDER BY btrim(model) ASC`
              ),
    ]);
    return {
        items: listRes.rows,
        check_areas: checkAreasRes.rows.map((r) => r.check_area_code),
        models: modelsRes.rows.map((r) => r.model as string),
        page,
        limit,
        total: countRes.rows[0].total,
    };
}

export async function getPartDetail(db: Pick<PoolClient, 'query'>, idValue: unknown) {
    const id = positiveId(idValue);
    const hasExt = await hasSimplificationSchema(db);
    const extraCols = hasExt
        ? `,
                COALESCE((SELECT json_agg(pvs.subpart_id ORDER BY pvs.sort_order, pvs.subpart_id) FROM part_variant_subparts pvs WHERE pvs.part_variant_id = p.id), '[]') AS subpart_ids,
                COALESCE((SELECT json_agg(json_build_object('id', s.id, 'code', s.code, 'name', s.name, 'plant', s.plant) ORDER BY pvs.sort_order, lower(s.name), s.id)
                          FROM part_variant_subparts pvs JOIN subparts s ON s.id = pvs.subpart_id WHERE pvs.part_variant_id = p.id), '[]') AS subparts,
                COALESCE((SELECT json_agg(pnt.ng_type_id ORDER BY pnt.sort_order, pnt.ng_type_id) FROM part_ng_types pnt WHERE pnt.part_variant_id = p.id), '[]') AS ng_type_ids,
                COALESCE((SELECT json_agg(json_build_object('id', nt.id, 'code', nt.code, 'name', nt.name, 'ng_group', nt.ng_group, 'plant', nt.plant) ORDER BY pnt.sort_order, lower(nt.name), nt.id)
                          FROM part_ng_types pnt JOIN ng_types nt ON nt.id = pnt.ng_type_id WHERE pnt.part_variant_id = p.id), '[]') AS ng_types`
        : '';
    const res = await db.query(
        `SELECT p.*,
                COALESCE((SELECT json_agg(pva.working_area_id ORDER BY pva.working_area_id) FROM part_variant_areas pva WHERE pva.part_variant_id = p.id), '[]') AS working_area_ids,
                COALESCE((SELECT json_agg(json_build_object('id', a.id, 'code', a.code, 'name', a.name) ORDER BY a.sort_order, a.id)
                          FROM part_variant_areas pva JOIN inspection_working_areas a ON a.id = pva.working_area_id WHERE pva.part_variant_id = p.id), '[]') AS working_areas,
                COALESCE((SELECT json_agg(ba.barcode_value ORDER BY ba.id) FROM part_barcode_aliases ba WHERE ba.part_variant_id = p.id AND ba.is_active), '[]') AS barcode_aliases
                ${extraCols}
         FROM part_variants p WHERE p.id = $1`,
        [id]
    );
    if (!res.rowCount) fail(404, 'Part tidak ditemukan.');
    return res.rows[0];
}

async function resolveWorkingAreaIdsForPart(
    db: PoolClient,
    checkAreaCode: string,
    plant: PlantCode,
    explicitIds?: unknown
): Promise<number[]> {
    if (Array.isArray(explicitIds)) {
        const ids = [...new Set(explicitIds.map((v) => positiveId(v)))];
        if (ids.length) {
            const valid = await db.query('SELECT id FROM inspection_working_areas WHERE id = ANY($1::int[])', [ids]);
            if (valid.rowCount !== ids.length) fail(400, 'Salah satu area kerja tidak ditemukan.');
        }
        return ids;
    }
    const hasExt = await hasSimplificationSchema(db);
    const matching = hasExt
        ? await db.query(
              'SELECT id FROM inspection_working_areas WHERE $1 = ANY(source_check_areas) AND site_plant = $2 ORDER BY id ASC',
              [checkAreaCode.toUpperCase(), plant]
          )
        : await db.query(
              'SELECT id FROM inspection_working_areas WHERE $1 = ANY(source_check_areas) ORDER BY id ASC',
              [checkAreaCode.toUpperCase()]
          );
    return matching.rows.map((r: { id: number }) => r.id);
}

async function syncPartSubpartsAndNgTypes(
    db: PoolClient,
    partId: number,
    raw: Record<string, unknown>
) {
    if (!(await hasSimplificationSchema(db))) return;
    if (Array.isArray(raw.subpart_ids)) {
        const subpartIds = [...new Set(raw.subpart_ids.map((v) => positiveId(v)))];
        if (subpartIds.length) {
            const valid = await db.query('SELECT id FROM subparts WHERE id = ANY($1::int[])', [subpartIds]);
            if (valid.rowCount !== subpartIds.length) fail(400, 'Salah satu Subpart tidak ditemukan.');
        }
        await db.query('DELETE FROM part_variant_subparts WHERE part_variant_id = $1', [partId]);
        for (let i = 0; i < subpartIds.length; i++) {
            await db.query(
                'INSERT INTO part_variant_subparts(part_variant_id, subpart_id, sort_order) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
                [partId, subpartIds[i], i]
            );
        }
    }
    if (Array.isArray(raw.ng_type_ids)) {
        const ngIds = [...new Set(raw.ng_type_ids.map((v) => positiveId(v)))];
        if (ngIds.length) {
            const valid = await db.query('SELECT id FROM ng_types WHERE id = ANY($1::int[])', [ngIds]);
            if (valid.rowCount !== ngIds.length) fail(400, 'Salah satu Jenis NG tidak ditemukan.');
        }
        await db.query('DELETE FROM part_ng_types WHERE part_variant_id = $1', [partId]);
        for (let i = 0; i < ngIds.length; i++) {
            await db.query(
                'INSERT INTO part_ng_types(part_variant_id, ng_type_id, sort_order) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
                [partId, ngIds[i], i]
            );
        }
    }
}

export async function createPart(db: PoolClient, actorId: number, raw: Record<string, unknown>) {
    // Preserve leading zeros & punctuation strictly: only trim outer spaces.
    const partNumber = typeof raw.part_number === 'string' ? raw.part_number.trim().slice(0, 120) : '';
    const checkAreaCode = cleanCode(raw.check_area_code, 50);
    if (!partNumber || !checkAreaCode) {
        fail(400, 'Part Number dan Check Area wajib diisi.');
    }
    const plant = normalizeRequiredPlant(raw.plant, 'KIIC');
    const materialDescription = cleanStr(raw.material_description, 300);
    const model = cleanStr(raw.model, 200);
    const productType = cleanStr(raw.product_type, 100);
    const manufacturedBy = cleanStr(raw.manufactured_by, 150);
    const customer = cleanStr(raw.customer, 150);
    const deliveryBy = cleanStr(raw.delivery_by, 150);
    const supplierName = cleanStr(raw.supplier_name, 200);
    const supplierNickName = cleanStr(raw.supplier_nick_name, 100);
    const uniqueCode =
        cleanStr(raw.unique_code, 500) ||
        buildDefaultUniqueCode(partNumber, checkAreaCode, materialDescription, model);
    const isActive = cleanBool(raw.is_active, true);
    const sortOrder = cleanInt(raw.sort_order, 0);
    const hasExt = await hasSimplificationSchema(db);

    const inserted = hasExt
        ? await db.query(
              `INSERT INTO part_variants(
                 part_number, check_area_code, plant, material_description, model, product_type,
                 manufactured_by, customer, delivery_by, supplier_name, supplier_nick_name,
                 unique_code, is_active, sort_order
               ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
               RETURNING id`,
              [
                  partNumber,
                  checkAreaCode,
                  plant,
                  materialDescription,
                  model,
                  productType,
                  manufacturedBy,
                  customer,
                  deliveryBy,
                  supplierName,
                  supplierNickName,
                  uniqueCode,
                  isActive,
                  sortOrder,
              ]
          )
        : await db.query(
              `INSERT INTO part_variants(
                 part_number, check_area_code, material_description, model, product_type,
                 manufactured_by, customer, delivery_by, supplier_name, supplier_nick_name,
                 unique_code, is_active, sort_order
               ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
               RETURNING id`,
              [
                  partNumber,
                  checkAreaCode,
                  materialDescription,
                  model,
                  productType,
                  manufacturedBy,
                  customer,
                  deliveryBy,
                  supplierName,
                  supplierNickName,
                  uniqueCode,
                  isActive,
                  sortOrder,
              ]
          );
    const partId = inserted.rows[0].id as number;
    const areaIds = await resolveWorkingAreaIdsForPart(db, checkAreaCode, plant, raw.working_area_ids);
    for (const areaId of areaIds) {
        await db.query('INSERT INTO part_variant_areas(part_variant_id, working_area_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [partId, areaId]);
    }
    const aliases = cleanStringArray(raw.barcode_aliases, false);
    for (const alias of aliases) {
        await db.query('INSERT INTO part_barcode_aliases(part_variant_id, barcode_value) VALUES($1,$2)', [partId, alias.slice(0, 200)]);
    }
    await syncPartSubpartsAndNgTypes(db, partId, raw);

    await ensureBarcodeFolderForPart(db, {
        partNumber,
        plant,
        partName: materialDescription,
        description: model ? `Model: ${model}` : undefined,
        actorId,
    });

    const detail = await getPartDetail(db, partId);
    await audit(db, actorId, 'master.part.create', 'part_variant', partId, null, detail, plant);
    return detail;
}

export async function updatePart(db: PoolClient, actorId: number, idValue: unknown, raw: Record<string, unknown>) {
    const before = await getPartDetail(db, idValue);
    const partNumber = raw.part_number !== undefined
        ? (typeof raw.part_number === 'string' ? raw.part_number.trim().slice(0, 120) : '')
        : before.part_number;
    const checkAreaCode = raw.check_area_code !== undefined ? cleanCode(raw.check_area_code, 50) : before.check_area_code;
    if (!partNumber || !checkAreaCode) fail(400, 'Part Number dan Check Area wajib diisi.');

    const hasExt = await hasSimplificationSchema(db);
    const plant = raw.plant !== undefined ? normalizeRequiredPlant(raw.plant, before.plant || 'KIIC') : (before.plant || 'KIIC');
    const materialDescription = raw.material_description !== undefined ? cleanStr(raw.material_description, 300) : before.material_description;
    const model = raw.model !== undefined ? cleanStr(raw.model, 200) : before.model;
    const productType = raw.product_type !== undefined ? cleanStr(raw.product_type, 100) : before.product_type;
    const manufacturedBy = raw.manufactured_by !== undefined ? cleanStr(raw.manufactured_by, 150) : before.manufactured_by;
    const customer = raw.customer !== undefined ? cleanStr(raw.customer, 150) : before.customer;
    const deliveryBy = raw.delivery_by !== undefined ? cleanStr(raw.delivery_by, 150) : before.delivery_by;
    const supplierName = raw.supplier_name !== undefined ? cleanStr(raw.supplier_name, 200) : before.supplier_name;
    const supplierNickName = raw.supplier_nick_name !== undefined ? cleanStr(raw.supplier_nick_name, 100) : before.supplier_nick_name;
    const uniqueCode = raw.unique_code !== undefined ? (cleanStr(raw.unique_code, 500) || before.unique_code) : before.unique_code;
    const isActive = raw.is_active !== undefined ? cleanBool(raw.is_active, before.is_active) : before.is_active;
    const sortOrder = raw.sort_order !== undefined ? cleanInt(raw.sort_order, before.sort_order) : before.sort_order;

    if (hasExt) {
        await db.query(
            `UPDATE part_variants
             SET part_number=$1, check_area_code=$2, plant=$3, material_description=$4, model=$5, product_type=$6,
                 manufactured_by=$7, customer=$8, delivery_by=$9, supplier_name=$10, supplier_nick_name=$11,
                 unique_code=$12, is_active=$13, sort_order=$14, updated_at=now()
             WHERE id=$15`,
            [
                partNumber,
                checkAreaCode,
                plant,
                materialDescription,
                model,
                productType,
                manufacturedBy,
                customer,
                deliveryBy,
                supplierName,
                supplierNickName,
                uniqueCode,
                isActive,
                sortOrder,
                before.id,
            ]
        );
    } else {
        await db.query(
            `UPDATE part_variants
             SET part_number=$1, check_area_code=$2, material_description=$3, model=$4, product_type=$5,
                 manufactured_by=$6, customer=$7, delivery_by=$8, supplier_name=$9, supplier_nick_name=$10,
                 unique_code=$11, is_active=$12, sort_order=$13, updated_at=now()
             WHERE id=$14`,
            [
                partNumber,
                checkAreaCode,
                materialDescription,
                model,
                productType,
                manufacturedBy,
                customer,
                deliveryBy,
                supplierName,
                supplierNickName,
                uniqueCode,
                isActive,
                sortOrder,
                before.id,
            ]
        );
    }

    if (Array.isArray(raw.working_area_ids)) {
        const areaIds = await resolveWorkingAreaIdsForPart(db, checkAreaCode, plant, raw.working_area_ids);
        await db.query('DELETE FROM part_variant_areas WHERE part_variant_id=$1', [before.id]);
        for (const areaId of areaIds) {
            await db.query('INSERT INTO part_variant_areas(part_variant_id, working_area_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [before.id, areaId]);
        }
    }

    if (Array.isArray(raw.barcode_aliases)) {
        const aliases = cleanStringArray(raw.barcode_aliases, false);
        await db.query('DELETE FROM part_barcode_aliases WHERE part_variant_id=$1', [before.id]);
        for (const alias of aliases) {
            await db.query('INSERT INTO part_barcode_aliases(part_variant_id, barcode_value) VALUES($1,$2)', [before.id, alias.slice(0, 200)]);
        }
    }

    await syncPartSubpartsAndNgTypes(db, before.id, raw);

    await ensureBarcodeFolderForPart(db, {
        partNumber,
        plant,
        partName: materialDescription,
        description: model ? `Model: ${model}` : undefined,
        actorId,
    });

    const after = await getPartDetail(db, before.id);
    await audit(db, actorId, 'master.part.update', 'part_variant', before.id, before, after, plant);
    return after;
}

/* ─── Read-Only Scoped Lookup for Inspection Form (No scan_logs side effects) ─── */

export function getOperatorLockedPlant(actor: AccessUser): PlacementPlant | null {
    const roleText = `${actor.role_name || ''} ${actor.role || ''}`.trim();
    const perms = Array.isArray(actor.permissions) ? actor.permissions : [];
    const canCrossPlant =
        perms.includes('inspection.edit_all') ||
        perms.includes('master.manage') ||
        perms.includes('user.manage') ||
        perms.includes('role.manage');
    if (canCrossPlant) return null;
    if (/\boperator\b/i.test(roleText)) {
        return normalizePlacementPlantFilter(actor.plant) || 'KIIC';
    }
    return null;
}

export async function getActorAllowedAreas(
    actor: AccessUser,
    dbOrQuery: Pick<PoolClient, 'query'> | Record<string, unknown> = pool,
    maybeDb?: Pick<PoolClient, 'query'>
) {
    const isDb = typeof (dbOrQuery as Pick<PoolClient, 'query'>)?.query === 'function';
    const db = isDb ? (dbOrQuery as Pick<PoolClient, 'query'>) : maybeDb || pool;
    const query = isDb ? {} : (dbOrQuery as Record<string, unknown>);
    const lockedPlant = getOperatorLockedPlant(actor);
    const plant = lockedPlant || normalizePlacementPlantFilter(query.plant);
    const hasExt = await hasSimplificationSchema(db);
    const hasPlace = await hasPlacementSchema(db);

    const scopeRes = await db.query(
        'SELECT area_reference, working_area_id FROM role_area_scopes WHERE role_id=$1',
        [actor.role_id]
    );
    const scopes = scopeRes.rows as { area_reference: string; working_area_id: number | null }[];
    const selectCols = hasExt
        ? 'id, code, name, area_type, plant, site_plant, source_check_areas, part_scope_mode'
        : 'id, code, name, area_type, plant, source_check_areas, part_scope_mode';
    const plantClause =
        plant === 'CUSTOMER' && hasExt
            ? " AND (site_plant = 'CUSTOMER' OR area_type = 'external')"
            : plant && hasExt
              ? ' AND site_plant = $1'
              : '';

    // Check if actor has an admin-assigned customer working area (CUSTOMER placement)
    let customerAreaId: number | null = null;
    if (hasPlace && actor.plant === 'CUSTOMER') {
        const uRes = await db.query('SELECT customer_working_area_id FROM users WHERE id = $1', [actor.id]);
        customerAreaId = (uRes.rows[0]?.customer_working_area_id as number | null) ?? null;
    }

    if (!scopes.length) {
        if (plant === 'CUSTOMER' && customerAreaId) {
            return (
                await db.query(
                    `SELECT ${selectCols} FROM inspection_working_areas WHERE is_active AND id = $1 ORDER BY sort_order ASC, lower(name) ASC, id ASC`,
                    [customerAreaId]
                )
            ).rows;
        }
        return (
            await db.query(
                `SELECT ${selectCols} FROM inspection_working_areas WHERE is_active${plantClause} ORDER BY sort_order ASC, lower(name) ASC, id ASC`,
                plant === 'KIIC' || plant === 'GIIC' ? (hasExt ? [plant] : []) : []
            )
        ).rows;
    }
    const refNames = scopes.map((s) => s.area_reference.toLowerCase());
    const refIds = scopes.map((s) => s.working_area_id).filter((id): id is number => Boolean(id));
    if (customerAreaId && !refIds.includes(customerAreaId)) {
        refIds.push(customerAreaId);
    }
    const includeAllExternal = actor.plant === 'CUSTOMER' && !customerAreaId;
    const params: unknown[] = [refIds, refNames];
    const pFilter = plant && hasExt ? (params.push(plant), ` AND site_plant = $${params.length}`) : '';
    const externalClause = includeAllExternal ? " OR area_type = 'external'" : '';
    return (
        await db.query(
            `SELECT ${selectCols}
             FROM inspection_working_areas
             WHERE is_active AND (id = ANY($1::int[]) OR lower(name) = ANY($2::text[])${externalClause})${pFilter}
             ORDER BY sort_order ASC, lower(name) ASC, id ASC`,
            params
        )
    ).rows;
}

export async function getIrqOptionsForActor(
    actor: AccessUser,
    dbOrQuery: Pick<PoolClient, 'query'> | Record<string, unknown> = pool,
    maybeDb?: Pick<PoolClient, 'query'>
) {
    const isDb = typeof (dbOrQuery as Pick<PoolClient, 'query'>)?.query === 'function';
    const db = isDb ? (dbOrQuery as Pick<PoolClient, 'query'>) : maybeDb || pool;
    const query = isDb ? {} : (dbOrQuery as Record<string, unknown>);
    const lockedPlant = getOperatorLockedPlant(actor);
    const plant =
        lockedPlant === 'KIIC' || lockedPlant === 'GIIC'
            ? lockedPlant
            : normalizePlantFilter(query.plant);
    const hasExt = await hasSimplificationSchema(db);

    const [workingAreas, shifts, inspectionTypes, methods, ngTypes, qgates] = await Promise.all([
        getActorAllowedAreas(actor, query, db),
        db.query('SELECT id, code, name, start_time, end_time FROM inspection_shifts WHERE is_active ORDER BY sort_order ASC, id ASC'),
        db.query('SELECT id, code, name, category FROM inspection_types WHERE is_active ORDER BY sort_order ASC, id ASC'),
        db.query('SELECT id, code, name FROM inspection_methods WHERE is_active ORDER BY sort_order ASC, id ASC'),
        hasExt
            ? db.query(
                  `SELECT nt.id, nt.code, nt.name, nt.ng_group, nt.plant,
                          COALESCE((SELECT json_agg(pnt.part_variant_id ORDER BY pnt.part_variant_id)
                                    FROM part_ng_types pnt WHERE pnt.ng_type_id = nt.id), '[]') AS mapped_part_ids
                   FROM ng_types nt
                   WHERE nt.is_active ${plant ? "AND (nt.plant = $1 OR nt.plant = 'ALL')" : ''}
                   ORDER BY nt.sort_order ASC, lower(nt.name) ASC, nt.id ASC`,
                  plant ? [plant] : []
              )
            : db.query('SELECT id, code, name, ng_group FROM ng_types WHERE is_active ORDER BY sort_order ASC, lower(name) ASC, id ASC'),
        hasExt
            ? db.query(
                  `SELECT id, code, name, plant, working_area_id
                   FROM inspection_qgates
                   WHERE is_active ${plant ? 'AND plant = $1' : ''}
                   ORDER BY plant ASC, sort_order ASC, lower(name) ASC, id ASC`,
                  plant ? [plant] : []
              )
            : Promise.resolve({ rows: [] }),
    ]);

    const sched = computeJakartaShiftAndWorkingDate();
    const matchedShift =
        shifts.rows.find((s: { code: string }) => s.code.toUpperCase() === sched.shift_code) ||
        shifts.rows[0] ||
        null;

    let customerWorkingAreaId: number | null = null;
    let customerWorkingAreaName: string | null = null;
    const hasPlace = await hasPlacementSchema(db);
    if (hasPlace && actor.plant === 'CUSTOMER') {
        const uRes = await db.query(
            `SELECT u.customer_working_area_id, a.name AS area_name
             FROM users u
             LEFT JOIN inspection_working_areas a ON a.id = u.customer_working_area_id
             WHERE u.id = $1`,
            [actor.id]
        );
        customerWorkingAreaId = (uRes.rows[0]?.customer_working_area_id as number | null) ?? null;
        customerWorkingAreaName = (uRes.rows[0]?.area_name as string | null) ?? null;
    }

    let originAreas: Array<Record<string, unknown>> = workingAreas as Array<Record<string, unknown>>;
    let ngOriginDefaults: Record<string, number> = {};
    try {
        const effectivePlantForDefaults = plant || (actor.plant === 'GIIC' ? 'GIIC' : 'KIIC');
        const [allAreasRes, defMapRes] = await Promise.all([
            db.query(
                `SELECT id, code, name, area_type, ${hasExt ? 'site_plant' : 'plant AS site_plant'}
                 FROM inspection_working_areas
                 WHERE is_active = true
                 ORDER BY sort_order ASC, lower(name) ASC, id ASC`
            ),
            db.query(
                `SELECT ng_type_id, origin_area_id
                 FROM ng_type_origin_defaults
                 WHERE plant = $1`,
                [effectivePlantForDefaults]
            ),
        ]);
        originAreas = allAreasRes.rows;
        const mapObj: Record<string, number> = {};
        for (const r of defMapRes.rows) {
            mapObj[String(r.ng_type_id)] = Number(r.origin_area_id);
        }
        ngOriginDefaults = mapObj;
    } catch {
        // Table ng_type_origin_defaults may not exist yet in isolated pre-023 test schemas
    }

    return {
        working_areas: workingAreas,
        origin_areas: originAreas,
        ng_origin_defaults: ngOriginDefaults,
        shifts: shifts.rows,
        inspection_types: inspectionTypes.rows,
        methods: methods.rows,
        ng_types: ngTypes.rows,
        qgates: qgates.rows,
        auto_context: {
            working_date: sched.working_date,
            shift_id: matchedShift ? matchedShift.id : null,
            shift_code: matchedShift ? matchedShift.code : sched.shift_code,
            shift_name: matchedShift ? matchedShift.name : sched.shift_code,
            jakarta_date: sched.jakarta_date,
            jakarta_time: sched.jakarta_time,
            actor_plant: actor.plant || 'KIIC',
            customer_working_area_id: customerWorkingAreaId,
            customer_working_area_name: customerWorkingAreaName,
        },
    };
}

export async function resolveWorkingAreaBarcodeForActor(
    actor: AccessUser,
    query: Record<string, unknown>,
    db: Pick<PoolClient, 'query'> = pool
) {
    const rawBarcode = typeof query.barcode === 'string' ? query.barcode.trim().slice(0, 150) : '';
    if (!rawBarcode) fail(400, 'Kode barcode QGate atau Area Kerja wajib diisi.');
    const lockedPlant = getOperatorLockedPlant(actor);
    const plant = lockedPlant || normalizePlacementPlantFilter(query.plant);
    const hasExt = await hasSimplificationSchema(db);
    const selectCols = hasExt
        ? 'id, code, name, area_type, plant, site_plant, source_check_areas, part_scope_mode'
        : 'id, code, name, area_type, plant, source_check_areas, part_scope_mode';
    const allowedAreas = await getActorAllowedAreas(actor, {}, db);

    // 1. Check QGate barcode FIRST: if matched, auto-resolve its linked Working Area
    if (hasExt) {
        const qgRes = await db.query(
            `SELECT id, code, name, plant, working_area_id
             FROM inspection_qgates
             WHERE is_active AND (lower(code) = lower($1) OR lower(name) = lower($1))
             ORDER BY ${plant && plant !== 'CUSTOMER' ? '(plant = $2) DESC, ' : ''}(working_area_id IS NOT NULL) DESC, id ASC
             LIMIT 1`,
            plant && plant !== 'CUSTOMER' ? [rawBarcode, plant] : [rawBarcode]
        );
        if (qgRes.rowCount) {
            const qgate = qgRes.rows[0] as {
                id: number;
                code: string;
                name: string;
                plant: string;
                working_area_id: number | null;
            };
            if ((lockedPlant === 'KIIC' || lockedPlant === 'GIIC') && qgate.plant !== lockedPlant) {
                throw fail(
                    403,
                    `Akun Operator Anda terdaftar untuk plant ${lockedPlant}. Location "${qgate.name}" milik plant ${qgate.plant} tidak dapat digunakan.`
                );
            }
            let linkedArea: Record<string, unknown> | null = null;
            if (qgate.working_area_id) {
                const aRes = await db.query(
                    `SELECT ${selectCols} FROM inspection_working_areas WHERE id = $1 AND is_active LIMIT 1`,
                    [qgate.working_area_id]
                );
                if (aRes.rowCount) {
                    const candidate = aRes.rows[0];
                    if (!allowedAreas.some((a: { id: number }) => a.id === candidate.id)) {
                        throw fail(
                            403,
                            lockedPlant
                                ? `Akun Operator Anda terdaftar khusus plant ${lockedPlant}, sehingga tidak dapat mengakses Area Kerja "${candidate.name}" yang terhubung ke ${qgate.name}.`
                                : `Anda belum memiliki izin akses untuk Area Kerja "${candidate.name}" yang terhubung ke ${qgate.name}.`
                        );
                    }
                    linkedArea = candidate;
                }
            }
            return { kind: 'qgate' as const, qgate, area: linkedArea };
        }
    }

    // 2. Otherwise check Area Kerja barcode
    const foundRes = await db.query(
        `SELECT ${selectCols}
         FROM inspection_working_areas
         WHERE is_active AND (lower(code) = lower($1) OR lower(name) = lower($1))
         ORDER BY ${plant && hasExt ? '(site_plant = $2) DESC,' : ''} id ASC
         LIMIT 1`,
        plant && hasExt ? [rawBarcode, plant] : [rawBarcode]
    );
    if (!foundRes.rowCount) {
        fail(404, `Barcode "${rawBarcode}" tidak dikenali sebagai QGate maupun Area Kerja aktif di Data Master.`);
    }
    const area = foundRes.rows[0];
    if (!allowedAreas.some((a: { id: number }) => a.id === area.id)) {
        throw fail(
            403,
            lockedPlant
                ? `Akun Operator Anda terdaftar khusus plant ${lockedPlant} dan tidak diizinkan mengakses Area Kerja "${area.name}".`
                : `Anda belum memiliki izin akses untuk Area Kerja "${area.name}".`
        );
    }
    const linkedQgates = hasExt
        ? (
              await db.query(
                  `SELECT id, code, name, plant, working_area_id
                   FROM inspection_qgates
                   WHERE is_active AND working_area_id = $1
                   ORDER BY sort_order ASC, id ASC`,
                  [area.id]
              )
          ).rows
        : [];
    return { kind: 'area' as const, area, linked_qgates: linkedQgates };
}

function buildAreaFilterSql(
    allowedAreas: { id: number; source_check_areas: string[]; part_scope_mode: string }[],
    requestedAreaId: number | null,
    params: unknown[]
): string | null {
    if (requestedAreaId !== null) {
        const chosen = allowedAreas.find((a) => a.id === requestedAreaId);
        if (!chosen) return fail(403, 'Anda tidak memiliki izin akses untuk area kerja tersebut.');
        if (chosen.part_scope_mode === 'all_active') return null;
        params.push(chosen.id, chosen.source_check_areas || []);
        const idIdx = params.length - 1;
        const codeIdx = params.length;
        return `(EXISTS (SELECT 1 FROM part_variant_areas pva WHERE pva.part_variant_id = p.id AND pva.working_area_id = $${idIdx}) OR upper(p.check_area_code) = ANY($${codeIdx}::text[]))`;
    }

    if (!allowedAreas.length) return '1 = 0';
    if (allowedAreas.some((a) => a.part_scope_mode === 'all_active')) return null;

    const allIds = allowedAreas.map((a) => a.id);
    const allCodes = [...new Set(allowedAreas.flatMap((a) => a.source_check_areas || []))];
    params.push(allIds, allCodes);
    const idIdx = params.length - 1;
    const codeIdx = params.length;
    return `(EXISTS (SELECT 1 FROM part_variant_areas pva WHERE pva.part_variant_id = p.id AND pva.working_area_id = ANY($${idIdx}::int[])) OR upper(p.check_area_code) = ANY($${codeIdx}::text[]))`;
}

async function resolveEffectivePartPlant(
    db: Pick<PoolClient, 'query'>,
    actor: AccessUser,
    query: Record<string, unknown>,
    requestedAreaId: number | null
): Promise<PlantCode | null> {
    const lockedPlant = getOperatorLockedPlant(actor);
    if (lockedPlant === 'KIIC' || lockedPlant === 'GIIC') {
        return lockedPlant;
    }
    const requestedQgateId = query.qgate_id ? positiveId(query.qgate_id) : null;
    if (requestedQgateId) {
        const qRes = await db.query('SELECT plant FROM inspection_qgates WHERE id = $1 LIMIT 1', [requestedQgateId]);
        const qPlant = normalizePlantFilter(qRes.rows[0]?.plant);
        if (qPlant) return qPlant;
    }
    const explicitPlant = normalizePlantFilter(query.plant);
    if (explicitPlant) return explicitPlant;
    if (requestedAreaId !== null) {
        const aRes = await db.query('SELECT site_plant FROM inspection_working_areas WHERE id = $1 LIMIT 1', [
            requestedAreaId,
        ]);
        const areaPlant = normalizePlantFilter(aRes.rows[0]?.site_plant);
        if (areaPlant) return areaPlant;
    }
    return null;
}

export async function searchPartsForActor(
    actor: AccessUser,
    query: Record<string, unknown>,
    db: Pick<PoolClient, 'query'> = pool
) {
    const q = cleanStr(query.q, 120);
    const requestedAreaId = query.working_area_id ? positiveId(query.working_area_id) : null;
    const limit = Math.min(50, Math.max(1, cleanInt(query.limit, 20)));
    const allowedAreas = await getActorAllowedAreas(actor, {}, db);
    const hasExt = await hasSimplificationSchema(db);
    const plant = hasExt ? await resolveEffectivePartPlant(db, actor, query, requestedAreaId) : normalizePlantFilter(query.plant);

    const conditions: string[] = ['p.is_active = true'];
    const params: unknown[] = [];

    const areaPredicate = buildAreaFilterSql(allowedAreas, requestedAreaId, params);
    if (areaPredicate) conditions.push(areaPredicate);

    if (plant && hasExt) {
        params.push(plant);
        conditions.push(`p.plant = $${params.length}`);
    }

    if (q) {
        params.push(`%${q}%`);
        conditions.push(
            `(p.part_number ILIKE $${params.length} OR p.material_description ILIKE $${params.length} OR p.model ILIKE $${params.length} OR p.unique_code ILIKE $${params.length} OR p.customer ILIKE $${params.length} OR p.supplier_name ILIKE $${params.length})`
        );
    }

    const hasLinesTbl = Boolean(
        (await db.query("SELECT to_regclass(current_schema() || '.inspection_lines') AS tbl")).rows[0]?.tbl
    );
    let usageExpr = '0::int';
    if (hasLinesTbl) {
        if (requestedAreaId !== null) {
            params.push(requestedAreaId);
            usageExpr = `(SELECT COUNT(*)::int
                          FROM inspection_lines l
                          JOIN inspection_batches b ON b.id = l.batch_id
                          WHERE b.status = 'active' AND b.working_area_id = $${params.length} AND l.part_variant_id = p.id)`;
        } else {
            usageExpr = `(SELECT COUNT(*)::int
                          FROM inspection_lines l
                          JOIN inspection_batches b ON b.id = l.batch_id
                          WHERE b.status = 'active' AND l.part_variant_id = p.id)`;
        }
    }

    const extraCols = hasExt
        ? `, p.plant,
                COALESCE((SELECT json_agg(json_build_object('id', s.id, 'code', s.code, 'name', s.name) ORDER BY pvs.sort_order, lower(s.name), s.id)
                          FROM part_variant_subparts pvs JOIN subparts s ON s.id = pvs.subpart_id
                          WHERE pvs.part_variant_id = p.id AND s.is_active), '[]') AS subparts,
                COALESCE((SELECT json_agg(pnt.ng_type_id ORDER BY pnt.sort_order, pnt.ng_type_id)
                          FROM part_ng_types pnt JOIN ng_types nt ON nt.id = pnt.ng_type_id
                          WHERE pnt.part_variant_id = p.id AND nt.is_active), '[]') AS ng_type_ids`
        : '';

    params.push(limit);
    const res = await db.query(
        `SELECT p.id, p.part_number, p.check_area_code, p.material_description, p.model, p.product_type,
                p.manufactured_by, p.customer, p.delivery_by, p.supplier_name, p.unique_code,
                ${usageExpr} AS usage_count
                ${extraCols}
         FROM part_variants p
         WHERE ${conditions.join(' AND ')}
         ORDER BY usage_count DESC, lower(p.part_number) ASC, p.sort_order ASC, p.id ASC
         LIMIT $${params.length}`,
        params
    );
    return res.rows;
}

export async function resolveBarcodeForActor(
    actor: AccessUser,
    query: Record<string, unknown>,
    db: Pick<PoolClient, 'query'> = pool
) {
    // Preserve leading zeros & punctuation cleanly; only trim surrounding whitespace/control chars.
    const rawBarcode = typeof query.barcode === 'string' ? query.barcode.trim().slice(0, 300) : '';
    if (!rawBarcode) fail(400, 'Kode barcode wajib diisi.');
    const requestedAreaId = query.working_area_id ? positiveId(query.working_area_id) : null;
    const allowedAreas = await getActorAllowedAreas(actor, {}, db);
    const hasExt = await hasSimplificationSchema(db);
    const plant = hasExt ? await resolveEffectivePartPlant(db, actor, query, requestedAreaId) : normalizePlantFilter(query.plant);

    const conditions: string[] = ['p.is_active = true'];
    const params: unknown[] = [];
    const areaPredicate = buildAreaFilterSql(allowedAreas, requestedAreaId, params);
    if (areaPredicate) conditions.push(areaPredicate);

    if (plant && hasExt) {
        params.push(plant);
        conditions.push(`p.plant = $${params.length}`);
    }

    params.push(rawBarcode);
    const bIdx = params.length;
    conditions.push(
        `(lower(p.part_number) = lower($${bIdx}) OR lower(p.unique_code) = lower($${bIdx}) OR EXISTS (SELECT 1 FROM part_barcode_aliases ba WHERE ba.part_variant_id = p.id AND ba.is_active AND lower(ba.barcode_value) = lower($${bIdx})))`
    );

    const extraCols = hasExt
        ? `, p.plant,
                COALESCE((SELECT json_agg(json_build_object('id', s.id, 'code', s.code, 'name', s.name) ORDER BY pvs.sort_order, lower(s.name), s.id)
                          FROM part_variant_subparts pvs JOIN subparts s ON s.id = pvs.subpart_id
                          WHERE pvs.part_variant_id = p.id AND s.is_active), '[]') AS subparts,
                COALESCE((SELECT json_agg(pnt.ng_type_id ORDER BY pnt.sort_order, pnt.ng_type_id)
                          FROM part_ng_types pnt JOIN ng_types nt ON nt.id = pnt.ng_type_id
                          WHERE pnt.part_variant_id = p.id AND nt.is_active), '[]') AS ng_type_ids`
        : '';

    const res = await db.query(
        `SELECT p.id, p.part_number, p.check_area_code, p.material_description, p.model,
                p.product_type, p.manufactured_by, p.customer, p.delivery_by, p.supplier_name, p.unique_code
                ${extraCols}
         FROM part_variants p
         WHERE ${conditions.join(' AND ')}
         ORDER BY lower(p.unique_code) ASC, p.id ASC
         LIMIT 50`,
        params
    );

    const items = res.rows;
    const match_type = items.length === 0 ? 'none' : items.length === 1 ? 'exact' : 'multiple';
    return { barcode: rawBarcode, match_type, items };
}

/* ─── Validated Hard Delete & Bulk Delete for Data Master ─── */

export interface BulkDeleteResult {
    deleted_count: number;
    blocked_count: number;
    deleted_ids: number[];
    blocked: Array<{ id: number; label: string; reason: string }>;
}

function parseIdList(rawIds: unknown): number[] {
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
        fail(400, 'Pilih minimal 1 data yang ingin dihapus.');
    }
    const list = rawIds as unknown[];
    if (list.length > 200) {
        fail(400, 'Maksimal 200 data dapat dihapus sekaligus dalam satu proses.');
    }
    const ids = [...new Set(list.map((v) => positiveId(v)))];
    if (!ids.length) fail(400, 'Daftar ID yang dipilih tidak valid.');
    return ids;
}

export async function deletePart(db: PoolClient, actorId: number, idValue: unknown) {
    const id = positiveId(idValue);
    const cur = await db.query('SELECT id, part_number, check_area_code, plant FROM part_variants WHERE id = $1', [id]);
    if (!cur.rowCount) fail(404, 'Data part tidak ditemukan atau sudah dihapus sebelumnya.');
    const row = cur.rows[0];
    const used = await db.query('SELECT COUNT(*)::int AS cnt FROM inspection_lines WHERE part_variant_id = $1', [id]);
    const usedCnt = Number(used.rows[0]?.cnt || 0);
    if (usedCnt > 0) {
        fail(
            409,
            `Part "${row.part_number}" tidak bisa dihapus karena sudah dipakai pada ${usedCnt} catatan riwayat inspeksi. Silakan ubah statusnya menjadi Nonaktif agar tidak muncul di form input.`
        );
    }
    await db.query('DELETE FROM part_variants WHERE id = $1', [id]);
    await audit(db, actorId, 'master.part.delete', 'part_variant', id, row, null, row.plant || 'KIIC');
    return { id, part_number: row.part_number };
}

export async function bulkDeleteParts(db: PoolClient, actorId: number, rawIds: unknown): Promise<BulkDeleteResult> {
    const ids = parseIdList(rawIds);
    const rows = (
        await db.query('SELECT id, part_number, check_area_code, plant FROM part_variants WHERE id = ANY($1::int[])', [ids])
    ).rows as Array<{ id: number; part_number: string; check_area_code: string; plant: string }>;
    const usedMap = new Map<number, number>(
        (
            await db.query(
                'SELECT part_variant_id, COUNT(*)::int AS cnt FROM inspection_lines WHERE part_variant_id = ANY($1::int[]) GROUP BY part_variant_id',
                [ids]
            )
        ).rows.map((r: { part_variant_id: number; cnt: number }) => [r.part_variant_id, Number(r.cnt)])
    );
    const deleted_ids: number[] = [];
    const blocked: Array<{ id: number; label: string; reason: string }> = [];
    for (const row of rows) {
        const cnt = usedMap.get(row.id) || 0;
        if (cnt > 0) {
            blocked.push({
                id: row.id,
                label: `${row.part_number} (${row.check_area_code})`,
                reason: `Sudah dipakai di ${cnt} catatan riwayat inspeksi — ubah ke Nonaktif bila tidak dipakai lagi.`,
            });
        } else {
            deleted_ids.push(row.id);
        }
    }
    if (deleted_ids.length) {
        await db.query('DELETE FROM part_variants WHERE id = ANY($1::int[])', [deleted_ids]);
        await audit(db, actorId, 'master.part.bulk_delete', 'part_variant', deleted_ids.join(','), { ids: deleted_ids }, null);
    }
    return { deleted_count: deleted_ids.length, blocked_count: blocked.length, deleted_ids, blocked };
}

export async function deleteSubpart(db: PoolClient, actorId: number, idValue: unknown) {
    const id = positiveId(idValue);
    const cur = await db.query('SELECT id, code, name, plant FROM subparts WHERE id = $1', [id]);
    if (!cur.rowCount) fail(404, 'Data Spesifik Part NG tidak ditemukan atau sudah dihapus.');
    const row = cur.rows[0];
    const hasDefSp = (
        await db.query(
            "SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'inspection_line_defects' AND column_name = 'subpart_id'"
        )
    ).rowCount;
    const lineCnt = Number((await db.query('SELECT COUNT(*)::int AS cnt FROM inspection_lines WHERE subpart_id = $1', [id])).rows[0]?.cnt || 0);
    const defCnt = hasDefSp
        ? Number((await db.query('SELECT COUNT(*)::int AS cnt FROM inspection_line_defects WHERE subpart_id = $1', [id])).rows[0]?.cnt || 0)
        : 0;
    const totalUsed = lineCnt + defCnt;
    if (totalUsed > 0) {
        fail(
            409,
            `Spesifik Part NG "${row.name}" tidak bisa dihapus karena sudah tercatat pada ${totalUsed} data inspeksi. Ubah statusnya menjadi Nonaktif jika sudah tidak dipakai.`
        );
    }
    await db.query('DELETE FROM subparts WHERE id = $1', [id]);
    await audit(db, actorId, 'master.subpart.delete', 'subpart', id, row, null, row.plant || 'KIIC');
    return { id, name: row.name };
}

export async function bulkDeleteSubparts(db: PoolClient, actorId: number, rawIds: unknown): Promise<BulkDeleteResult> {
    const ids = parseIdList(rawIds);
    const rows = (
        await db.query('SELECT id, code, name, plant FROM subparts WHERE id = ANY($1::int[])', [ids])
    ).rows as Array<{ id: number; code: string; name: string; plant: string }>;
    const hasDefSp = (
        await db.query(
            "SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'inspection_line_defects' AND column_name = 'subpart_id'"
        )
    ).rowCount;
    const lineUsed = new Map<number, number>(
        (
            await db.query('SELECT subpart_id, COUNT(*)::int AS cnt FROM inspection_lines WHERE subpart_id = ANY($1::int[]) GROUP BY subpart_id', [ids])
        ).rows.map((r: { subpart_id: number; cnt: number }) => [r.subpart_id, Number(r.cnt)])
    );
    const defUsed = hasDefSp
        ? new Map<number, number>(
              (
                  await db.query('SELECT subpart_id, COUNT(*)::int AS cnt FROM inspection_line_defects WHERE subpart_id = ANY($1::int[]) GROUP BY subpart_id', [ids])
              ).rows.map((r: { subpart_id: number; cnt: number }) => [r.subpart_id, Number(r.cnt)])
          )
        : new Map<number, number>();
    const deleted_ids: number[] = [];
    const blocked: Array<{ id: number; label: string; reason: string }> = [];
    for (const row of rows) {
        const cnt = (lineUsed.get(row.id) || 0) + (defUsed.get(row.id) || 0);
        if (cnt > 0) {
            blocked.push({
                id: row.id,
                label: `${row.name} (${row.code})`,
                reason: `Sudah tercatat pada ${cnt} data inspeksi — ubah ke Nonaktif saja.`,
            });
        } else {
            deleted_ids.push(row.id);
        }
    }
    if (deleted_ids.length) {
        await db.query('DELETE FROM subparts WHERE id = ANY($1::int[])', [deleted_ids]);
        await audit(db, actorId, 'master.subpart.bulk_delete', 'subpart', deleted_ids.join(','), { ids: deleted_ids }, null);
    }
    return { deleted_count: deleted_ids.length, blocked_count: blocked.length, deleted_ids, blocked };
}

export async function deleteNgType(db: PoolClient, actorId: number, idValue: unknown) {
    const id = positiveId(idValue);
    const cur = await db.query('SELECT id, code, name, plant FROM ng_types WHERE id = $1', [id]);
    if (!cur.rowCount) fail(404, 'Jenis NG tidak ditemukan atau sudah dihapus.');
    const row = cur.rows[0];
    const usedCnt = Number(
        (await db.query('SELECT COUNT(*)::int AS cnt FROM inspection_line_defects WHERE ng_type_id = $1', [id])).rows[0]?.cnt || 0
    );
    if (usedCnt > 0) {
        fail(
            409,
            `Jenis NG "${row.name}" tidak bisa dihapus karena sudah dipakai pada ${usedCnt} rincian NG di riwayat inspeksi. Silakan nonaktifkan saja agar tidak muncul di daftar pilihan.`
        );
    }
    await db.query('DELETE FROM ng_types WHERE id = $1', [id]);
    await audit(db, actorId, 'master.ng_type.delete', 'ng_type', id, row, null);
    return { id, name: row.name };
}

export async function bulkDeleteNgTypes(db: PoolClient, actorId: number, rawIds: unknown): Promise<BulkDeleteResult> {
    const ids = parseIdList(rawIds);
    const rows = (
        await db.query('SELECT id, code, name FROM ng_types WHERE id = ANY($1::int[])', [ids])
    ).rows as Array<{ id: number; code: string; name: string }>;
    const usedMap = new Map<number, number>(
        (
            await db.query(
                'SELECT ng_type_id, COUNT(*)::int AS cnt FROM inspection_line_defects WHERE ng_type_id = ANY($1::int[]) GROUP BY ng_type_id',
                [ids]
            )
        ).rows.map((r: { ng_type_id: number; cnt: number }) => [r.ng_type_id, Number(r.cnt)])
    );
    const deleted_ids: number[] = [];
    const blocked: Array<{ id: number; label: string; reason: string }> = [];
    for (const row of rows) {
        const cnt = usedMap.get(row.id) || 0;
        if (cnt > 0) {
            blocked.push({
                id: row.id,
                label: `${row.name} (${row.code})`,
                reason: `Sudah dipakai pada ${cnt} data temuan NG — ubah ke Nonaktif saja.`,
            });
        } else {
            deleted_ids.push(row.id);
        }
    }
    if (deleted_ids.length) {
        await db.query('DELETE FROM ng_types WHERE id = ANY($1::int[])', [deleted_ids]);
        await audit(db, actorId, 'master.ng_type.bulk_delete', 'ng_type', deleted_ids.join(','), { ids: deleted_ids }, null);
    }
    return { deleted_count: deleted_ids.length, blocked_count: blocked.length, deleted_ids, blocked };
}

export async function deleteWorkingArea(db: PoolClient, actorId: number, idValue: unknown) {
    const id = positiveId(idValue);
    const cur = await db.query('SELECT id, code, name, site_plant FROM inspection_working_areas WHERE id = $1', [id]);
    if (!cur.rowCount) fail(404, 'Area Kerja tidak ditemukan atau sudah dihapus.');
    const row = cur.rows[0];
    const batchCnt = Number(
        (await db.query('SELECT COUNT(*)::int AS cnt FROM inspection_batches WHERE working_area_id = $1', [id])).rows[0]?.cnt || 0
    );
    if (batchCnt > 0) {
        fail(
            409,
            `Area Kerja "${row.name}" tidak bisa dihapus karena sudah memiliki ${batchCnt} riwayat inspeksi. Silakan nonaktifkan saja agar riwayat tetap aman.`
        );
    }
    const qgCnt = Number(
        (await db.query('SELECT COUNT(*)::int AS cnt FROM inspection_qgates WHERE working_area_id = $1', [id])).rows[0]?.cnt || 0
    );
    if (qgCnt > 0) {
        fail(
            409,
            `Area Kerja "${row.name}" masih terhubung dengan ${qgCnt} QGate. Pindahkan atau hapus QGate terkait terlebih dahulu sebelum menghapus Area Kerja ini.`
        );
    }
    await db.query('DELETE FROM role_area_scopes WHERE working_area_id = $1', [id]);
    await db.query('DELETE FROM inspection_working_areas WHERE id = $1', [id]);
    await audit(db, actorId, 'master.area.delete', 'working_area', id, row, null, row.site_plant || 'KIIC');
    return { id, name: row.name };
}

export async function bulkDeleteWorkingAreas(db: PoolClient, actorId: number, rawIds: unknown): Promise<BulkDeleteResult> {
    const ids = parseIdList(rawIds);
    const rows = (
        await db.query('SELECT id, code, name, site_plant FROM inspection_working_areas WHERE id = ANY($1::int[])', [ids])
    ).rows as Array<{ id: number; code: string; name: string; site_plant: string }>;
    const batchUsed = new Map<number, number>(
        (
            await db.query('SELECT working_area_id, COUNT(*)::int AS cnt FROM inspection_batches WHERE working_area_id = ANY($1::int[]) GROUP BY working_area_id', [ids])
        ).rows.map((r: { working_area_id: number; cnt: number }) => [r.working_area_id, Number(r.cnt)])
    );
    const qgUsed = new Map<number, number>(
        (
            await db.query('SELECT working_area_id, COUNT(*)::int AS cnt FROM inspection_qgates WHERE working_area_id = ANY($1::int[]) GROUP BY working_area_id', [ids])
        ).rows.map((r: { working_area_id: number; cnt: number }) => [r.working_area_id, Number(r.cnt)])
    );
    const deleted_ids: number[] = [];
    const blocked: Array<{ id: number; label: string; reason: string }> = [];
    for (const row of rows) {
        const bCnt = batchUsed.get(row.id) || 0;
        const qCnt = qgUsed.get(row.id) || 0;
        if (bCnt > 0) {
            blocked.push({ id: row.id, label: `${row.name} (${row.code})`, reason: `Memiliki ${bCnt} riwayat inspeksi.` });
        } else if (qCnt > 0) {
            blocked.push({ id: row.id, label: `${row.name} (${row.code})`, reason: `Masih terhubung ke ${qCnt} QGate.` });
        } else {
            deleted_ids.push(row.id);
        }
    }
    if (deleted_ids.length) {
        await db.query('DELETE FROM role_area_scopes WHERE working_area_id = ANY($1::int[])', [deleted_ids]);
        await db.query('DELETE FROM inspection_working_areas WHERE id = ANY($1::int[])', [deleted_ids]);
        await audit(db, actorId, 'master.area.bulk_delete', 'working_area', deleted_ids.join(','), { ids: deleted_ids }, null);
    }
    return { deleted_count: deleted_ids.length, blocked_count: blocked.length, deleted_ids, blocked };
}

export async function deleteQGate(db: PoolClient, actorId: number, idValue: unknown) {
    const id = positiveId(idValue);
    const cur = await db.query('SELECT id, code, name, plant FROM inspection_qgates WHERE id = $1', [id]);
    if (!cur.rowCount) fail(404, 'QGate tidak ditemukan atau sudah dihapus.');
    const row = cur.rows[0];
    const usedCnt = Number(
        (await db.query('SELECT COUNT(*)::int AS cnt FROM inspection_batches WHERE qgate_id = $1', [id])).rows[0]?.cnt || 0
    );
    if (usedCnt > 0) {
        fail(
            409,
            `QGate "${row.name}" tidak bisa dihapus karena sudah digunakan pada ${usedCnt} riwayat inspeksi. Silakan nonaktifkan saja agar tidak muncul di form input.`
        );
    }
    await db.query('DELETE FROM inspection_qgates WHERE id = $1', [id]);
    await audit(db, actorId, 'master.qgate.delete', 'qgate', id, row, null, row.plant || 'KIIC');
    return { id, name: row.name };
}

export async function bulkDeleteQGates(db: PoolClient, actorId: number, rawIds: unknown): Promise<BulkDeleteResult> {
    const ids = parseIdList(rawIds);
    const rows = (
        await db.query('SELECT id, code, name, plant FROM inspection_qgates WHERE id = ANY($1::int[])', [ids])
    ).rows as Array<{ id: number; code: string; name: string; plant: string }>;
    const usedMap = new Map<number, number>(
        (
            await db.query('SELECT qgate_id, COUNT(*)::int AS cnt FROM inspection_batches WHERE qgate_id = ANY($1::int[]) GROUP BY qgate_id', [ids])
        ).rows.map((r: { qgate_id: number; cnt: number }) => [r.qgate_id, Number(r.cnt)])
    );
    const deleted_ids: number[] = [];
    const blocked: Array<{ id: number; label: string; reason: string }> = [];
    for (const row of rows) {
        const cnt = usedMap.get(row.id) || 0;
        if (cnt > 0) {
            blocked.push({
                id: row.id,
                label: `${row.name} (${row.code})`,
                reason: `Sudah digunakan pada ${cnt} riwayat inspeksi.`,
            });
        } else {
            deleted_ids.push(row.id);
        }
    }
    if (deleted_ids.length) {
        await db.query('DELETE FROM inspection_qgates WHERE id = ANY($1::int[])', [deleted_ids]);
        await audit(db, actorId, 'master.qgate.bulk_delete', 'qgate', deleted_ids.join(','), { ids: deleted_ids }, null);
    }
    return { deleted_count: deleted_ids.length, blocked_count: blocked.length, deleted_ids, blocked };
}

export type CopyMasterEntity = 'parts' | 'subparts' | 'ng_types' | 'qgates';

export interface CopyToPlantResult {
    entity: CopyMasterEntity;
    target_plant: PlantCode;
    copied_count: number;
    skipped_count: number;
    promoted_count: number;
    copied_ids: number[];
    skipped: Array<{ id: number; label: string; reason: string }>;
}

function normalizeCopyEntity(value: unknown): CopyMasterEntity {
    if (typeof value !== 'string') throw fail(400, 'Jenis data master yang disalin tidak valid.');
    const v = value.trim().toLowerCase();
    if (v === 'parts' || v === 'subparts' || v === 'qgates') return v;
    if (v === 'ng_types' || v === 'ng-types') return 'ng_types';
    throw fail(400, 'Tipe data master untuk disalin harus Part Master, Spesifik Part NG, Jenis NG, atau Location.');
}

async function buildCollisionFreePartUniqueCode(
    db: PoolClient,
    partNumber: string,
    checkAreaCode: string,
    materialDescription: string,
    model: string,
    targetPlant: PlantCode,
    sourceId: number
): Promise<string> {
    const base = `${buildDefaultUniqueCode(partNumber, checkAreaCode, materialDescription, model)} || ${targetPlant}`;
    let candidate = base.slice(0, 500);
    let suffix = 0;
    // part_variants_unique_code_ci is global across plants, so disambiguate if already taken.
    for (;;) {
        const exists = await db.query('SELECT 1 FROM part_variants WHERE lower(unique_code) = lower($1) LIMIT 1', [
            candidate,
        ]);
        if (!exists.rowCount) return candidate;
        suffix += 1;
        const tag = suffix === 1 ? ` #${sourceId}` : ` #${sourceId}-${suffix}`;
        candidate = `${base.slice(0, Math.max(10, 500 - tag.length))}${tag}`;
    }
}

function findMatchingTargetAreaId(
    srcCheckAreas: string[] | null,
    targetAreas: Array<{ id: number; code: string; name: string; source_check_areas: string[] }>
): number | null {
    const cleanSrc = Array.isArray(srcCheckAreas)
        ? srcCheckAreas.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean)
        : [];
    if (!cleanSrc.length) return null;
    const matched = targetAreas.filter((ta) =>
        (ta.source_check_areas || []).some((code) => cleanSrc.includes(String(code || '').trim().toUpperCase()))
    );
    return matched.length === 1 ? matched[0].id : null;
}

/**
 * Copy selected Data Master records across plants (KIIC <-> GIIC) while preserving
 * global unique constraints, target video folders, and plant-level relations.
 */
export async function copyMasterItemsToPlant(
    db: PoolClient,
    actorId: number,
    raw: Record<string, unknown>
): Promise<CopyToPlantResult> {
    if (!(await hasSimplificationSchema(db))) {
        fail(400, 'Skema multi-plant belum diterapkan di database ini.');
    }
    const entity = normalizeCopyEntity(raw.entity);
    const ids = parseIdList(raw.ids);
    const parsedTargetPlant = normalizePlantFilter(raw.target_plant);
    if (!parsedTargetPlant) {
        throw fail(400, 'Plant tujuan wajib dipilih (KIIC atau GIIC).');
    }
    const targetPlant: PlantCode = parsedTargetPlant;

    const copied_ids: number[] = [];
    const skipped: Array<{ id: number; label: string; reason: string }> = [];
    let promoted_count = 0;

    if (entity === 'subparts') {
        const rows = (
            await db.query(
                'SELECT id, code, name, plant, is_active, sort_order FROM subparts WHERE id = ANY($1::int[]) ORDER BY id ASC',
                [ids]
            )
        ).rows as Array<{ id: number; code: string; name: string; plant: PlantCode; is_active: boolean; sort_order: number }>;

        for (const row of rows) {
            const srcPlant = (row.plant || 'KIIC') as PlantCode;
            const label = `${row.name} (${row.code})`;
            if (srcPlant === targetPlant) {
                skipped.push({ id: row.id, label, reason: `Sudah berada di plant ${targetPlant}.` });
                continue;
            }
            const dup = await db.query(
                'SELECT id FROM subparts WHERE plant = $1 AND (lower(code) = lower($2) OR lower(name) = lower($3)) LIMIT 1',
                [targetPlant, row.code, row.name]
            );
            if (dup.rowCount) {
                skipped.push({
                    id: row.id,
                    label,
                    reason: `Nama atau kode Spesifik Part NG sudah ada di ${targetPlant}.`,
                });
                continue;
            }
            const ins = await db.query(
                'INSERT INTO subparts(code, name, plant, is_active, sort_order) VALUES($1, $2, $3, $4, $5) RETURNING id',
                [row.code, row.name, targetPlant, row.is_active, row.sort_order]
            );
            const newId = Number(ins.rows[0].id);
            copied_ids.push(newId);
            await audit(
                db,
                actorId,
                'master.subpart.copy',
                'subpart',
                newId,
                { source_id: row.id, source_plant: srcPlant },
                { id: newId, code: row.code, name: row.name, plant: targetPlant },
                targetPlant
            );
        }
    } else if (entity === 'ng_types') {
        const rows = (
            await db.query(
                'SELECT id, code, name, ng_group, plant, is_active, sort_order FROM ng_types WHERE id = ANY($1::int[]) ORDER BY id ASC',
                [ids]
            )
        ).rows as Array<{ id: number; code: string; name: string; ng_group: string; plant: 'ALL' | PlantCode }>;

        for (const row of rows) {
            const srcPlant = (row.plant || 'ALL') as 'ALL' | PlantCode;
            const label = `${row.name} (${row.code})`;
            if (srcPlant === 'ALL') {
                skipped.push({ id: row.id, label, reason: 'Sudah aktif untuk kedua plant (KIIC & GIIC).' });
                continue;
            }
            if (srcPlant === targetPlant) {
                skipped.push({ id: row.id, label, reason: `Sudah berada di plant ${targetPlant}.` });
                continue;
            }
            // ng_types has global lower(code)/lower(name) indexes, so cross-plant copy promotes plant to ALL.
            await db.query("UPDATE ng_types SET plant = 'ALL', updated_at = now() WHERE id = $1", [row.id]);
            copied_ids.push(row.id);
            promoted_count += 1;
            await audit(
                db,
                actorId,
                'master.ng_type.copy',
                'ng_type',
                row.id,
                { plant: srcPlant },
                { plant: 'ALL', target_plant: targetPlant },
                targetPlant
            );
        }
    } else if (entity === 'qgates') {
        const rows = (
            await db.query(
                `SELECT q.id, q.code, q.name, q.plant, q.working_area_id, q.is_active, q.sort_order,
                        wa.source_check_areas AS working_area_check_areas
                 FROM inspection_qgates q
                 LEFT JOIN inspection_working_areas wa ON wa.id = q.working_area_id
                 WHERE q.id = ANY($1::int[])
                 ORDER BY q.id ASC`,
                [ids]
            )
        ).rows as Array<{
            id: number;
            code: string;
            name: string;
            plant: PlantCode;
            working_area_id: number | null;
            is_active: boolean;
            sort_order: number;
            working_area_check_areas: string[] | null;
        }>;
        const targetAreas = (
            await db.query(
                `SELECT id, code, name, source_check_areas
                 FROM inspection_working_areas
                 WHERE site_plant = $1 AND area_type = 'internal'
                 ORDER BY sort_order ASC, id ASC`,
                [targetPlant]
            )
        ).rows as Array<{ id: number; code: string; name: string; source_check_areas: string[] }>;

        for (const row of rows) {
            const srcPlant = (row.plant || 'KIIC') as PlantCode;
            const label = `${row.name} (${row.code})`;
            if (srcPlant === targetPlant) {
                skipped.push({ id: row.id, label, reason: `Sudah berada di plant ${targetPlant}.` });
                continue;
            }
            const dup = await db.query(
                'SELECT id FROM inspection_qgates WHERE plant = $1 AND (lower(code) = lower($2) OR lower(name) = lower($3)) LIMIT 1',
                [targetPlant, row.code, row.name]
            );
            if (dup.rowCount) {
                skipped.push({
                    id: row.id,
                    label,
                    reason: `Nama atau kode Location sudah ada di ${targetPlant}.`,
                });
                continue;
            }
            const targetWorkingAreaId = row.working_area_id
                ? findMatchingTargetAreaId(row.working_area_check_areas, targetAreas)
                : null;
            const ins = await db.query(
                `INSERT INTO inspection_qgates(code, name, plant, working_area_id, is_active, sort_order)
                 VALUES($1, $2, $3, $4, $5, $6)
                 RETURNING id`,
                [row.code, row.name, targetPlant, targetWorkingAreaId, row.is_active, row.sort_order]
            );
            const newId = Number(ins.rows[0].id);
            copied_ids.push(newId);
            await audit(
                db,
                actorId,
                'master.qgate.copy',
                'qgate',
                newId,
                { source_id: row.id, source_plant: srcPlant },
                { id: newId, code: row.code, name: row.name, plant: targetPlant, working_area_id: targetWorkingAreaId },
                targetPlant
            );
        }
    } else {
        const srcRows = (
            await db.query(
                `SELECT id, plant, part_number, check_area_code, material_description, model, product_type,
                        manufactured_by, customer, delivery_by, supplier_name, supplier_nick_name,
                        is_active, sort_order
                 FROM part_variants
                 WHERE id = ANY($1::int[])
                 ORDER BY id ASC`,
                [ids]
            )
        ).rows as Array<{
            id: number;
            plant: PlantCode;
            part_number: string;
            check_area_code: string;
            material_description: string;
            model: string;
            product_type: string;
            manufactured_by: string;
            customer: string;
            delivery_by: string;
            supplier_name: string;
            supplier_nick_name: string;
            is_active: boolean;
            sort_order: number;
        }>;
        const targetAreas = (
            await db.query(
                `SELECT id, code, name, source_check_areas
                 FROM inspection_working_areas
                 WHERE site_plant = $1 AND area_type = 'internal'
                 ORDER BY sort_order ASC, id ASC`,
                [targetPlant]
            )
        ).rows as Array<{ id: number; code: string; name: string; source_check_areas: string[] }>;

        for (const src of srcRows) {
            const srcPlant = (src.plant || 'KIIC') as PlantCode;
            const label = `${src.part_number} (${src.check_area_code})`;
            if (srcPlant === targetPlant) {
                skipped.push({ id: src.id, label, reason: `Sudah berada di plant ${targetPlant}.` });
                continue;
            }
            const dup = await db.query(
                'SELECT id FROM part_variants WHERE plant = $1 AND lower(part_number) = lower($2) AND upper(check_area_code) = upper($3) LIMIT 1',
                [targetPlant, src.part_number, src.check_area_code]
            );
            if (dup.rowCount) {
                skipped.push({
                    id: src.id,
                    label,
                    reason: `Part dan Check Area yang sama sudah ada di ${targetPlant}.`,
                });
                continue;
            }

            const uniqueCode = await buildCollisionFreePartUniqueCode(
                db,
                src.part_number,
                src.check_area_code,
                src.material_description || '',
                src.model || '',
                targetPlant,
                src.id
            );

            const ins = await db.query(
                `INSERT INTO part_variants(
                   part_number, check_area_code, plant, material_description, model, product_type,
                   manufactured_by, customer, delivery_by, supplier_name, supplier_nick_name,
                   unique_code, is_active, sort_order
                 ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
                 RETURNING id`,
                [
                    src.part_number,
                    src.check_area_code,
                    targetPlant,
                    src.material_description || '',
                    src.model || '',
                    src.product_type || '',
                    src.manufactured_by || '',
                    src.customer || '',
                    src.delivery_by || '',
                    src.supplier_name || '',
                    src.supplier_nick_name || '',
                    uniqueCode,
                    src.is_active,
                    src.sort_order,
                ]
            );
            const newPartId = Number(ins.rows[0].id);

            // Map target working areas by check_area_code and any overlapping source area check codes
            const areaIds = new Set<number>(await resolveWorkingAreaIdsForPart(db, src.check_area_code, targetPlant));
            const srcLinkedAreas = (
                await db.query(
                    `SELECT wa.source_check_areas
                     FROM part_variant_areas pva
                     JOIN inspection_working_areas wa ON wa.id = pva.working_area_id
                     WHERE pva.part_variant_id = $1`,
                    [src.id]
                )
            ).rows as Array<{ source_check_areas: string[] }>;
            for (const sa of srcLinkedAreas) {
                const matchedId = findMatchingTargetAreaId(sa.source_check_areas, targetAreas);
                if (matchedId) areaIds.add(matchedId);
            }
            for (const areaId of areaIds) {
                await db.query(
                    'INSERT INTO part_variant_areas(part_variant_id, working_area_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
                    [newPartId, areaId]
                );
            }

            // Copy barcode aliases
            const aliasRows = (
                await db.query(
                    'SELECT barcode_value FROM part_barcode_aliases WHERE part_variant_id = $1 AND is_active ORDER BY id ASC',
                    [src.id]
                )
            ).rows as Array<{ barcode_value: string }>;
            for (const a of aliasRows) {
                await db.query('INSERT INTO part_barcode_aliases(part_variant_id, barcode_value) VALUES($1,$2)', [
                    newPartId,
                    a.barcode_value,
                ]);
            }

            // Map/clone Spesifik Part NG (subparts) into target plant
            const linkedSubparts = (
                await db.query(
                    `SELECT s.id, s.code, s.name, s.is_active, s.sort_order, pvs.sort_order AS link_sort
                     FROM part_variant_subparts pvs
                     JOIN subparts s ON s.id = pvs.subpart_id
                     WHERE pvs.part_variant_id = $1
                     ORDER BY pvs.sort_order ASC, s.id ASC`,
                    [src.id]
                )
            ).rows as Array<{ id: number; code: string; name: string; is_active: boolean; sort_order: number; link_sort: number }>;
            for (let idx = 0; idx < linkedSubparts.length; idx++) {
                const sp = linkedSubparts[idx];
                const existingSp = await db.query(
                    'SELECT id FROM subparts WHERE plant = $1 AND (lower(code) = lower($2) OR lower(name) = lower($3)) LIMIT 1',
                    [targetPlant, sp.code, sp.name]
                );
                let targetSubpartId: number;
                if (existingSp.rowCount) {
                    targetSubpartId = Number(existingSp.rows[0].id);
                } else {
                    const insSp = await db.query(
                        'INSERT INTO subparts(code, name, plant, is_active, sort_order) VALUES($1,$2,$3,$4,$5) RETURNING id',
                        [sp.code, sp.name, targetPlant, sp.is_active, sp.sort_order]
                    );
                    targetSubpartId = Number(insSp.rows[0].id);
                }
                await db.query(
                    'INSERT INTO part_variant_subparts(part_variant_id, subpart_id, sort_order) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
                    [newPartId, targetSubpartId, idx]
                );
            }

            // Link Jenis NG and promote any opposite-plant-only NG type to ALL
            const linkedNgs = (
                await db.query(
                    `SELECT nt.id, nt.plant, pnt.sort_order AS link_sort
                     FROM part_ng_types pnt
                     JOIN ng_types nt ON nt.id = pnt.ng_type_id
                     WHERE pnt.part_variant_id = $1
                     ORDER BY pnt.sort_order ASC, nt.id ASC`,
                    [src.id]
                )
            ).rows as Array<{ id: number; plant: 'ALL' | PlantCode; link_sort: number }>;
            for (let idx = 0; idx < linkedNgs.length; idx++) {
                const nt = linkedNgs[idx];
                if (nt.plant !== 'ALL' && nt.plant !== targetPlant) {
                    await db.query("UPDATE ng_types SET plant = 'ALL', updated_at = now() WHERE id = $1", [nt.id]);
                }
                await db.query(
                    'INSERT INTO part_ng_types(part_variant_id, ng_type_id, sort_order) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
                    [newPartId, nt.id, idx]
                );
            }

            await ensureBarcodeFolderForPart(db, {
                partNumber: src.part_number,
                plant: targetPlant,
                partName: src.material_description || '',
                description: src.model ? `Model: ${src.model}` : undefined,
                actorId,
            });

            copied_ids.push(newPartId);
            await audit(
                db,
                actorId,
                'master.part.copy',
                'part_variant',
                newPartId,
                { source_id: src.id, source_plant: srcPlant },
                { id: newPartId, part_number: src.part_number, check_area_code: src.check_area_code, plant: targetPlant },
                targetPlant
            );
        }
    }

    return {
        entity,
        target_plant: targetPlant,
        copied_count: copied_ids.length,
        skipped_count: skipped.length,
        promoted_count,
        copied_ids,
        skipped,
    };
}
