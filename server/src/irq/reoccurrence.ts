import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { Pool } from 'pg';
import ExcelJS from 'exceljs';
import { pool as defaultPool, UPLOAD_DIR } from '../db';
import type { AccessUser } from '../access/repository';
import { audit, fail } from '../access/administration';
import {
    cleanText,
    getActorScopeConstraint,
    isSystemSuperAdmin,
    MAX_INSPECTION_PHOTO_BYTES,
    parseStrictPositiveInt,
    validateIsoDateString,
} from './validation';
import { normalizePlacementPlantFilter } from './masters';
import { ensurePhase3Bootstrap } from './phase3Bootstrap';

export function isNonOperatorActor(actor: AccessUser | null | undefined): boolean {
    if (!actor) return false;
    const roleLower = (actor.role_name || '').trim().toLowerCase();
    if (roleLower === 'super admin') return true;
    if (actor.workstation_bound) return false;
    if (roleLower.includes('operator')) return false;
    return true;
}

function getCurrentWibDateIso(now: Date = new Date()): string {
    const wibMs = now.getTime() + 7 * 60 * 60 * 1000;
    const wib = new Date(wibMs);
    const h = wib.getUTCHours();
    // Follow QGate working-day rule: 00:00..07:59 WIB belongs to previous working date (H-1)
    if (h < 8) {
        wib.setUTCDate(wib.getUTCDate() - 1);
    }
    return wib.toISOString().slice(0, 10);
}

function detectImageMagic(buf: Buffer): { mime: string; ext: string } | null {
    if (buf.length < 12) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
        return { mime: 'image/jpeg', ext: '.jpg' };
    }
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
        return { mime: 'image/png', ext: '.png' };
    }
    if (
        buf[0] === 0x52 &&
        buf[1] === 0x49 &&
        buf[2] === 0x46 &&
        buf[3] === 0x46 &&
        buf[8] === 0x57 &&
        buf[9] === 0x45 &&
        buf[10] === 0x42 &&
        buf[11] === 0x50
    ) {
        return { mime: 'image/webp', ext: '.webp' };
    }
    return null;
}

export interface ReoccurrenceAlertItem {
    plant: string;
    working_date: string;
    part_number: string;
    part_name: string;
    model: string;
    ng_type_id: number;
    ng_type_name: string;
    spesifik_part_ng: string;
    occurrence_count: number;
    total_ng_qty: number;
    total_repair_ok: number;
    last_occurred_at: string;
    prev_occurred_date: string | null;
}

type ReoccurrenceAlertResult = {
    enabled: boolean;
    count: number;
    working_date: string;
    items: ReoccurrenceAlertItem[];
};

const REOCC_ALERTS_CACHE_TTL_MS = 10_000;
const reoccAlertsCache = new Map<string, { value: ReoccurrenceAlertResult; expiresAt: number }>();
const reoccAlertsInFlight = new Map<string, Promise<ReoccurrenceAlertResult>>();

export function invalidateReoccurrenceAlertsCache(): void {
    reoccAlertsCache.clear();
}

/**
 * Returns same-day Re-Occurrence alerts (>= 2x same plant + part + jenis NG + spesifik part NG + date)
 * for all non-Operator roles (Admin QC, Supervisor, Super Admin).
 * Uses short-TTL caching + in-flight deduplication so concurrent notification polls
 * share one DB query instead of hammering PostgreSQL.
 */
export async function getReoccurrenceAlerts(
    actor: AccessUser,
    query: Record<string, unknown> = {},
    pool: Pool = defaultPool
): Promise<ReoccurrenceAlertResult> {
    if (!isNonOperatorActor(actor)) {
        return { enabled: false, count: 0, working_date: getCurrentWibDateIso(), items: [] };
    }

    const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
    const scope = await getActorScopeConstraint(actor, pool);
    const targetDate = validateIsoDateString(query.working_date) || getCurrentWibDateIso();

    if (!isSuper && !scope.unrestricted && !scope.allowedAreaIds.length) {
        return { enabled: true, count: 0, working_date: targetDate, items: [] };
    }

    const plantFilter = normalizePlacementPlantFilter(query.plant);
    const useCache = pool === defaultPool && process.env.NODE_ENV !== 'test';
    const scopeKey = isSuper || scope.unrestricted ? 'all' : [...scope.allowedAreaIds].sort((a, b) => a - b).join(',');
    const cacheKey = `${targetDate}|${plantFilter || 'ALL'}|${scopeKey}`;

    if (useCache) {
        const cached = reoccAlertsCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.value;
        }
        const pending = reoccAlertsInFlight.get(cacheKey);
        if (pending) {
            return pending;
        }
    }

    const loadAlerts = async (): Promise<ReoccurrenceAlertResult> => {
        const conditions: string[] = [
            "b.status = 'active'",
            'b.working_date = $1::date',
        ];
        const params: unknown[] = [targetDate];

        if (!isSuper && !scope.unrestricted) {
            params.push(scope.allowedAreaIds);
            conditions.push(`b.working_area_id = ANY($${params.length}::int[])`);
        }

        if (plantFilter) {
            params.push(plantFilter);
            conditions.push(`b.plant = $${params.length}`);
        }

        const spExpr =
            "COALESCE(NULLIF(btrim(d.subpart_name_snapshot), ''), NULLIF(btrim(d.specified_ng_part), ''), 'Umum / Tanpa Spesifik')";

        const res = await pool.query(
            `WITH day_clusters AS (
                SELECT
                    b.plant,
                    to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
                    l.part_number,
                    MAX(l.part_name) AS part_name,
                    MAX(l.model) AS model,
                    d.ng_type_id,
                    MAX(d.ng_type_name_snapshot) AS ng_type_name,
                    ${spExpr} AS spesifik_part_ng,
                    COUNT(DISTINCT b.id)::int AS occurrence_count,
                    COALESCE(SUM(d.ng_qty), 0)::int AS total_ng_qty,
                    COALESCE(SUM(d.repair_ok_qty), 0)::int AS total_repair_ok,
                    MAX(COALESCE(b.client_submitted_at, b.created_at)) AS last_occurred_at
                FROM inspection_batches b
                JOIN inspection_lines l ON l.batch_id = b.id
                JOIN inspection_line_defects d ON d.line_id = l.id
                WHERE ${conditions.join(' AND ')}
                GROUP BY b.plant, b.working_date, l.part_number, d.ng_type_id, ${spExpr}
                HAVING COUNT(DISTINCT b.id) >= 2
            )
            SELECT
                c.*,
                (
                    SELECT to_char(MAX(b2.working_date), 'YYYY-MM-DD')
                    FROM inspection_batches b2
                    JOIN inspection_lines l2 ON l2.batch_id = b2.id
                    JOIN inspection_line_defects d2 ON d2.line_id = l2.id
                    WHERE b2.status = 'active'
                      AND b2.plant = c.plant
                      AND l2.part_number = c.part_number
                      AND d2.ng_type_id = c.ng_type_id
                      AND COALESCE(NULLIF(btrim(d2.subpart_name_snapshot), ''), NULLIF(btrim(d2.specified_ng_part), ''), 'Umum / Tanpa Spesifik') = c.spesifik_part_ng
                      AND b2.working_date < c.working_date::date
                ) AS prev_occurred_date
            FROM day_clusters c
            ORDER BY c.occurrence_count DESC, c.last_occurred_at DESC
            LIMIT 25`,
            params
        );

        const items: ReoccurrenceAlertItem[] = res.rows.map((r) => ({
            plant: String(r.plant || 'KIIC'),
            working_date: String(r.working_date || targetDate),
            part_number: String(r.part_number || ''),
            part_name: String(r.part_name || ''),
            model: String(r.model || ''),
            ng_type_id: Number(r.ng_type_id || 0),
            ng_type_name: String(r.ng_type_name || ''),
            spesifik_part_ng: String(r.spesifik_part_ng || 'Umum / Tanpa Spesifik'),
            occurrence_count: Number(r.occurrence_count || 0),
            total_ng_qty: Number(r.total_ng_qty || 0),
            total_repair_ok: Number(r.total_repair_ok || 0),
            last_occurred_at: r.last_occurred_at ? new Date(r.last_occurred_at).toISOString() : new Date().toISOString(),
            prev_occurred_date: r.prev_occurred_date ? String(r.prev_occurred_date) : null,
        }));

        const result: ReoccurrenceAlertResult = {
            enabled: true,
            count: items.length,
            working_date: targetDate,
            items,
        };
        if (useCache) {
            if (reoccAlertsCache.size > 128) reoccAlertsCache.clear();
            reoccAlertsCache.set(cacheKey, { value: result, expiresAt: Date.now() + REOCC_ALERTS_CACHE_TTL_MS });
        }
        return result;
    };

    if (!useCache) {
        return loadAlerts();
    }

    const promise = loadAlerts().finally(() => {
        reoccAlertsInFlight.delete(cacheKey);
    });
    reoccAlertsInFlight.set(cacheKey, promise);
    return promise;
}

/**
 * Full Re-Occurrence Analytics, Management KPIs (by Plant/Part/NG/Spesifik),
 * Exploded Doughnut Chart & Animated Bar Chart datasets, Last Occurred Date,
 * and Master Quality Report rows with defect photos.
 */
export async function getReoccurrenceAnalytics(
    actor: AccessUser,
    query: Record<string, unknown> = {},
    pool: Pool = defaultPool
) {
    if (!isNonOperatorActor(actor)) {
        fail(403, 'Menu Re-Occurrence Problem hanya dapat diakses oleh role selain Operator.');
    }
    await ensurePhase3Bootstrap(pool);

    const isSuper = await isSystemSuperAdmin(actor.role_id, pool);
    const scope = await getActorScopeConstraint(actor, pool);

    const conditions: string[] = ["b.status = 'active'"];
    const params: unknown[] = [];

    if (!isSuper && !scope.unrestricted) {
        if (!scope.allowedAreaIds.length) {
            conditions.push('1 = 0');
        } else {
            params.push(scope.allowedAreaIds);
            conditions.push(`b.working_area_id = ANY($${params.length}::int[])`);
        }
    }

    const plantFilter = normalizePlacementPlantFilter(query.plant);
    if (plantFilter) {
        params.push(plantFilter);
        conditions.push(`b.plant = $${params.length}`);
    }

    const dateFrom = validateIsoDateString(query.date_from);
    if (dateFrom) {
        params.push(dateFrom);
        conditions.push(`b.working_date >= $${params.length}::date`);
    }

    const dateTo = validateIsoDateString(query.date_to);
    if (dateTo) {
        params.push(dateTo);
        conditions.push(`b.working_date <= $${params.length}::date`);
    }

    const partQ = typeof query.part === 'string' ? query.part.trim().slice(0, 120) : '';
    if (partQ) {
        params.push(`%${partQ}%`);
        conditions.push(`(l.part_number ILIKE $${params.length} OR l.part_name ILIKE $${params.length} OR l.model ILIKE $${params.length})`);
    }

    const ngTypeId = parseStrictPositiveInt(query.ng_type_id);
    if (ngTypeId) {
        params.push(ngTypeId);
        conditions.push(`d.ng_type_id = $${params.length}`);
    } else if (typeof query.ng_type === 'string' && query.ng_type.trim()) {
        params.push(`%${query.ng_type.trim().slice(0, 120)}%`);
        conditions.push(`d.ng_type_name_snapshot ILIKE $${params.length}`);
    }

    const spExpr =
        "COALESCE(NULLIF(btrim(d.subpart_name_snapshot), ''), NULLIF(btrim(d.specified_ng_part), ''), 'Umum / Tanpa Spesifik')";

    const spesifikQ = typeof query.spesifik_part_ng === 'string' ? query.spesifik_part_ng.trim().slice(0, 120) : '';
    if (spesifikQ) {
        params.push(`%${spesifikQ}%`);
        conditions.push(`${spExpr} ILIKE $${params.length}`);
    }

    const minCount = Math.max(1, Math.min(20, Number(query.min_count) || 2));
    const whereSql = `WHERE ${conditions.join(' AND ')}`;

    const clusterSql = `
        WITH base_defects AS (
            SELECT
                b.id AS batch_id,
                b.receipt_code,
                b.plant,
                b.working_date,
                COALESCE(b.shift_name_snapshot, '') AS working_shift,
                COALESCE(b.qgate_name_snapshot, '') AS location_name,
                COALESCE(b.working_area_name_snapshot, '') AS working_area_name,
                COALESCE(b.inspector_name_snapshot, u.name, '') AS inspector_name,
                COALESCE(b.client_submitted_at, b.created_at) AS submitted_at,
                l.id AS line_id,
                l.part_number,
                COALESCE(l.part_name, '') AS part_name,
                COALESCE(l.model, '') AS model,
                COALESCE(l.method_name_snapshot, '') AS checking_method,
                l.total_ok,
                l.total_ng AS line_total_ng,
                l.total_instant_repair AS line_repair_ok,
                d.id AS defect_id,
                d.ng_type_id,
                COALESCE(d.ng_type_name_snapshot, '') AS ng_type_name,
                ${spExpr} AS spesifik_part_ng,
                d.ng_qty AS defect_ng_qty,
                d.repair_ok_qty AS defect_repair_ok,
                COALESCE(l.remarks, '') AS remark
            FROM inspection_batches b
            JOIN inspection_lines l ON l.batch_id = b.id
            JOIN inspection_line_defects d ON d.line_id = l.id
            LEFT JOIN users u ON u.id = b.inspector_user_id
            ${whereSql}
        ),
        same_day_counts AS (
            SELECT
                plant,
                working_date,
                part_number,
                ng_type_id,
                spesifik_part_ng,
                COUNT(DISTINCT batch_id)::int AS reoccurrence_same_day
            FROM base_defects
            GROUP BY plant, working_date, part_number, ng_type_id, spesifik_part_ng
        ),
        global_last AS (
            SELECT
                b2.plant,
                l2.part_number,
                d2.ng_type_id,
                COALESCE(NULLIF(btrim(d2.subpart_name_snapshot), ''), NULLIF(btrim(d2.specified_ng_part), ''), 'Umum / Tanpa Spesifik') AS spesifik_part_ng,
                MAX(COALESCE(b2.client_submitted_at, b2.created_at)) AS last_occurred_at,
                to_char(MAX(b2.working_date), 'YYYY-MM-DD') AS last_occurred_date,
                COUNT(DISTINCT b2.id)::int AS all_time_occurrences
            FROM inspection_batches b2
            JOIN inspection_lines l2 ON l2.batch_id = b2.id
            JOIN inspection_line_defects d2 ON d2.line_id = l2.id
            WHERE b2.status = 'active'
            GROUP BY b2.plant, l2.part_number, d2.ng_type_id,
                COALESCE(NULLIF(btrim(d2.subpart_name_snapshot), ''), NULLIF(btrim(d2.specified_ng_part), ''), 'Umum / Tanpa Spesifik')
        )
        SELECT
            bd.*,
            to_char(bd.working_date, 'YYYY-MM-DD') AS working_date_str,
            sc.reoccurrence_same_day,
            gl.last_occurred_at,
            gl.last_occurred_date,
            gl.all_time_occurrences,
            COALESCE(
                (SELECT json_agg(json_build_object(
                    'id', p.id,
                    'original_name', p.original_name
                ) ORDER BY p.id ASC)
                 FROM inspection_line_photos p
                 WHERE p.defect_id = bd.defect_id OR (p.defect_id IS NULL AND p.line_id = bd.line_id)),
                '[]'::json
            ) AS photos
        FROM base_defects bd
        JOIN same_day_counts sc
          ON sc.plant = bd.plant
         AND sc.working_date = bd.working_date
         AND sc.part_number = bd.part_number
         AND sc.ng_type_id = bd.ng_type_id
         AND sc.spesifik_part_ng = bd.spesifik_part_ng
        LEFT JOIN global_last gl
          ON gl.plant = bd.plant
         AND gl.part_number = bd.part_number
         AND gl.ng_type_id = bd.ng_type_id
         AND gl.spesifik_part_ng = bd.spesifik_part_ng
        WHERE sc.reoccurrence_same_day >= ${minCount}
        ORDER BY sc.reoccurrence_same_day DESC, bd.working_date DESC, bd.submitted_at DESC
        LIMIT 500
    `;

    const rowsRes = await pool.query(clusterSql, params);
    const rawRows = rowsRes.rows;

    // Aggregate KPIs & Chart Data answering management questions precisely
    const partSet = new Set<string>();
    const comboSet = new Set<string>();
    const ngSet = new Set<string>();
    const spSet = new Set<string>();
    const clusterDayMap = new Map<
        string,
        {
            plant: string;
            working_date: string;
            part_number: string;
            part_name: string;
            model: string;
            ng_type_id: number;
            ng_type_name: string;
            spesifik_part_ng: string;
            reoccurrence_same_day: number;
            all_time_occurrences: number;
            last_occurred_date: string;
            last_occurred_at: string;
            total_ng_qty: number;
            total_repair_ok: number;
            batch_ids: Set<number>;
        }
    >();

    const plantAgg = new Map<
        string,
        {
            parts: Set<string>;
            combos: Set<string>;
            ngTypes: Set<string>;
            spesifiks: Set<string>;
            clusters: Set<string>;
            total_ng_qty: number;
            total_repair_ok: number;
        }
    >();
    const ngAgg = new Map<string, { ng_type_id: number; ng_type_name: string; clusters: Set<string>; parts: Set<string>; total_ng_qty: number; plants: Set<string> }>();
    const partAgg = new Map<string, { plant: string; part_number: string; part_name: string; model: string; max_same_day: number; batches: Set<number>; total_ng_qty: number; ng_types: Set<string>; last_occurred_date: string }>();
    const spAgg = new Map<string, { spesifik_part_ng: string; plant: string; clusters: Set<string>; parts: Set<string>; total_ng_qty: number; last_occurred_date: string }>();

    let totalNgQty = 0;
    let totalRepairOk = 0;

    for (const r of rawRows) {
        const plant = String(r.plant || 'KIIC');
        const partNum = String(r.part_number || '');
        const partName = String(r.part_name || '');
        const model = String(r.model || '');
        const ngId = Number(r.ng_type_id || 0);
        const ngName = String(r.ng_type_name || 'Lainnya');
        const spName = String(r.spesifik_part_ng || 'Umum / Tanpa Spesifik');
        const wDate = String(r.working_date_str || '');
        const sameDay = Number(r.reoccurrence_same_day || 0);
        const defNg = Number(r.defect_ng_qty || 0);
        const defRep = Number(r.defect_repair_ok || 0);
        const lastDate = String(r.last_occurred_date || wDate);
        const lastAt = r.last_occurred_at ? new Date(r.last_occurred_at).toISOString() : new Date().toISOString();

        totalNgQty += defNg;
        totalRepairOk += defRep;

        const partKey = `${plant}::${partNum}`;
        const comboKey = `${plant}::${partNum}::${ngId}::${spName}`;
        const clusterKey = `${comboKey}::${wDate}`;
        partSet.add(partKey);
        comboSet.add(comboKey);
        ngSet.add(`${plant}::${ngName}`);
        spSet.add(`${plant}::${spName}`);

        if (!clusterDayMap.has(clusterKey)) {
            clusterDayMap.set(clusterKey, {
                plant,
                working_date: wDate,
                part_number: partNum,
                part_name: partName,
                model,
                ng_type_id: ngId,
                ng_type_name: ngName,
                spesifik_part_ng: spName,
                reoccurrence_same_day: sameDay,
                all_time_occurrences: Number(r.all_time_occurrences || sameDay),
                last_occurred_date: lastDate,
                last_occurred_at: lastAt,
                total_ng_qty: 0,
                total_repair_ok: 0,
                batch_ids: new Set(),
            });
        }
        const cl = clusterDayMap.get(clusterKey)!;
        cl.total_ng_qty += defNg;
        cl.total_repair_ok += defRep;
        cl.batch_ids.add(Number(r.batch_id));

        if (!plantAgg.has(plant)) {
            plantAgg.set(plant, {
                parts: new Set(),
                combos: new Set(),
                ngTypes: new Set(),
                spesifiks: new Set(),
                clusters: new Set(),
                total_ng_qty: 0,
                total_repair_ok: 0,
            });
        }
        const pa = plantAgg.get(plant)!;
        pa.parts.add(partNum);
        pa.combos.add(comboKey);
        pa.ngTypes.add(ngName);
        pa.spesifiks.add(spName);
        pa.clusters.add(clusterKey);
        pa.total_ng_qty += defNg;
        pa.total_repair_ok += defRep;

        if (!ngAgg.has(ngName)) {
            ngAgg.set(ngName, { ng_type_id: ngId, ng_type_name: ngName, clusters: new Set(), parts: new Set(), total_ng_qty: 0, plants: new Set() });
        }
        const na = ngAgg.get(ngName)!;
        na.clusters.add(clusterKey);
        na.parts.add(partNum);
        na.total_ng_qty += defNg;
        na.plants.add(plant);

        if (!partAgg.has(partKey)) {
            partAgg.set(partKey, {
                plant,
                part_number: partNum,
                part_name: partName,
                model,
                max_same_day: sameDay,
                batches: new Set(),
                total_ng_qty: 0,
                ng_types: new Set(),
                last_occurred_date: lastDate,
            });
        }
        const pObj = partAgg.get(partKey)!;
        pObj.max_same_day = Math.max(pObj.max_same_day, sameDay);
        pObj.batches.add(Number(r.batch_id));
        pObj.total_ng_qty += defNg;
        pObj.ng_types.add(ngName);
        if (lastDate > pObj.last_occurred_date) pObj.last_occurred_date = lastDate;

        const spKey = `${plant}::${spName}`;
        if (!spAgg.has(spKey)) {
            spAgg.set(spKey, { spesifik_part_ng: spName, plant, clusters: new Set(), parts: new Set(), total_ng_qty: 0, last_occurred_date: lastDate });
        }
        const spObj = spAgg.get(spKey)!;
        spObj.clusters.add(clusterKey);
        spObj.parts.add(partNum);
        spObj.total_ng_qty += defNg;
        if (lastDate > spObj.last_occurred_date) spObj.last_occurred_date = lastDate;
    }

    const byPlant = (['KIIC', 'GIIC', 'CUSTOMER'] as const).map((pl) => {
        const entry = plantAgg.get(pl);
        return {
            plant: pl,
            reoccurrence_parts: entry ? entry.parts.size : 0,
            combinations: entry ? entry.combos.size : 0,
            unique_ng_types: entry ? entry.ngTypes.size : 0,
            unique_spesifik_parts: entry ? entry.spesifiks.size : 0,
            reoccurrence_clusters: entry ? entry.clusters.size : 0,
            total_ng_qty: entry ? entry.total_ng_qty : 0,
            total_repair_ok: entry ? entry.total_repair_ok : 0,
        };
    });

    // Doughnut by NG Type (max 6 slices + "Lainnya", largest first from 12 o'clock)
    const sortedNg = Array.from(ngAgg.values())
        .map((n) => ({
            label: n.ng_type_name,
            ng_type_id: n.ng_type_id,
            cluster_count: n.clusters.size,
            unique_parts: n.parts.size,
            total_ng_qty: n.total_ng_qty,
            plants: Array.from(n.plants),
        }))
        .sort((a, b) => b.cluster_count - a.cluster_count || b.total_ng_qty - a.total_ng_qty);

    const ngTotalClusters = sortedNg.reduce((s, x) => s + x.cluster_count, 0) || 1;
    const doughnutByNgType =
        sortedNg.length <= 6
            ? sortedNg.map((x) => ({ ...x, pct: Number(((x.cluster_count / ngTotalClusters) * 100).toFixed(1)) }))
            : [
                  ...sortedNg.slice(0, 5).map((x) => ({
                      ...x,
                      pct: Number(((x.cluster_count / ngTotalClusters) * 100).toFixed(1)),
                  })),
                  (() => {
                      const rest = sortedNg.slice(5);
                      const cc = rest.reduce((s, r) => s + r.cluster_count, 0);
                      const q = rest.reduce((s, r) => s + r.total_ng_qty, 0);
                      return {
                          label: 'Lainnya',
                          ng_type_id: 0,
                          cluster_count: cc,
                          unique_parts: rest.reduce((s, r) => s + r.unique_parts, 0),
                          total_ng_qty: q,
                          plants: Array.from(new Set(rest.flatMap((r) => r.plants))),
                          pct: Number(((cc / ngTotalClusters) * 100).toFixed(1)),
                      };
                  })(),
              ];

    const plantTotalClusters = byPlant.reduce((s, p) => s + p.reoccurrence_clusters, 0) || 1;
    const doughnutByPlant = byPlant
        .filter((p) => p.reoccurrence_clusters > 0)
        .sort((a, b) => b.reoccurrence_clusters - a.reoccurrence_clusters)
        .map((p) => ({
            label: p.plant,
            cluster_count: p.reoccurrence_clusters,
            unique_parts: p.reoccurrence_parts,
            combinations: p.combinations,
            total_ng_qty: p.total_ng_qty,
            pct: Number(((p.reoccurrence_clusters / plantTotalClusters) * 100).toFixed(1)),
        }));

    const barByPart = Array.from(partAgg.values())
        .map((p) => ({
            plant: p.plant,
            part_number: p.part_number,
            part_name: p.part_name,
            model: p.model,
            occurrences: p.batches.size,
            max_same_day: p.max_same_day,
            total_ng_qty: p.total_ng_qty,
            ng_types: Array.from(p.ng_types).join(', '),
            last_occurred_date: p.last_occurred_date,
        }))
        .sort((a, b) => b.occurrences - a.occurrences || b.total_ng_qty - a.total_ng_qty)
        .slice(0, 12);

    const barBySpesifik = Array.from(spAgg.values())
        .map((s) => ({
            plant: s.plant,
            spesifik_part_ng: s.spesifik_part_ng,
            cluster_count: s.clusters.size,
            unique_parts: s.parts.size,
            total_ng_qty: s.total_ng_qty,
            last_occurred_date: s.last_occurred_date,
        }))
        .sort((a, b) => b.cluster_count - a.cluster_count || b.total_ng_qty - a.total_ng_qty)
        .slice(0, 12);

    const clusters = Array.from(clusterDayMap.values())
        .map((c) => ({
            plant: c.plant,
            working_date: c.working_date,
            part_number: c.part_number,
            part_name: c.part_name,
            model: c.model,
            ng_type_id: c.ng_type_id,
            ng_type_name: c.ng_type_name,
            spesifik_part_ng: c.spesifik_part_ng,
            reoccurrence_same_day: c.reoccurrence_same_day,
            all_time_occurrences: c.all_time_occurrences,
            last_occurred_date: c.last_occurred_date,
            last_occurred_at: c.last_occurred_at,
            total_ng_qty: c.total_ng_qty,
            total_repair_ok: c.total_repair_ok,
            batch_count: c.batch_ids.size,
        }))
        .sort((a, b) => b.reoccurrence_same_day - a.reoccurrence_same_day || b.working_date.localeCompare(a.working_date));

    // Detailed Master Quality Report Rows matching user's column spec
    const items = rawRows.map((r, idx) => ({
        no: idx + 1,
        batch_id: Number(r.batch_id),
        receipt_code: String(r.receipt_code || ''),
        working_date: String(r.working_date_str || ''),
        working_shift: String(r.working_shift || ''),
        plant: String(r.plant || 'KIIC'),
        location: String(r.location_name || ''),
        working_area: String(r.working_area_name || ''),
        part_number: String(r.part_number || ''),
        part_name: String(r.part_name || ''),
        model: String(r.model || ''),
        checking_method: String(r.checking_method || ''),
        total_ok: Number(r.total_ok || 0),
        total_ng: Number(r.line_total_ng || 0),
        total_ok_instant_repair: Number(r.line_repair_ok || 0),
        ng_type_id: Number(r.ng_type_id || 0),
        ng_type_name: String(r.ng_type_name || ''),
        problem: String(r.spesifik_part_ng || 'Umum / Tanpa Spesifik'),
        defect_ng_qty: Number(r.defect_ng_qty || 0),
        defect_repair_ok: Number(r.defect_repair_ok || 0),
        remark: String(r.remark || ''),
        reoccurrence_time_problem: Number(r.reoccurrence_same_day || 0),
        all_time_occurrences: Number(r.all_time_occurrences || 0),
        last_occurred_date: String(r.last_occurred_date || r.working_date_str || ''),
        last_occurred_at: r.last_occurred_at ? new Date(r.last_occurred_at).toISOString() : '',
        inspector_name: String(r.inspector_name || ''),
        photos: Array.isArray(r.photos) ? r.photos : [],
    }));

    const [ngOptRes] = await Promise.all([
        pool.query('SELECT id, name FROM ng_types WHERE is_active = true ORDER BY sort_order ASC, lower(name) ASC'),
    ]);

    return {
        filters: {
            plant: plantFilter || '',
            date_from: dateFrom || '',
            date_to: dateTo || '',
            part: partQ,
            ng_type_id: ngTypeId || null,
            spesifik_part_ng: spesifikQ,
            min_count: minCount,
        },
        kpis: {
            total_reoccurrence_parts: partSet.size,
            total_reoccurrence_combinations: comboSet.size,
            total_unique_ng_types: ngSet.size,
            total_unique_spesifik_parts: spSet.size,
            total_clusters: clusters.length,
            total_incident_rows: items.length,
            total_ng_qty: totalNgQty,
            total_repair_ok: totalRepairOk,
            by_plant: byPlant,
        },
        doughnut_by_ng_type: doughnutByNgType,
        doughnut_by_plant: doughnutByPlant,
        bar_by_part: barByPart,
        bar_by_spesifik: barBySpesifik,
        clusters,
        items,
        filter_options: {
            ng_types: ngOptRes.rows,
            spesifik_parts: Array.from(new Set(rawRows.map((r) => String(r.spesifik_part_ng || '')))).filter(Boolean).sort(),
        },
    };
}

export async function exportReoccurrenceExcel(
    actor: AccessUser,
    query: Record<string, unknown> = {},
    pool: Pool = defaultPool
): Promise<Buffer> {
    const data = await getReoccurrenceAnalytics(actor, query, pool);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'System-QGate';
    wb.created = new Date();

    const wsSum = wb.addWorksheet('Ringkasan per Plant');
    wsSum.columns = [
        { header: 'Plant', key: 'plant', width: 14 },
        { header: 'Jumlah Part Re-Occurrence', key: 'reoccurrence_parts', width: 26 },
        { header: 'Kombinasi (Part + Jenis NG + Spesifik)', key: 'combinations', width: 34 },
        { header: 'Jumlah Jenis NG Sama', key: 'unique_ng_types', width: 24 },
        { header: 'Jumlah Spesifik Part NG Sama', key: 'unique_spesifik_parts', width: 28 },
        { header: 'Total Kejadian Hari Sama (>=2x)', key: 'reoccurrence_clusters', width: 28 },
        { header: 'Total Qty NG', key: 'total_ng_qty', width: 16 },
        { header: 'Total Repair OK', key: 'total_repair_ok', width: 16 },
    ];
    wsSum.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    wsSum.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    for (const p of data.kpis.by_plant) {
        wsSum.addRow(p);
    }

    const wsDetail = wb.addWorksheet('Detail Re-Occurrence');
    wsDetail.columns = [
        { header: 'No.', key: 'no', width: 6 },
        { header: 'Date', key: 'working_date', width: 13 },
        { header: 'Working Shift', key: 'working_shift', width: 16 },
        { header: 'Plant', key: 'plant', width: 11 },
        { header: 'Location', key: 'location', width: 18 },
        { header: 'Working Area', key: 'working_area', width: 22 },
        { header: 'Part Number', key: 'part_number', width: 20 },
        { header: 'Part Name', key: 'part_name', width: 28 },
        { header: 'Model', key: 'model', width: 16 },
        { header: 'Checking Method', key: 'checking_method', width: 18 },
        { header: 'Total OK', key: 'total_ok', width: 11 },
        { header: 'Total NG', key: 'total_ng', width: 11 },
        { header: 'Total OK Instant Repair', key: 'total_ok_instant_repair', width: 22 },
        { header: 'Jenis NG', key: 'ng_type_name', width: 20 },
        { header: 'Problem (Spesifik Part NG)', key: 'problem', width: 26 },
        { header: 'Qty NG Detail', key: 'defect_ng_qty', width: 14 },
        { header: 'Repair OK Detail', key: 'defect_repair_ok', width: 16 },
        { header: 'Re-Occurrence Time Problem', key: 'reoccurrence_time_problem', width: 24 },
        { header: 'Last Occurred Date', key: 'last_occurred_date', width: 18 },
        { header: 'Jumlah Foto', key: 'photo_count', width: 13 },
        { header: 'Inspector', key: 'inspector_name', width: 18 },
        { header: 'Receipt Code', key: 'receipt_code', width: 20 },
    ];
    wsDetail.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    wsDetail.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    for (const item of data.items) {
        wsDetail.addRow({
            ...item,
            photo_count: item.photos.length,
        });
    }

    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
}

// ============================================================================
// STANDALONE TEMPORARY ACTION (Non-Operator Only — Never Modifies Operator Data)
// ============================================================================

export async function listTemporaryActionsForBatch(
    batchIdRaw: unknown,
    actor: AccessUser,
    pool: Pool = defaultPool
) {
    await ensurePhase3Bootstrap(pool);
    const batchId = parseStrictPositiveInt(batchIdRaw);
    if (!batchId) fail(400, 'ID batch inspeksi tidak valid.');

    const res = await pool.query(
        `SELECT
            ta.id, ta.batch_id, ta.plant, ta.working_area_id, ta.working_area_name_snapshot AS area_name,
            ta.part_variant_id, ta.part_number, ta.part_name, ta.model,
            ta.total_ok, ta.total_ng, ta.total_repair_ok, ta.remark,
            ta.created_by, COALESCE(NULLIF(ta.created_by_name, ''), u.name, '') AS created_by_name,
            ta.created_at,
            COALESCE(
                (SELECT json_agg(json_build_object(
                    'id', p.id,
                    'photo_order', p.photo_order,
                    'original_name', p.original_name,
                    'file_size', p.file_size
                ) ORDER BY p.photo_order ASC)
                 FROM inspection_temporary_action_photos p
                 WHERE p.temp_action_id = ta.id),
                '[]'::json
            ) AS photos
         FROM inspection_temporary_actions ta
         LEFT JOIN users u ON u.id = ta.created_by
         WHERE ta.batch_id = $1
         ORDER BY ta.created_at DESC, ta.id DESC`,
        [batchId]
    );

    return {
        can_manage: isNonOperatorActor(actor),
        items: res.rows,
    };
}

export async function createTemporaryAction(
    batchIdRaw: unknown,
    body: Record<string, unknown>,
    files: Express.Multer.File[],
    actor: AccessUser,
    pool: Pool = defaultPool
) {
    if (!isNonOperatorActor(actor)) {
        fail(403, 'Temporary Action hanya dapat diisi oleh role selain Operator.');
    }
    await ensurePhase3Bootstrap(pool);

    const batchId = parseStrictPositiveInt(batchIdRaw);
    if (!batchId) fail(400, 'ID batch inspeksi tidak valid.');

    const batchRes = await pool.query(
        `SELECT id, plant, receipt_code FROM inspection_batches WHERE id = $1 AND status = 'active'`,
        [batchId]
    );
    if (!batchRes.rowCount) fail(404, 'Data riwayat inspeksi tidak ditemukan.');
    const batch = batchRes.rows[0];

    const workingAreaId = parseStrictPositiveInt(body.working_area_id);
    let areaName = cleanText(body.working_area_name || body.area_name, 160);
    if (workingAreaId && !areaName) {
        const aRes = await pool.query('SELECT name FROM inspection_working_areas WHERE id = $1', [workingAreaId]);
        areaName = aRes.rows[0]?.name || '';
    }
    if (!areaName) fail(400, 'Area wajib diisi untuk Temporary Action.');

    const rawItems = Array.isArray(body.items) ? body.items : null;
    const isMulti = rawItems !== null;
    const itemInputs: Array<Record<string, unknown>> = isMulti
        ? rawItems.filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        : [body];

    if (itemInputs.length === 0) {
        fail(400, 'Minimal 1 part wajib diisi untuk Temporary Action.');
    }
    if (itemInputs.length > 30) {
        fail(400, 'Maksimal 30 part dalam satu kali simpan Temporary Action.');
    }

    // Group uploaded photos either by part_photos_<idx> (multi-part) or legacy photos (single-part)
    const filesByItemIndex = new Map<number, Express.Multer.File[]>();
    for (const f of files) {
        const match = /^part_photos_(\d+)$/.exec(f.fieldname || '');
        const idx = match ? Number(match[1]) : f.fieldname === 'photos' ? 0 : -1;
        if (idx < 0 || idx >= itemInputs.length) {
            fail(400, `Field lampiran foto "${f.fieldname}" tidak valid.`);
        }
        const list = filesByItemIndex.get(idx) || [];
        list.push(f);
        if (list.length > 3) {
            fail(400, `Maksimal 3 foto lampiran untuk Part #${idx + 1}.`);
        }
        filesByItemIndex.set(idx, list);
    }

    interface PreparedTempItem {
        partVariantId: number | null;
        partNumber: string;
        partName: string;
        model: string;
        totalOk: number;
        totalNg: number;
        totalRepairOk: number;
        remark: string;
        photos: Array<{ buf: Buffer; mime: string; ext: string; originalName: string }>;
    }

    const preparedItems: PreparedTempItem[] = [];
    for (let i = 0; i < itemInputs.length; i++) {
        const row = itemInputs[i];
        const partVariantId = parseStrictPositiveInt(row.part_variant_id);
        let partNumber = cleanText(row.part_number, 120);
        let partName = cleanText(row.part_name, 240);
        let model = cleanText(row.model, 120);
        if (partVariantId) {
            const pvRes = await pool.query(
                `SELECT part_number, material_description AS part_name, model
                 FROM part_variants
                 WHERE id = $1`,
                [partVariantId]
            );
            if (pvRes.rows[0]) {
                if (!partNumber) partNumber = pvRes.rows[0].part_number || '';
                if (!partName) partName = pvRes.rows[0].part_name || '';
                if (!model) model = pvRes.rows[0].model || '';
            }
        }
        if (!partNumber) {
            fail(400, `Part #${i + 1}: Part Number wajib diisi untuk Temporary Action.`);
        }

        const totalOk = Math.max(0, Math.floor(Number(row.total_ok) || 0));
        const totalNg = Math.max(0, Math.floor(Number(row.total_ng) || 0));
        const totalRepairOk = Math.max(0, Math.floor(Number(row.total_repair_ok) || 0));
        const remark = cleanText(row.remark, 1000);

        const rowFiles = filesByItemIndex.get(i) || [];
        const validatedPhotos: Array<{ buf: Buffer; mime: string; ext: string; originalName: string }> = [];
        for (const f of rowFiles) {
            if (f.size > MAX_INSPECTION_PHOTO_BYTES) {
                fail(400, `Part #${i + 1}: Ukuran foto "${f.originalname}" melebihi batas 1 MB.`);
            }
            const magic = detectImageMagic(f.buffer);
            if (!magic) {
                return fail(400, `Part #${i + 1}: File "${f.originalname}" bukan gambar JPG/PNG/WebP yang valid.`);
            }
            validatedPhotos.push({
                buf: f.buffer,
                mime: magic.mime,
                ext: magic.ext,
                originalName: cleanText(f.originalname, 200) || `photo${magic.ext}`,
            });
        }

        preparedItems.push({
            partVariantId,
            partNumber,
            partName,
            model,
            totalOk,
            totalNg,
            totalRepairOk,
            remark,
            photos: validatedPhotos,
        });
    }

    // Write validated photos asynchronously BEFORE opening the DB transaction
    // so disk I/O never blocks the Node event loop or holds PostgreSQL locks.
    const savedDiskPaths: string[] = [];
    const stagedPhotoMetaByItem: Array<Array<{
        order: number;
        originalName: string;
        mime: string;
        size: number;
        relPath: string;
    }>> = [];
    try {
        const photoDir = path.join(UPLOAD_DIR, 'temp-action-photos', String(batch.plant || 'KIIC'));
        const hasAnyPhoto = preparedItems.some((it) => it.photos.length > 0);
        if (hasAnyPhoto) {
            await fs.promises.mkdir(photoDir, { recursive: true });
        }
        for (let itemIdx = 0; itemIdx < preparedItems.length; itemIdx++) {
            const item = preparedItems[itemIdx];
            const itemPhotos: Array<{
                order: number;
                originalName: string;
                mime: string;
                size: number;
                relPath: string;
            }> = [];
            for (let idx = 0; idx < item.photos.length; idx++) {
                const vp = item.photos[idx];
                const fname = `ta_b${batchId}_${itemIdx + 1}_${idx + 1}_${crypto.randomBytes(6).toString('hex')}${vp.ext}`;
                const fullPath = path.join(photoDir, fname);
                await fs.promises.writeFile(fullPath, vp.buf);
                savedDiskPaths.push(fullPath);
                const relPath = path.relative(UPLOAD_DIR, fullPath).replace(/\\/g, '/');
                itemPhotos.push({
                    order: idx + 1,
                    originalName: vp.originalName,
                    mime: vp.mime,
                    size: vp.buf.length,
                    relPath,
                });
            }
            stagedPhotoMetaByItem.push(itemPhotos);
        }
    } catch (ioErr) {
        await Promise.all(
            savedDiskPaths.map((p) => fs.promises.unlink(p).catch(() => undefined))
        );
        throw ioErr;
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const createdItems: Record<string, unknown>[] = [];

        for (let itemIdx = 0; itemIdx < preparedItems.length; itemIdx++) {
            const item = preparedItems[itemIdx];
            const ins = await client.query(
                `INSERT INTO inspection_temporary_actions (
                    batch_id, plant, working_area_id, working_area_name_snapshot,
                    part_variant_id, part_number, part_name, model,
                    total_ok, total_ng, total_repair_ok, remark,
                    created_by, created_by_name
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
                 RETURNING *`,
                [
                    batchId,
                    batch.plant || 'KIIC',
                    workingAreaId,
                    areaName,
                    item.partVariantId,
                    item.partNumber,
                    item.partName,
                    item.model,
                    item.totalOk,
                    item.totalNg,
                    item.totalRepairOk,
                    item.remark,
                    actor.id,
                    actor.name || actor.username,
                ]
            );
            const created = ins.rows[0];
            createdItems.push(created);

            for (const pm of stagedPhotoMetaByItem[itemIdx]) {
                await client.query(
                    `INSERT INTO inspection_temporary_action_photos (
                        temp_action_id, photo_order, original_name, mime_type, file_size, storage_path
                     ) VALUES ($1, $2, $3, $4, $5, $6)`,
                    [created.id, pm.order, pm.originalName, pm.mime, pm.size, pm.relPath]
                );
            }

            await audit(
                client,
                actor.id,
                'temporary_action.create',
                'inspection_temporary_actions',
                created.id,
                null,
                {
                    batch_id: batchId,
                    receipt_code: batch.receipt_code,
                    part_number: item.partNumber,
                    total_ok: item.totalOk,
                    total_ng: item.totalNg,
                    total_repair_ok: item.totalRepairOk,
                    photos: item.photos.length,
                },
                batch.plant || 'KIIC'
            );
        }

        await client.query('COMMIT');
        return isMulti ? createdItems : createdItems[0];
    } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        await Promise.all(
            savedDiskPaths.map((p) => fs.promises.unlink(p).catch(() => undefined))
        );
        throw err;
    } finally {
        client.release();
    }
}

export async function deleteTemporaryAction(
    actionIdRaw: unknown,
    actor: AccessUser,
    pool: Pool = defaultPool
) {
    if (!isNonOperatorActor(actor)) {
        fail(403, 'Hanya role selain Operator yang dapat menghapus Temporary Action.');
    }
    await ensurePhase3Bootstrap(pool);
    const actionId = parseStrictPositiveInt(actionIdRaw);
    if (!actionId) fail(400, 'ID Temporary Action tidak valid.');

    const photosRes = await pool.query(
        'SELECT storage_path FROM inspection_temporary_action_photos WHERE temp_action_id = $1',
        [actionId]
    );
    const del = await pool.query('DELETE FROM inspection_temporary_actions WHERE id = $1 RETURNING id, batch_id, plant', [actionId]);
    if (!del.rowCount) fail(404, 'Temporary Action tidak ditemukan.');

    for (const row of photosRes.rows) {
        const abs = path.resolve(UPLOAD_DIR, String(row.storage_path || ''));
        if (abs.startsWith(path.resolve(UPLOAD_DIR) + path.sep) && fs.existsSync(abs)) {
            try {
                fs.unlinkSync(abs);
            } catch {
                // ignore
            }
        }
    }
    const auditClient = await pool.connect();
    try {
        await audit(
            auditClient,
            actor.id,
            'temporary_action.delete',
            'inspection_temporary_actions',
            actionId,
            { batch_id: del.rows[0].batch_id },
            null,
            del.rows[0].plant || 'KIIC'
        );
    } catch {
        // non-blocking audit
    } finally {
        auditClient.release();
    }
    return { id: actionId };
}

export async function getTemporaryActionPhotoAccess(photoIdRaw: unknown, pool: Pool = defaultPool) {
    await ensurePhase3Bootstrap(pool);
    const photoId = parseStrictPositiveInt(photoIdRaw);
    if (!photoId) fail(400, 'ID foto Temporary Action tidak valid.');

    const res = await pool.query(
        'SELECT id, original_name, mime_type, storage_path FROM inspection_temporary_action_photos WHERE id = $1',
        [photoId]
    );
    if (!res.rowCount) fail(404, 'Foto Temporary Action tidak ditemukan.');
    const row = res.rows[0];
    const abs = path.resolve(UPLOAD_DIR, String(row.storage_path || ''));
    if (!abs.startsWith(path.resolve(UPLOAD_DIR) + path.sep) || !fs.existsSync(abs)) {
        fail(404, 'File foto Temporary Action tidak ditemukan di penyimpanan.');
    }
    return {
        absPath: abs,
        mimeType: String(row.mime_type || 'image/jpeg'),
        originalName: String(row.original_name || 'photo.jpg'),
    };
}

export async function getDashboardTemporaryActionsSummary(
    plantFilter: string | null,
    dateFrom: string | null,
    dateTo: string | null,
    pool: Pool = defaultPool
) {
    await ensurePhase3Bootstrap(pool);
    const conditions: string[] = ['1 = 1'];
    const params: unknown[] = [];

    if (plantFilter) {
        params.push(plantFilter);
        conditions.push(`ta.plant = $${params.length}`);
    }
    if (dateFrom) {
        params.push(dateFrom);
        conditions.push(`(ta.created_at AT TIME ZONE 'Asia/Jakarta')::date >= $${params.length}::date`);
    }
    if (dateTo) {
        params.push(dateTo);
        conditions.push(`(ta.created_at AT TIME ZONE 'Asia/Jakarta')::date <= $${params.length}::date`);
    }
    const whereSql = `WHERE ${conditions.join(' AND ')}`;

    const [aggRes, listRes] = await Promise.all([
        pool.query(
            `SELECT
                COUNT(*)::int AS total_actions,
                COUNT(DISTINCT ta.created_by)::int AS unique_actors,
                COALESCE(SUM(ta.total_ok), 0)::bigint AS total_ok,
                COALESCE(SUM(ta.total_ng), 0)::bigint AS total_ng,
                COALESCE(SUM(ta.total_repair_ok), 0)::bigint AS total_repair_ok
             FROM inspection_temporary_actions ta
             ${whereSql}`,
            params
        ),
        pool.query(
            `SELECT
                ta.id, ta.batch_id, b.receipt_code, ta.plant,
                ta.working_area_name_snapshot AS area_name,
                ta.part_number, ta.part_name, ta.model,
                ta.total_ok, ta.total_ng, ta.total_repair_ok, ta.remark,
                COALESCE(NULLIF(ta.created_by_name, ''), u.name, '') AS created_by_name,
                ta.created_at,
                COALESCE(
                    (SELECT json_agg(json_build_object('id', p.id, 'original_name', p.original_name) ORDER BY p.photo_order ASC)
                     FROM inspection_temporary_action_photos p
                     WHERE p.temp_action_id = ta.id),
                    '[]'::json
                ) AS photos
             FROM inspection_temporary_actions ta
             LEFT JOIN inspection_batches b ON b.id = ta.batch_id
             LEFT JOIN users u ON u.id = ta.created_by
             ${whereSql}
             ORDER BY ta.created_at DESC, ta.id DESC
             LIMIT 25`,
            params
        ),
    ]);

    const agg = aggRes.rows[0] || {};
    return {
        summary: {
            total_actions: Number(agg.total_actions || 0),
            unique_actors: Number(agg.unique_actors || 0),
            total_ok: Number(agg.total_ok || 0),
            total_ng: Number(agg.total_ng || 0),
            total_repair_ok: Number(agg.total_repair_ok || 0),
        },
        items: listRes.rows,
    };
}
