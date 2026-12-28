import ExcelJS from 'exceljs';
import type { Pool } from 'pg';
import { pool as defaultPool } from '../db';
import type { AccessUser } from '../access/repository';
import { fail as adminFail } from '../access/administration';

function fail(status: number, message: string): never {
    adminFail(status, message);
    throw new Error(message);
}
import { cleanText, getActorScopeConstraint, parseStrictPositiveInt, validateIsoDateString } from './validation';
import { hasSimplificationSchema, normalizePlacementPlantFilter } from './masters';
import { getDashboardTemporaryActionsSummary } from './reoccurrence';
import { getQGateChainAnalytics } from './chainAnalytics';

let cachedHasDefSubpart: { value: boolean; expiresAt: number } | null = null;
async function checkHasDefSubpart(pool: Pool): Promise<boolean> {
    if (process.env.NODE_ENV !== 'test' && cachedHasDefSubpart && cachedHasDefSubpart.expiresAt > Date.now()) {
        return cachedHasDefSubpart.value;
    }
    const ok = Boolean(
        (
            await pool.query(
                "SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'inspection_line_defects' AND column_name = 'subpart_name_snapshot'"
            )
        ).rowCount
    );
    if (process.env.NODE_ENV !== 'test') {
        cachedHasDefSubpart = { value: ok, expiresAt: Date.now() + 60_000 };
    }
    return ok;
}

function getJakartaTodayIso(): string {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
}

export function safeExcelString(value: unknown): string {
    if (value === null || value === undefined) return '';
    const str = String(value);
    if (/^[\t\r ]*[=+\-@]/.test(str)) {
        return `'${str}`;
    }
    return str;
}

interface FilterBuildResult {
    lineWhereSql: string;
    lineParams: unknown[];
    defectWhereExtra: string;
    hasExt: boolean;
    appliedFilters: {
        from: string | null;
        to: string | null;
        all_dates: boolean;
        granularity: 'day' | 'week' | 'month';
        check_category: 'all' | 'initial' | 'recheck';
        source_type: 'all' | 'form' | 'excel_import';
        plant: 'all' | 'KIIC' | 'GIIC' | 'CUSTOMER';
        working_area_id: number | null;
        shift_id: number | null;
        inspection_type_id: number | null;
        ng_type_id: number | null;
    };
}

const BASE_INSPECTOR_JOIN = `
  LEFT JOIN inspector_aliases ia ON lower(btrim(ia.historical_name)) = lower(btrim(b.inspector_name_snapshot))
  LEFT JOIN users u_map ON u_map.id = COALESCE(b.inspector_user_id, ia.mapped_user_id)
`;

const INSPECTOR_DISPLAY_EXPR = `COALESCE(NULLIF(btrim(ia.merged_into_label), ''), u_map.name, b.inspector_name_snapshot)`;

async function buildDashboardFilters(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool
): Promise<FilterBuildResult> {
    const scope = await getActorScopeConstraint(actor, pool);
    const hasExt = await hasSimplificationSchema(pool);
    const conditions: string[] = ["b.status = 'active'"];
    const params: unknown[] = [];

    if (!scope.unrestricted) {
        if (!scope.allowedAreaIds.length) {
            conditions.push('1 = 0');
        } else {
            params.push(scope.allowedAreaIds);
            conditions.push(`b.working_area_id = ANY($${params.length}::int[])`);
        }
    }

    const allDates = query.all_dates === 'true';
    const today = getJakartaTodayIso();
    const defaultFrom = `${today.slice(0, 7)}-01`;

    let from: string | null = null;
    let to: string | null = null;

    if (!allDates) {
        if (query.from) {
            from = validateIsoDateString(query.from);
            if (!from) fail(400, 'Format tanggal from harus YYYY-MM-DD.');
        } else if (!query.to) {
            from = defaultFrom;
        }

        if (query.to) {
            to = validateIsoDateString(query.to);
            if (!to) fail(400, 'Format tanggal to harus YYYY-MM-DD.');
        } else if (!query.from) {
            to = today;
        }
    } else {
        if (query.from) {
            from = validateIsoDateString(query.from);
            if (!from) fail(400, 'Format tanggal from harus YYYY-MM-DD.');
        }
        if (query.to) {
            to = validateIsoDateString(query.to);
            if (!to) fail(400, 'Format tanggal to harus YYYY-MM-DD.');
        }
    }

    if (from && to && from > to) {
        fail(400, 'Tanggal mulai tidak boleh lebih besar dari tanggal akhir.');
    }

    if (from) {
        params.push(from);
        conditions.push(`b.working_date >= $${params.length}::date`);
    }
    if (to) {
        params.push(to);
        conditions.push(`b.working_date <= $${params.length}::date`);
    }

    let workingAreaId: number | null = null;
    if (query.working_area_id) {
        workingAreaId = parseStrictPositiveInt(query.working_area_id);
        if (!workingAreaId) fail(400, 'working_area_id tidak valid.');
        if (!scope.unrestricted && !scope.allowedAreaIds.includes(workingAreaId)) {
            fail(403, 'Anda tidak memiliki izin akses untuk area kerja tersebut.');
        }
        params.push(workingAreaId);
        conditions.push(`b.working_area_id = $${params.length}`);
    }

    let shiftId: number | null = null;
    if (query.shift_id) {
        shiftId = parseStrictPositiveInt(query.shift_id);
        if (!shiftId) fail(400, 'shift_id tidak valid.');
        params.push(shiftId);
        conditions.push(`b.shift_id = $${params.length}`);
    }

    let inspectionTypeId: number | null = null;
    if (query.inspection_type_id) {
        inspectionTypeId = parseStrictPositiveInt(query.inspection_type_id);
        if (!inspectionTypeId) fail(400, 'inspection_type_id tidak valid.');
        params.push(inspectionTypeId);
        conditions.push(`b.inspection_type_id = $${params.length}`);
    }

    const rawCat = typeof query.check_category === 'string' ? query.check_category.trim() : 'all';
    const checkCategory: 'all' | 'initial' | 'recheck' =
        rawCat === 'initial' || rawCat === 'recheck' ? rawCat : 'all';
    if (checkCategory !== 'all') {
        params.push(checkCategory);
        conditions.push(`it.category = $${params.length}`);
    }

    const rawSource = typeof query.source_type === 'string' ? query.source_type.trim() : 'all';
    const sourceType: 'all' | 'form' | 'excel_import' =
        rawSource === 'form' || rawSource === 'excel_import' ? rawSource : 'all';
    if (sourceType !== 'all') {
        params.push(sourceType);
        conditions.push(`b.source_type = $${params.length}`);
    }

    const plantFilter = normalizePlacementPlantFilter(query.plant);
    if (plantFilter) {
        params.push(plantFilter);
        if (hasExt) {
            conditions.push(`b.plant = $${params.length}`);
        } else {
            conditions.push(
                `EXISTS (SELECT 1 FROM inspection_working_areas a_p WHERE a_p.id = b.working_area_id AND upper(a_p.plant) = $${params.length})`
            );
        }
    }

    const customer = cleanText(query.customer, 100);
    if (customer) {
        params.push(`%${customer}%`);
        conditions.push(`l.customer ILIKE $${params.length}`);
    }

    const supplier = cleanText(query.supplier, 100);
    if (supplier) {
        params.push(`%${supplier}%`);
        conditions.push(`l.manufactured_by ILIKE $${params.length}`);
    }

    const inspectorQ = cleanText(query.inspector_q, 100);
    if (inspectorQ) {
        params.push(`%${inspectorQ}%`);
        conditions.push(
            `(${INSPECTOR_DISPLAY_EXPR} ILIKE $${params.length} OR b.inspector_name_snapshot ILIKE $${params.length} OR COALESCE(u_map.username, '') ILIKE $${params.length})`
        );
    }

    const partQ = cleanText(query.part_q, 100);
    if (partQ) {
        params.push(`%${partQ}%`);
        conditions.push(
            `(l.part_number ILIKE $${params.length} OR l.part_name ILIKE $${params.length} OR l.model ILIKE $${params.length} OR b.receipt_code ILIKE $${params.length})`
        );
    }

    let ngTypeId: number | null = null;
    let defectWhereExtra = '';
    if (query.ng_type_id) {
        ngTypeId = parseStrictPositiveInt(query.ng_type_id);
        if (!ngTypeId) fail(400, 'ng_type_id tidak valid.');
        params.push(ngTypeId);
        conditions.push(
            `EXISTS (SELECT 1 FROM inspection_line_defects df WHERE df.line_id = l.id AND df.ng_type_id = $${params.length})`
        );
        defectWhereExtra = `AND d.ng_type_id = $${params.length}`;
    }

    const rawGran = typeof query.granularity === 'string' ? query.granularity.trim() : 'day';
    const granularity: 'day' | 'week' | 'month' =
        rawGran === 'week' || rawGran === 'month' ? rawGran : 'day';

    return {
        lineWhereSql: `WHERE ${conditions.join(' AND ')}`,
        lineParams: params,
        defectWhereExtra,
        hasExt,
        appliedFilters: {
            from,
            to,
            all_dates: allDates,
            granularity,
            check_category: checkCategory,
            source_type: sourceType,
            plant: plantFilter || 'all',
            working_area_id: workingAreaId,
            shift_id: shiftId,
            inspection_type_id: inspectionTypeId,
            ng_type_id: ngTypeId,
        },
    };
}

function calcRate(ng: number, checked: number): number | null {
    if (checked <= 0) return null;
    return Number(((ng * 100) / checked).toFixed(2));
}

export async function getInspectionDashboardSummary(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool = defaultPool
) {
    const f = await buildDashboardFilters(actor, query, pool);
    const scope = await getActorScopeConstraint(actor, pool);

    const baseJoin = `
      FROM inspection_batches b
      JOIN inspection_lines l ON l.batch_id = b.id
      LEFT JOIN inspection_types it ON it.id = b.inspection_type_id
      ${BASE_INSPECTOR_JOIN}
      ${f.lineWhereSql}
    `;

    // 1. 8 Core KPIs (strictly unjoined from inspection_line_defects!)
    const kpiRes = await pool.query(
        `SELECT
           COALESCE(SUM(l.total_ok), 0)::bigint AS total_ok,
           COALESCE(SUM(l.total_ng), 0)::bigint AS total_ng,
           COALESCE(SUM(l.total_instant_repair), 0)::bigint AS total_instant_repair,
           COUNT(DISTINCT b.id)::int AS batch_count,
           COUNT(*)::int AS line_count,
           COUNT(DISTINCT lower(btrim(l.part_number)))::int AS distinct_parts,
           COUNT(*) FILTER (WHERE l.historical_anomaly_flag)::int AS anomaly_lines
         ${baseJoin}`,
        f.lineParams
    );
    const k = kpiRes.rows[0];
    const totalOk = Number(k.total_ok || 0);
    const totalNg = Number(k.total_ng || 0);
    const totalRepair = Number(k.total_instant_repair || 0);
    const totalChecked = totalOk + totalNg;
    const finalNg = totalNg - totalRepair;

    const kpis = {
        total_checked: totalChecked,
        total_ok: totalOk,
        total_ng: totalNg,
        ng_rate: calcRate(totalNg, totalChecked),
        total_instant_repair: totalRepair,
        final_ng: finalNg,
        batch_count: Number(k.batch_count || 0),
        distinct_parts: Number(k.distinct_parts || 0),
        line_count: Number(k.line_count || 0),
        anomaly_lines: Number(k.anomaly_lines || 0),
    };

    // 2. Trend by day / week / month
    const bucketExpr =
        f.appliedFilters.granularity === 'month'
            ? "to_char(date_trunc('month', b.working_date), 'YYYY-MM')"
            : f.appliedFilters.granularity === 'week'
              ? "to_char(date_trunc('week', b.working_date), 'YYYY-MM-DD')"
              : "to_char(b.working_date, 'YYYY-MM-DD')";

    const trendRes = await pool.query(
        `SELECT
           ${bucketExpr} AS period,
           COALESCE(SUM(l.total_ok), 0)::bigint AS total_ok,
           COALESCE(SUM(l.total_ng), 0)::bigint AS total_ng,
           COALESCE(SUM(l.total_instant_repair), 0)::bigint AS total_instant_repair,
           COUNT(DISTINCT b.id)::int AS batch_count
         ${baseJoin}
         GROUP BY ${bucketExpr}
         ORDER BY ${bucketExpr} ASC`,
        f.lineParams
    );
    const trend = trendRes.rows.map((r) => {
        const ok = Number(r.total_ok || 0);
        const ng = Number(r.total_ng || 0);
        const checked = ok + ng;
        return {
            period: r.period as string,
            total_checked: checked,
            total_ok: ok,
            total_ng: ng,
            total_instant_repair: Number(r.total_instant_repair || 0),
            ng_rate: calcRate(ng, checked),
            batch_count: Number(r.batch_count || 0),
        };
    });

    // 3. Pareto NG Type (separate defect query so line totals are NEVER multiplied)
    const paretoRes = await pool.query(
        `SELECT
           COALESCE(nt.id, 0)::int AS ng_type_id,
           d.ng_type_name_snapshot AS ng_type_name,
           COALESCE(nt.ng_group, 'Lainnya') AS ng_group,
           COALESCE(SUM(d.ng_qty), 0)::bigint AS ng_qty,
           COALESCE(SUM(d.repair_ok_qty), 0)::bigint AS repair_ok_qty
         FROM inspection_batches b
         JOIN inspection_lines l ON l.batch_id = b.id
         LEFT JOIN inspection_types it ON it.id = b.inspection_type_id
         JOIN inspection_line_defects d ON d.line_id = l.id
         LEFT JOIN ng_types nt ON nt.id = d.ng_type_id
         ${BASE_INSPECTOR_JOIN}
         ${f.lineWhereSql} ${f.defectWhereExtra}
         GROUP BY COALESCE(nt.id, 0), d.ng_type_name_snapshot, COALESCE(nt.ng_group, 'Lainnya')
         ORDER BY SUM(d.ng_qty) DESC, d.ng_type_name_snapshot ASC`,
        f.lineParams
    );
    const totalParetoDefects = paretoRes.rows.reduce((sum, r) => sum + Number(r.ng_qty || 0), 0);
    let cumulativeQty = 0;
    const pareto = paretoRes.rows.slice(0, 15).map((r) => {
        const qty = Number(r.ng_qty || 0);
        cumulativeQty += qty;
        return {
            ng_type_id: Number(r.ng_type_id || 0),
            ng_type_name: r.ng_type_name as string,
            ng_group: r.ng_group as string,
            ng_qty: qty,
            repair_ok_qty: Number(r.repair_ok_qty || 0),
            share_pct: totalParetoDefects > 0 ? Number(((qty * 100) / totalParetoDefects).toFixed(2)) : 0,
            cumulative_pct:
                totalParetoDefects > 0
                    ? Number(((cumulativeQty * 100) / totalParetoDefects).toFixed(2))
                    : 0,
        };
    });

    // 4. Breakdown per Working Area
    const areaRes = await pool.query(
        `SELECT
           b.working_area_id,
           b.working_area_name_snapshot AS working_area_name,
           COALESCE(wa.area_type, 'internal') AS area_type,
           COALESCE(SUM(l.total_ok), 0)::bigint AS total_ok,
           COALESCE(SUM(l.total_ng), 0)::bigint AS total_ng,
           COALESCE(SUM(l.total_instant_repair), 0)::bigint AS total_instant_repair,
           COUNT(DISTINCT b.id)::int AS batch_count
         FROM inspection_batches b
         JOIN inspection_lines l ON l.batch_id = b.id
         LEFT JOIN inspection_types it ON it.id = b.inspection_type_id
         LEFT JOIN inspection_working_areas wa ON wa.id = b.working_area_id
         ${BASE_INSPECTOR_JOIN}
         ${f.lineWhereSql}
         GROUP BY b.working_area_id, b.working_area_name_snapshot, COALESCE(wa.area_type, 'internal')
         ORDER BY SUM(l.total_ng) DESC, SUM(l.total_ok) DESC`,
        f.lineParams
    );
    const byArea = areaRes.rows.map((r) => {
        const ok = Number(r.total_ok || 0);
        const ng = Number(r.total_ng || 0);
        const rep = Number(r.total_instant_repair || 0);
        const checked = ok + ng;
        return {
            working_area_id: Number(r.working_area_id),
            working_area_name: r.working_area_name as string,
            area_type: r.area_type as string,
            total_checked: checked,
            total_ok: ok,
            total_ng: ng,
            total_instant_repair: rep,
            final_ng: ng - rep,
            ng_rate: calcRate(ng, checked),
            batch_count: Number(r.batch_count || 0),
        };
    });

    // 5. Breakdown per Shift
    const shiftRes = await pool.query(
        `SELECT
           b.shift_id,
           b.shift_name_snapshot AS shift_name,
           COALESCE(SUM(l.total_ok), 0)::bigint AS total_ok,
           COALESCE(SUM(l.total_ng), 0)::bigint AS total_ng,
           COALESCE(SUM(l.total_instant_repair), 0)::bigint AS total_instant_repair,
           COUNT(DISTINCT b.id)::int AS batch_count
         ${baseJoin}
         GROUP BY b.shift_id, b.shift_name_snapshot
         ORDER BY b.shift_id ASC`,
        f.lineParams
    );
    const byShift = shiftRes.rows.map((r) => {
        const ok = Number(r.total_ok || 0);
        const ng = Number(r.total_ng || 0);
        const rep = Number(r.total_instant_repair || 0);
        const checked = ok + ng;
        return {
            shift_id: Number(r.shift_id),
            shift_name: r.shift_name as string,
            total_checked: checked,
            total_ok: ok,
            total_ng: ng,
            total_instant_repair: rep,
            final_ng: ng - rep,
            ng_rate: calcRate(ng, checked),
            batch_count: Number(r.batch_count || 0),
        };
    });

    // 6. Ranking Inspector (using reconciled display name!)
    const inspRes = await pool.query(
        `SELECT
           ${INSPECTOR_DISPLAY_EXPR} AS inspector_display,
           COALESCE(SUM(l.total_ok), 0)::bigint AS total_ok,
           COALESCE(SUM(l.total_ng), 0)::bigint AS total_ng,
           COALESCE(SUM(l.total_instant_repair), 0)::bigint AS total_instant_repair,
           COUNT(DISTINCT b.id)::int AS batch_count
         ${baseJoin}
         GROUP BY ${INSPECTOR_DISPLAY_EXPR}
         ORDER BY SUM(l.total_ok + l.total_ng) DESC, inspector_display ASC
         LIMIT 15`,
        f.lineParams
    );
    const byInspector = inspRes.rows.map((r) => {
        const ok = Number(r.total_ok || 0);
        const ng = Number(r.total_ng || 0);
        const rep = Number(r.total_instant_repair || 0);
        const checked = ok + ng;
        return {
            inspector_name: r.inspector_display as string,
            total_checked: checked,
            total_ok: ok,
            total_ng: ng,
            final_ng: ng - rep,
            ng_rate: calcRate(ng, checked),
            batch_count: Number(r.batch_count || 0),
        };
    });

    // 7. Customer & Supplier breakdown
    const custRes = await pool.query(
        `SELECT
           COALESCE(NULLIF(btrim(l.customer), ''), 'Tidak Tercatat') AS customer,
           COALESCE(SUM(l.total_ok), 0)::bigint AS total_ok,
           COALESCE(SUM(l.total_ng), 0)::bigint AS total_ng,
           COALESCE(SUM(l.total_instant_repair), 0)::bigint AS total_instant_repair
         ${baseJoin}
         GROUP BY COALESCE(NULLIF(btrim(l.customer), ''), 'Tidak Tercatat')
         ORDER BY SUM(l.total_ng) DESC, SUM(l.total_ok) DESC
         LIMIT 10`,
        f.lineParams
    );
    const byCustomer = custRes.rows.map((r) => {
        const ok = Number(r.total_ok || 0);
        const ng = Number(r.total_ng || 0);
        const checked = ok + ng;
        return {
            customer: r.customer as string,
            total_checked: checked,
            total_ok: ok,
            total_ng: ng,
            ng_rate: calcRate(ng, checked),
        };
    });

    const suppRes = await pool.query(
        `SELECT
           COALESCE(NULLIF(btrim(l.manufactured_by), ''), 'Tidak Tercatat') AS supplier,
           COALESCE(SUM(l.total_ok), 0)::bigint AS total_ok,
           COALESCE(SUM(l.total_ng), 0)::bigint AS total_ng,
           COALESCE(SUM(l.total_instant_repair), 0)::bigint AS total_instant_repair
         ${baseJoin}
         GROUP BY COALESCE(NULLIF(btrim(l.manufactured_by), ''), 'Tidak Tercatat')
         ORDER BY SUM(l.total_ng) DESC, SUM(l.total_ok) DESC
         LIMIT 10`,
        f.lineParams
    );
    const bySupplier = suppRes.rows.map((r) => {
        const ok = Number(r.total_ok || 0);
        const ng = Number(r.total_ng || 0);
        const checked = ok + ng;
        return {
            supplier: r.supplier as string,
            total_checked: checked,
            total_ok: ok,
            total_ng: ng,
            ng_rate: calcRate(ng, checked),
        };
    });

    // 8. Top NG Parts
    const partRes = await pool.query(
        `SELECT
           l.part_number,
           MAX(l.part_name) AS part_name,
           MAX(l.model) AS model,
           MAX(l.customer) AS customer,
           COALESCE(SUM(l.total_ok), 0)::bigint AS total_ok,
           COALESCE(SUM(l.total_ng), 0)::bigint AS total_ng,
           COALESCE(SUM(l.total_instant_repair), 0)::bigint AS total_instant_repair
         ${baseJoin}
         GROUP BY l.part_number
         ORDER BY SUM(l.total_ng) DESC, SUM(l.total_ok + l.total_ng) DESC
         LIMIT 12`,
        f.lineParams
    );
    const topNgParts = partRes.rows.map((r) => {
        const ok = Number(r.total_ok || 0);
        const ng = Number(r.total_ng || 0);
        const rep = Number(r.total_instant_repair || 0);
        const checked = ok + ng;
        return {
            part_number: r.part_number as string,
            part_name: (r.part_name || '') as string,
            model: (r.model || '') as string,
            customer: (r.customer || '') as string,
            total_checked: checked,
            total_ok: ok,
            total_ng: ng,
            final_ng: ng - rep,
            ng_rate: calcRate(ng, checked),
        };
    });

    // 9. Repeat NG Analytics (Same Part + Same Spesifik Part NG occurring repeatedly)
    const hasDefSubpart = await checkHasDefSubpart(pool);
    const spExpr = hasDefSubpart
        ? "COALESCE(NULLIF(btrim(d.subpart_name_snapshot), ''), NULLIF(btrim(d.specified_ng_part), ''), 'Umum / Tanpa Spesifik')"
        : "COALESCE(NULLIF(btrim(d.specified_ng_part), ''), 'Umum / Tanpa Spesifik')";

    const repeatRes = await pool.query(
        `SELECT
            l.part_number,
            MAX(l.part_name) AS part_name,
            MAX(l.model) AS model,
            MAX(l.customer) AS customer,
            ${spExpr} AS spesifik_part_ng,
            string_agg(DISTINCT d.ng_type_name_snapshot, ', ' ORDER BY d.ng_type_name_snapshot) AS ng_types,
            COUNT(DISTINCT b.id)::int AS occurrence_count,
            COALESCE(SUM(d.ng_qty), 0)::bigint AS total_ng_qty,
            COALESCE(SUM(d.repair_ok_qty), 0)::bigint AS total_repair_ok,
            to_char(MAX(b.working_date), 'YYYY-MM-DD') AS last_seen_date,
            to_char(MIN(b.working_date), 'YYYY-MM-DD') AS first_seen_date
         FROM inspection_batches b
         JOIN inspection_lines l ON l.batch_id = b.id
         LEFT JOIN inspection_types it ON it.id = b.inspection_type_id
         JOIN inspection_line_defects d ON d.line_id = l.id
         ${BASE_INSPECTOR_JOIN}
         ${f.lineWhereSql} ${f.defectWhereExtra}
         GROUP BY l.part_number, ${spExpr}
         HAVING COUNT(DISTINCT b.id) >= 2
         ORDER BY COUNT(DISTINCT b.id) DESC, SUM(d.ng_qty) DESC
         LIMIT 15`,
        f.lineParams
    );
    const repeatSpesifikNg = repeatRes.rows.map((r) => ({
        part_number: r.part_number as string,
        part_name: (r.part_name || '') as string,
        model: (r.model || '') as string,
        customer: (r.customer || '') as string,
        spesifik_part_ng: r.spesifik_part_ng as string,
        ng_types: (r.ng_types || '') as string,
        occurrence_count: Number(r.occurrence_count || 0),
        total_ng_qty: Number(r.total_ng_qty || 0),
        total_repair_ok: Number(r.total_repair_ok || 0),
        last_seen_date: r.last_seen_date as string,
        first_seen_date: r.first_seen_date as string,
    }));

    // Filter options respecting actor area scopes
    const areaOptRes = scope.unrestricted
        ? await pool.query(
              'SELECT id, code, name, area_type FROM inspection_working_areas WHERE is_active ORDER BY sort_order ASC, id ASC'
          )
        : scope.allowedAreaIds.length
          ? await pool.query(
                'SELECT id, code, name, area_type FROM inspection_working_areas WHERE id = ANY($1::int[]) ORDER BY sort_order ASC, id ASC',
                [scope.allowedAreaIds]
            )
          : { rows: [] };
    const shiftOptRes = await pool.query('SELECT id, name FROM inspection_shifts WHERE is_active ORDER BY sort_order ASC');
    const typeOptRes = await pool.query(
        'SELECT id, name, category FROM inspection_types WHERE is_active ORDER BY sort_order ASC'
    );
    const ngOptRes = await pool.query(
        'SELECT id, name, ng_group FROM ng_types WHERE is_active ORDER BY sort_order ASC, lower(name) ASC'
    );

    const temporaryActions = await getDashboardTemporaryActionsSummary(
        f.appliedFilters.plant || null,
        f.appliedFilters.from || null,
        f.appliedFilters.to || null,
        pool
    ).catch(() => ({
        summary: { total_actions: 0, unique_actors: 0, total_ok: 0, total_ng: 0, total_repair_ok: 0 },
        items: [],
    }));

    return {
        filters: f.appliedFilters,
        kpis,
        trend,
        pareto,
        by_area: byArea,
        by_shift: byShift,
        by_inspector: byInspector,
        by_customer: byCustomer,
        by_supplier: bySupplier,
        top_ng_parts: topNgParts,
        repeat_spesifik_ng: repeatSpesifikNg,
        temporary_actions: temporaryActions,
        filter_options: {
            working_areas: areaOptRes.rows,
            shifts: shiftOptRes.rows,
            inspection_types: typeOptRes.rows,
            ng_types: ngOptRes.rows,
        },
    };
}

export async function getInspectionDashboardRecords(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool = defaultPool
) {
    const f = await buildDashboardFilters(actor, query, pool);
    const page = parseStrictPositiveInt(query.page) || 1;
    const rawLimit = parseStrictPositiveInt(query.limit) || 20;
    const limit = Math.min(100, Math.max(1, rawLimit));
    const offset = (page - 1) * limit;

    const baseJoin = `
      FROM inspection_batches b
      JOIN inspection_lines l ON l.batch_id = b.id
      LEFT JOIN inspection_types it ON it.id = b.inspection_type_id
      ${BASE_INSPECTOR_JOIN}
      ${f.lineWhereSql}
    `;

    const countRes = await pool.query(`SELECT COUNT(*)::int AS total ${baseJoin}`, f.lineParams);
    const total = countRes.rows[0].total as number;

    const recParams = [...f.lineParams, limit, offset];
    const rowsRes = await pool.query(
        `SELECT
           b.id AS batch_id,
           b.receipt_code,
           ${f.hasExt ? "b.plant, b.qgate_name_snapshot AS qgate_name," : "'KIIC'::text AS plant, ''::text AS qgate_name,"}
           to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
           b.shift_name_snapshot AS shift_name,
           b.working_area_name_snapshot AS working_area_name,
           b.inspection_type_name_snapshot AS inspection_type_name,
           b.source_type,
           ${INSPECTOR_DISPLAY_EXPR} AS inspector_display,
           b.inspector_name_snapshot AS raw_inspector_name,
           l.id AS line_id,
           l.method_name_snapshot AS method_name,
           l.part_number,
           l.part_name,
           ${f.hasExt ? "l.subpart_name_snapshot AS subpart_name," : "''::text AS subpart_name,"}
           l.model,
           l.customer,
           l.manufactured_by,
           l.total_ok,
           l.total_ng,
           l.total_instant_repair,
           l.historical_anomaly_flag,
           l.remarks
         ${baseJoin}
         ORDER BY b.working_date DESC, b.id DESC, l.line_order ASC
         LIMIT $${recParams.length - 1} OFFSET $${recParams.length}`,
        recParams
    );

    const items = rowsRes.rows.map((r) => {
        const ok = Number(r.total_ok || 0);
        const ng = Number(r.total_ng || 0);
        const rep = Number(r.total_instant_repair || 0);
        const checked = ok + ng;
        return {
            ...r,
            total_checked: checked,
            final_ng: ng - rep,
            ng_rate: calcRate(ng, checked),
        };
    });

    return {
        items,
        pagination: { page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) },
    };
}

export async function exportInspectionDashboardWorkbook(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool = defaultPool
) {
    const summary = await getInspectionDashboardSummary(actor, query, pool);
    const f = await buildDashboardFilters(actor, query, pool);

    const detailRes = await pool.query(
        `SELECT
           b.receipt_code,
           to_char(b.working_date, 'YYYY-MM-DD') AS working_date,
           b.working_area_name_snapshot AS working_area_name,
           b.shift_name_snapshot AS shift_name,
           b.inspection_type_name_snapshot AS inspection_type_name,
           ${INSPECTOR_DISPLAY_EXPR} AS inspector_display,
           l.method_name_snapshot AS method_name,
           l.part_number,
           l.part_name,
           l.model,
           l.customer,
           l.manufactured_by,
           l.total_ok,
           l.total_ng,
           l.total_instant_repair,
           l.historical_anomaly_flag,
           b.source_type,
           l.remarks
         FROM inspection_batches b
         JOIN inspection_lines l ON l.batch_id = b.id
         LEFT JOIN inspection_types it ON it.id = b.inspection_type_id
         ${BASE_INSPECTOR_JOIN}
         ${f.lineWhereSql}
         ORDER BY b.working_date DESC, b.id DESC, l.line_order ASC
         LIMIT 25000`,
        f.lineParams
    );

    const wb = new ExcelJS.Workbook();
    wb.creator = 'System-QGate';
    wb.created = new Date();

    const s1 = wb.addWorksheet('Ringkasan KPI & Pareto');
    s1.columns = [{ width: 32 }, { width: 22 }, { width: 18 }, { width: 18 }, { width: 18 }];
    s1.addRow([safeExcelString('System-QGate - Ringkasan Dashboard Inspeksi')]);
    s1.getRow(1).font = { bold: true, size: 13 };
    s1.addRow([
        safeExcelString('Periode Filter'),
        safeExcelString(`${summary.filters.from || 'Awal'} s/d ${summary.filters.to || 'Sekarang'}`),
    ]);
    s1.addRow([]);
    s1.addRow([safeExcelString('Metrik KPI'), safeExcelString('Nilai')]);
    s1.addRow(['Total Diperiksa', summary.kpis.total_checked]);
    s1.addRow(['Total OK', summary.kpis.total_ok]);
    s1.addRow(['Total NG', summary.kpis.total_ng]);
    s1.addRow(['NG Rate (%)', summary.kpis.ng_rate ?? '–']);
    s1.addRow(['OK Setelah Repair', summary.kpis.total_instant_repair]);
    s1.addRow(['NG Akhir', summary.kpis.final_ng]);
    s1.addRow(['Jumlah Batch', summary.kpis.batch_count]);
    s1.addRow(['Part Berbeda', summary.kpis.distinct_parts]);
    s1.addRow([]);
    s1.addRow([
        safeExcelString('Pareto Jenis NG'),
        safeExcelString('Grup'),
        safeExcelString('Qty NG'),
        safeExcelString('Porsi (%)'),
        safeExcelString('Kumulatif (%)'),
    ]);
    for (const p of summary.pareto) {
        s1.addRow([
            safeExcelString(p.ng_type_name),
            safeExcelString(p.ng_group),
            p.ng_qty,
            p.share_pct,
            p.cumulative_pct,
        ]);
    }

    const s2 = wb.addWorksheet('Data Detail Inspeksi');
    s2.addRow([
        'Receipt',
        'Tanggal Kerja',
        'Area Kerja',
        'Shift',
        'Jenis Inspeksi',
        'Inspector',
        'Metode',
        'Part Number',
        'Nama Part',
        'Model',
        'Customer',
        'Produksi / Supplier',
        'Total OK',
        'Total NG',
        'Total Diperiksa',
        'OK Repair',
        'NG Akhir',
        'Sumber',
        'Anomali Historis',
        'Catatan',
    ]);
    s2.getRow(1).font = { bold: true };
    s2.views = [{ state: 'frozen', ySplit: 1 }];

    for (const r of detailRes.rows) {
        const ok = Number(r.total_ok || 0);
        const ng = Number(r.total_ng || 0);
        const rep = Number(r.total_instant_repair || 0);
        s2.addRow([
            safeExcelString(r.receipt_code),
            safeExcelString(r.working_date),
            safeExcelString(r.working_area_name),
            safeExcelString(r.shift_name),
            safeExcelString(r.inspection_type_name),
            safeExcelString(r.inspector_display),
            safeExcelString(r.method_name),
            safeExcelString(r.part_number),
            safeExcelString(r.part_name),
            safeExcelString(r.model),
            safeExcelString(r.customer),
            safeExcelString(r.manufactured_by),
            ok,
            ng,
            ok + ng,
            rep,
            ng - rep,
            safeExcelString(r.source_type),
            r.historical_anomaly_flag ? 'Ya' : 'Tidak',
            safeExcelString(r.remarks),
        ]);
    }

    // Sheet 3: Q-Gate Chain & Cross-Tab (graceful fallback if unavailable)
    try {
        const chain = await getQGateChainAnalytics(actor, query, pool);
        const s3 = wb.addWorksheet('Q-Gate Chain & Cross-Tab');
        s3.columns = [
            { width: 28 },
            { width: 16 },
            { width: 16 },
            { width: 16 },
            { width: 16 },
            { width: 16 },
            { width: 16 },
        ];
        s3.addRow([safeExcelString('Q-Gate Chain Analytics & Cross-Tab (Origin Area x Detection Area)')]);
        s3.getRow(1).font = { bold: true, size: 13 };
        s3.addRow([]);
        s3.addRow(['RTY (%)', chain.kpis.rty_pct ?? '–', 'End-to-End First-Pass NG (%)', chain.kpis.end_to_end_first_pass_ng_rate ?? '–']);
        s3.addRow(['Final Scrap NG Rate (%)', chain.kpis.final_scrap_ng_rate ?? '–', 'Total Final Scrap (pcs)', chain.kpis.total_final_scrap_qty]);
        s3.addRow(['Customer PPM', chain.kpis.customer_ppm ?? '–', 'Total Delivery (pcs)', chain.kpis.total_delivery_qty]);
        s3.addRow(['Total Escape NG (pcs)', chain.kpis.total_escape_qty, 'Legacy Unmapped NG (pcs)', chain.kpis.legacy_unmapped_ng_qty]);
        s3.addRow([]);
        s3.addRow([
            'Area Asal (Origin)',
            'On-Site NG',
            'Escaped NG',
            'Total True NG',
            'Qty Check Area',
            'True Origin Rate (%)',
            'Escape Rate (%)',
        ]);
        s3.getRow(8).font = { bold: true };
        for (const o of chain.by_origin_area) {
            s3.addRow([
                safeExcelString(o.origin_area_name),
                o.on_site_ng,
                o.escaped_ng,
                o.total_true_ng,
                o.area_checked_qty,
                o.true_origin_rate ?? '–',
                o.escape_rate ?? '–',
            ]);
        }
        if (chain.cross_tab.columns.length > 0 && chain.cross_tab.rows.length > 0) {
            s3.addRow([]);
            const hdr = s3.addRow([
                'Matriks Origin \\ Detection',
                ...chain.cross_tab.columns.map((c) => safeExcelString(c.working_area_name)),
                'Total',
            ]);
            hdr.font = { bold: true };
            for (const r of chain.cross_tab.rows) {
                s3.addRow([
                    safeExcelString(r.origin_area_name),
                    ...r.cells.map((c) => c.qty),
                    r.total_ng,
                ]);
            }
        }
    } catch {
        // Non-blocking export section
    }

    return wb;
}
