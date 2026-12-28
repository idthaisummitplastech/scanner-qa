import type { Pool } from 'pg';
import { pool as defaultPool } from '../db';
import type { AccessUser } from '../access/repository';
import { fail as adminFail } from '../access/administration';
import {
    cleanText,
    getActorScopeConstraint,
    parseStrictPositiveInt,
    validateIsoDateString,
} from './validation';
import { normalizePlacementPlantFilter } from './masters';
import { ensurePhase3Bootstrap } from './phase3Bootstrap';

function fail(status: number, message: string): never {
    adminFail(status, message);
    throw new Error(message);
}

export interface ChainStageInput {
    stage_order: number;
    stage_label: string;
    working_area_id: number;
    working_area_code: string;
    working_area_name: string;
    area_type: 'internal' | 'external';
}

export interface ChainLineSample {
    working_area_id: number;
    working_area_name: string;
    area_type: 'internal' | 'external';
    qgate_id: number | null;
    qgate_name: string;
    is_first_pass: boolean;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
}

export interface ChainDefectSample {
    detection_area_id: number;
    detection_area_name: string;
    detection_area_type: 'internal' | 'external';
    origin_area_id: number | null;
    origin_area_name: string;
    ng_qty: number;
    repair_ok_qty: number;
    disposition: string;
}

export interface ChainComputationInput {
    stages: ChainStageInput[];
    lines: ChainLineSample[];
    defects: ChainDefectSample[];
    scrap_reports_qty: number;
    delivery_qty: number;
    delivery_claim_qty: number;
    include_legacy?: boolean;
}

export interface ChainStageMetric {
    stage_order: number;
    stage_label: string;
    areas: Array<{
        working_area_id: number;
        working_area_code: string;
        working_area_name: string;
        area_type: 'internal' | 'external';
    }>;
    total_checked: number;
    total_ok: number;
    total_ng: number;
    total_instant_repair: number;
    passed_qty: number;
    detection_ng_rate: number | null;
    first_pass_checked: number;
    first_pass_ok: number;
    first_pass_ng: number;
    fpy: number | null;
    true_origin_ng: number;
    on_site_ng: number;
    escaped_ng: number;
    true_origin_rate: number | null;
    escape_rate: number | null;
    is_active_stage: boolean;
}

export interface ChainEscapeLink {
    from_stage_order: number;
    to_stage_order: number;
    from_stage_label: string;
    to_stage_label: string;
    from_area_id: number;
    from_area_name: string;
    to_area_id: number;
    to_area_name: string;
    escaped_qty: number;
    escape_rate: number | null;
}

export interface CrossTabCell {
    detection_area_id: number;
    qty: number;
    cell_type: 'on_site' | 'escape' | 'upstream' | 'legacy';
}

export interface CrossTabRow {
    origin_area_id: number | null;
    origin_area_name: string;
    stage_order: number | null;
    is_legacy: boolean;
    total_ng: number;
    on_site_ng: number;
    escaped_ng: number;
    cells: CrossTabCell[];
}

export interface QGateChainMetricsResult {
    kpis: {
        rty: number | null;
        rty_pct: number | null;
        end_to_end_first_pass_ng_rate: number | null;
        active_stages_count: number;
        final_scrap_ng_rate: number | null;
        initial_input_qty: number;
        total_final_scrap_qty: number;
        scrap_reports_qty: number;
        defect_scrap_qty: number;
        customer_claim_qty: number;
        customer_ppm: number | null;
        total_delivery_qty: number;
        total_escape_qty: number;
        legacy_unmapped_ng_qty: number;
    };
    stages: ChainStageMetric[];
    by_qgate: Array<{
        qgate_id: number | null;
        qgate_name: string;
        working_area_name: string;
        total_checked: number;
        total_ok: number;
        total_ng: number;
        total_instant_repair: number;
        detection_ng_rate: number | null;
    }>;
    by_origin_area: Array<{
        origin_area_id: number | null;
        origin_area_name: string;
        stage_order: number | null;
        is_legacy: boolean;
        area_checked_qty: number;
        area_passed_qty: number;
        on_site_ng: number;
        escaped_ng: number;
        total_true_ng: number;
        true_origin_rate: number | null;
        escape_rate: number | null;
    }>;
    escape_links: ChainEscapeLink[];
    cross_tab: {
        columns: Array<{
            working_area_id: number;
            working_area_name: string;
            stage_order: number | null;
            area_type: 'internal' | 'external';
        }>;
        rows: CrossTabRow[];
    };
}

function roundTo(value: number, decimals = 2): number {
    const factor = 10 ** decimals;
    return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function calcPct(numerator: number, denominator: number): number | null {
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
        return null;
    }
    return roundTo((numerator * 100) / denominator, 2);
}

export function calcPpm(claimQty: number, deliveryQty: number): number | null {
    if (!Number.isFinite(claimQty) || !Number.isFinite(deliveryQty) || deliveryQty <= 0) {
        return null;
    }
    return roundTo((claimQty * 1_000_000) / deliveryQty, 1);
}

/**
 * Pure, deterministic Q-Gate Chain calculation engine.
 * Handles:
 *  - Detection Rate per Q-Gate & Stage
 *  - True Occurrence Rate per Origin Area (including downstream & Customer escapes)
 *  - Escape / Outflow Rate between upstream and downstream stages
 *  - End-to-End First-Pass NG Rate via RTY (product of active stage FPYs, skipping inactive gates)
 *  - Final Scrap NG Rate (combining Scrap Reports + Scrap-disposition defects + Customer Claim without rework double-counting)
 *  - Customer PPM (Claim / Delivery * 1,000,000)
 *  - Cross-Tab Matrix (Origin Area x Detection Area) with transparent Legacy row for unmapped historical data
 */
export function computeQGateChainMetrics(input: ChainComputationInput): QGateChainMetricsResult {
    const includeLegacy = input.include_legacy ?? true;

    // 1. Build stage lookup by working_area_id
    const areaStageOrder = new Map<number, number>();
    const areaStageLabel = new Map<number, string>();
    const stageGroups = new Map<number, { stage_order: number; stage_label: string; areas: ChainStageInput[] }>();

    const sortedStages = [...input.stages].sort((a, b) => a.stage_order - b.stage_order || a.working_area_id - b.working_area_id);
    for (const s of sortedStages) {
        areaStageOrder.set(s.working_area_id, s.stage_order);
        areaStageLabel.set(s.working_area_id, s.stage_label || s.working_area_name);
        const grp = stageGroups.get(s.stage_order) || {
            stage_order: s.stage_order,
            stage_label: s.stage_label || s.working_area_name,
            areas: [],
        };
        if (!grp.areas.some((a) => a.working_area_id === s.working_area_id)) {
            grp.areas.push(s);
        }
        stageGroups.set(s.stage_order, grp);
    }

    // Include any detection/origin areas present in transaction data even if not yet assigned to a stage
    const knownAreas = new Map<number, { id: number; name: string; area_type: 'internal' | 'external' }>();
    for (const s of sortedStages) {
        knownAreas.set(s.working_area_id, {
            id: s.working_area_id,
            name: s.working_area_name,
            area_type: s.area_type,
        });
    }
    for (const l of input.lines) {
        if (!knownAreas.has(l.working_area_id)) {
            knownAreas.set(l.working_area_id, {
                id: l.working_area_id,
                name: l.working_area_name,
                area_type: l.area_type,
            });
        }
    }
    for (const d of input.defects) {
        if (!knownAreas.has(d.detection_area_id)) {
            knownAreas.set(d.detection_area_id, {
                id: d.detection_area_id,
                name: d.detection_area_name,
                area_type: d.detection_area_type,
            });
        }
        if (d.origin_area_id !== null && !knownAreas.has(d.origin_area_id)) {
            knownAreas.set(d.origin_area_id, {
                id: d.origin_area_id,
                name: d.origin_area_name || `Area #${d.origin_area_id}`,
                area_type: 'internal',
            });
        }
    }

    // 2. Aggregate line stats per area & per Q-Gate
    const areaLineStats = new Map<
        number,
        {
            total_ok: number;
            total_ng: number;
            total_instant_repair: number;
            first_pass_ok: number;
            first_pass_ng: number;
        }
    >();
    const qgateStats = new Map<
        string,
        {
            qgate_id: number | null;
            qgate_name: string;
            working_area_name: string;
            total_ok: number;
            total_ng: number;
            total_instant_repair: number;
        }
    >();

    let customerAreaNgQty = 0;

    for (const l of input.lines) {
        const ok = Math.max(0, Number(l.total_ok || 0));
        const ng = Math.max(0, Number(l.total_ng || 0));
        const rep = Math.max(0, Number(l.total_instant_repair || 0));

        const cur = areaLineStats.get(l.working_area_id) || {
            total_ok: 0,
            total_ng: 0,
            total_instant_repair: 0,
            first_pass_ok: 0,
            first_pass_ng: 0,
        };
        cur.total_ok += ok;
        cur.total_ng += ng;
        cur.total_instant_repair += rep;
        if (l.is_first_pass) {
            cur.first_pass_ok += ok;
            cur.first_pass_ng += ng;
        }
        areaLineStats.set(l.working_area_id, cur);

        if (l.area_type === 'external') {
            customerAreaNgQty += ng;
        }

        const qgKey = `${l.qgate_id ?? 'none'}::${l.qgate_name || l.working_area_name}`;
        const qgCur = qgateStats.get(qgKey) || {
            qgate_id: l.qgate_id,
            qgate_name: l.qgate_name || `${l.working_area_name} (Tanpa QGate)`,
            working_area_name: l.working_area_name,
            total_ok: 0,
            total_ng: 0,
            total_instant_repair: 0,
        };
        qgCur.total_ok += ok;
        qgCur.total_ng += ng;
        qgCur.total_instant_repair += rep;
        qgateStats.set(qgKey, qgCur);
    }

    // 3. Aggregate defects by (origin_area_id, detection_area_id)
    const crossCellQty = new Map<string, number>(); // `${originKey}::${detId}`
    const originSummary = new Map<
        string,
        {
            origin_area_id: number | null;
            origin_area_name: string;
            is_legacy: boolean;
            on_site_ng: number;
            escaped_ng: number;
            total_true_ng: number;
        }
    >();

    let defectScrapQty = 0;
    let totalEscapeQty = 0;
    let legacyUnmappedNgQty = 0;
    const escapePairMap = new Map<
        string,
        {
            from_area_id: number;
            from_area_name: string;
            to_area_id: number;
            to_area_name: string;
            escaped_qty: number;
        }
    >();

    const classifyDefectCell = (
        originAreaId: number | null,
        detectionAreaId: number,
        detectionAreaType: 'internal' | 'external'
    ): 'on_site' | 'escape' | 'upstream' | 'legacy' => {
        if (originAreaId === null) return 'legacy';
        if (originAreaId === detectionAreaId) return 'on_site';
        const oOrder = areaStageOrder.get(originAreaId);
        const dOrder = areaStageOrder.get(detectionAreaId);
        if (oOrder !== undefined && dOrder !== undefined) {
            if (dOrder > oOrder) return 'escape';
            if (dOrder < oOrder) return 'upstream';
            return 'on_site'; // parallel areas on same stage
        }
        if (detectionAreaType === 'external') return 'escape';
        return 'escape';
    };

    for (const d of input.defects) {
        const qty = Math.max(0, Number(d.ng_qty || 0));
        if (qty <= 0) continue;

        if ((d.disposition || '').toUpperCase() === 'SCRAP') {
            defectScrapQty += qty;
        }

        const isLegacy = d.origin_area_id === null;
        if (isLegacy) {
            legacyUnmappedNgQty += qty;
            if (!includeLegacy) continue;
        }

        const originKey = isLegacy ? 'legacy' : String(d.origin_area_id);
        const cellType = classifyDefectCell(d.origin_area_id, d.detection_area_id, d.detection_area_type);

        const cellKey = `${originKey}::${d.detection_area_id}`;
        crossCellQty.set(cellKey, (crossCellQty.get(cellKey) || 0) + qty);

        const oCur = originSummary.get(originKey) || {
            origin_area_id: d.origin_area_id,
            origin_area_name: isLegacy
                ? 'Belum Dipetakan (Legacy)'
                : d.origin_area_name || knownAreas.get(d.origin_area_id!)?.name || `Area #${d.origin_area_id}`,
            is_legacy: isLegacy,
            on_site_ng: 0,
            escaped_ng: 0,
            total_true_ng: 0,
        };
        oCur.total_true_ng += qty;
        if (cellType === 'escape') {
            oCur.escaped_ng += qty;
            totalEscapeQty += qty;
            if (d.origin_area_id !== null) {
                const pairKey = `${d.origin_area_id}->${d.detection_area_id}`;
                const pCur = escapePairMap.get(pairKey) || {
                    from_area_id: d.origin_area_id,
                    from_area_name: oCur.origin_area_name,
                    to_area_id: d.detection_area_id,
                    to_area_name: d.detection_area_name || knownAreas.get(d.detection_area_id)?.name || `Area #${d.detection_area_id}`,
                    escaped_qty: 0,
                };
                pCur.escaped_qty += qty;
                escapePairMap.set(pairKey, pCur);
            }
        } else if (cellType === 'on_site') {
            oCur.on_site_ng += qty;
        }
        originSummary.set(originKey, oCur);
    }

    // 4. Build per-stage metrics & RTY (product of active stage FPYs)
    const orderedStageNums = Array.from(stageGroups.keys()).sort((a, b) => a - b);
    const stages: ChainStageMetric[] = [];
    let rtyProduct = 1;
    let activeStagesCount = 0;

    for (const sNum of orderedStageNums) {
        const grp = stageGroups.get(sNum)!;
        let totalOk = 0;
        let totalNg = 0;
        let totalRep = 0;
        let fpOk = 0;
        let fpNg = 0;
        let onSiteNg = 0;
        let escapedNg = 0;
        let trueOriginNg = 0;

        for (const a of grp.areas) {
            const st = areaLineStats.get(a.working_area_id);
            if (st) {
                totalOk += st.total_ok;
                totalNg += st.total_ng;
                totalRep += st.total_instant_repair;
                fpOk += st.first_pass_ok;
                fpNg += st.first_pass_ng;
            }
            const oStat = originSummary.get(String(a.working_area_id));
            if (oStat) {
                onSiteNg += oStat.on_site_ng;
                escapedNg += oStat.escaped_ng;
                trueOriginNg += oStat.total_true_ng;
            }
        }

        const totalChecked = totalOk + totalNg;
        const passedQty = totalOk + totalRep;
        const fpChecked = fpOk + fpNg;
        const isActiveStage = fpChecked > 0;
        const fpy = isActiveStage ? fpOk / fpChecked : null;
        if (fpy !== null) {
            rtyProduct *= fpy;
            activeStagesCount += 1;
        }

        stages.push({
            stage_order: grp.stage_order,
            stage_label: grp.stage_label,
            areas: grp.areas.map((a) => ({
                working_area_id: a.working_area_id,
                working_area_code: a.working_area_code,
                working_area_name: a.working_area_name,
                area_type: a.area_type,
            })),
            total_checked: totalChecked,
            total_ok: totalOk,
            total_ng: totalNg,
            total_instant_repair: totalRep,
            passed_qty: passedQty,
            detection_ng_rate: calcPct(totalNg, totalChecked),
            first_pass_checked: fpChecked,
            first_pass_ok: fpOk,
            first_pass_ng: fpNg,
            fpy: fpy !== null ? roundTo(fpy, 6) : null,
            true_origin_ng: trueOriginNg,
            on_site_ng: onSiteNg,
            escaped_ng: escapedNg,
            true_origin_rate: calcPct(trueOriginNg, totalChecked),
            escape_rate: calcPct(escapedNg, passedQty),
            is_active_stage: isActiveStage,
        });
    }

    // Fallback RTY if no flow template stages were supplied: compute across active distinct areas
    if (stages.length === 0) {
        const sortedFallbackAreas = Array.from(knownAreas.values()).sort((a, b) => {
            if (a.area_type !== b.area_type) return a.area_type === 'internal' ? -1 : 1;
            return a.id - b.id;
        });
        for (const a of sortedFallbackAreas) {
            const st = areaLineStats.get(a.id);
            if (!st) continue;
            const fpChecked = st.first_pass_ok + st.first_pass_ng;
            if (fpChecked > 0) {
                rtyProduct *= st.first_pass_ok / fpChecked;
                activeStagesCount += 1;
            }
        }
    }

    const rty = activeStagesCount > 0 ? roundTo(rtyProduct, 6) : null;
    const rtyPct = rty !== null ? roundTo(rty * 100, 2) : null;
    const e2eFirstPassNgRate = rty !== null ? roundTo((1 - rty) * 100, 2) : null;

    // 5. Final Scrap NG Rate (without double-counting rework)
    const scrapReportsQty = Math.max(0, Number(input.scrap_reports_qty || 0));
    const deliveryQty = Math.max(0, Number(input.delivery_qty || 0));
    const deliveryClaimQty = Math.max(0, Number(input.delivery_claim_qty || 0));
    const effectiveClaimQty = deliveryClaimQty > 0 ? deliveryClaimQty : customerAreaNgQty;
    const totalFinalScrapQty = scrapReportsQty + defectScrapQty + effectiveClaimQty;

    // Initial input qty = checked qty of the earliest active internal stage (e.g., Injection / Incoming)
    let initialInputQty = 0;
    const firstActiveStage = stages.find((s) => s.total_checked > 0);
    if (firstActiveStage) {
        initialInputQty = firstActiveStage.total_checked;
    } else {
        for (const st of areaLineStats.values()) {
            const checked = st.total_ok + st.total_ng;
            if (checked > initialInputQty) initialInputQty = checked;
        }
    }
    const finalScrapNgRate = calcPct(totalFinalScrapQty, initialInputQty);

    // 6. Customer PPM
    const customerPpm = calcPpm(effectiveClaimQty, deliveryQty);

    // 7. Escape Links
    const escapeLinks: ChainEscapeLink[] = Array.from(escapePairMap.values())
        .map((pair) => {
            const fromStats = areaLineStats.get(pair.from_area_id);
            const fromPassed = fromStats ? fromStats.total_ok + fromStats.total_instant_repair : 0;
            return {
                from_stage_order: areaStageOrder.get(pair.from_area_id) ?? 0,
                to_stage_order: areaStageOrder.get(pair.to_area_id) ?? 999,
                from_stage_label: areaStageLabel.get(pair.from_area_id) || pair.from_area_name,
                to_stage_label: areaStageLabel.get(pair.to_area_id) || pair.to_area_name,
                from_area_id: pair.from_area_id,
                from_area_name: pair.from_area_name,
                to_area_id: pair.to_area_id,
                to_area_name: pair.to_area_name,
                escaped_qty: pair.escaped_qty,
                escape_rate: calcPct(pair.escaped_qty, fromPassed),
            };
        })
        .sort((a, b) => b.escaped_qty - a.escaped_qty || a.from_stage_order - b.from_stage_order);

    // 8. By Q-Gate breakdown
    const byQgate = Array.from(qgateStats.values())
        .map((q) => {
            const checked = q.total_ok + q.total_ng;
            return {
                qgate_id: q.qgate_id,
                qgate_name: q.qgate_name,
                working_area_name: q.working_area_name,
                total_checked: checked,
                total_ok: q.total_ok,
                total_ng: q.total_ng,
                total_instant_repair: q.total_instant_repair,
                detection_ng_rate: calcPct(q.total_ng, checked),
            };
        })
        .sort((a, b) => b.total_ng - a.total_ng || b.total_checked - a.total_checked);

    // 9. By Origin Area breakdown
    const allOriginKeys = new Set<string>([
        ...sortedStages.map((s) => String(s.working_area_id)),
        ...Array.from(originSummary.keys()),
    ]);
    const byOriginArea = Array.from(allOriginKeys)
        .map((key) => {
            const isLegacy = key === 'legacy';
            const areaId = isLegacy ? null : Number(key);
            const oStat = originSummary.get(key);
            const lStat = areaId !== null ? areaLineStats.get(areaId) : undefined;
            const areaChecked = lStat ? lStat.total_ok + lStat.total_ng : 0;
            const areaPassed = lStat ? lStat.total_ok + lStat.total_instant_repair : 0;
            const onSite = oStat?.on_site_ng || 0;
            const escaped = oStat?.escaped_ng || 0;
            const totalTrue = oStat?.total_true_ng || 0;
            return {
                origin_area_id: areaId,
                origin_area_name: isLegacy
                    ? 'Belum Dipetakan (Legacy)'
                    : oStat?.origin_area_name || knownAreas.get(areaId!)?.name || `Area #${areaId}`,
                stage_order: areaId !== null ? (areaStageOrder.get(areaId) ?? null) : null,
                is_legacy: isLegacy,
                area_checked_qty: areaChecked,
                area_passed_qty: areaPassed,
                on_site_ng: onSite,
                escaped_ng: escaped,
                total_true_ng: totalTrue,
                true_origin_rate: isLegacy ? null : calcPct(totalTrue, areaChecked),
                escape_rate: isLegacy ? null : calcPct(escaped, areaPassed),
            };
        })
        .filter((r) => r.total_true_ng > 0 || r.area_checked_qty > 0)
        .sort((a, b) => {
            if (a.is_legacy !== b.is_legacy) return a.is_legacy ? 1 : -1;
            const oa = a.stage_order ?? 999;
            const ob = b.stage_order ?? 999;
            if (oa !== ob) return oa - ob;
            return b.total_true_ng - a.total_true_ng;
        });

    // 10. Cross-Tab Matrix (Origin Area x Detection Area)
    const columns = Array.from(knownAreas.values())
        .filter((a) => {
            const hasLines = areaLineStats.has(a.id);
            const hasStage = areaStageOrder.has(a.id);
            const hasDefects = input.defects.some((d) => d.detection_area_id === a.id);
            return hasLines || hasStage || hasDefects;
        })
        .map((a) => ({
            working_area_id: a.id,
            working_area_name: a.name,
            stage_order: areaStageOrder.get(a.id) ?? null,
            area_type: a.area_type,
        }))
        .sort((a, b) => {
            const oa = a.stage_order ?? (a.area_type === 'external' ? 998 : 990);
            const ob = b.stage_order ?? (b.area_type === 'external' ? 998 : 990);
            if (oa !== ob) return oa - ob;
            return a.working_area_id - b.working_area_id;
        });

    const rows: CrossTabRow[] = byOriginArea
        .filter((r) => r.total_true_ng > 0 || (!r.is_legacy && r.stage_order !== null))
        .map((r) => {
            const originKey = r.is_legacy ? 'legacy' : String(r.origin_area_id);
            const cells: CrossTabCell[] = columns.map((col) => {
                const qty = crossCellQty.get(`${originKey}::${col.working_area_id}`) || 0;
                const cellType = classifyDefectCell(
                    r.origin_area_id,
                    col.working_area_id,
                    col.area_type
                );
                return {
                    detection_area_id: col.working_area_id,
                    qty,
                    cell_type: cellType,
                };
            });
            return {
                origin_area_id: r.origin_area_id,
                origin_area_name: r.origin_area_name,
                stage_order: r.stage_order,
                is_legacy: r.is_legacy,
                total_ng: r.total_true_ng,
                on_site_ng: r.on_site_ng,
                escaped_ng: r.escaped_ng,
                cells,
            };
        });

    return {
        kpis: {
            rty,
            rty_pct: rtyPct,
            end_to_end_first_pass_ng_rate: e2eFirstPassNgRate,
            active_stages_count: activeStagesCount,
            final_scrap_ng_rate: finalScrapNgRate,
            initial_input_qty: initialInputQty,
            total_final_scrap_qty: totalFinalScrapQty,
            scrap_reports_qty: scrapReportsQty,
            defect_scrap_qty: defectScrapQty,
            customer_claim_qty: effectiveClaimQty,
            customer_ppm: customerPpm,
            total_delivery_qty: deliveryQty,
            total_escape_qty: totalEscapeQty,
            legacy_unmapped_ng_qty: legacyUnmappedNgQty,
        },
        stages,
        by_qgate: byQgate,
        by_origin_area: byOriginArea,
        escape_links: escapeLinks,
        cross_tab: {
            columns,
            rows,
        },
    };
}

function getJakartaTodayIso(): string {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
}

export async function getQGateChainAnalytics(
    actor: AccessUser,
    query: Record<string, unknown>,
    pool: Pool = defaultPool
) {
    await ensurePhase3Bootstrap(pool);
    const scope = await getActorScopeConstraint(actor, pool);

    const plantFilter = normalizePlacementPlantFilter(query.plant);
    const allDates = query.all_dates === 'true';
    const includeLegacy = query.include_legacy !== 'false';
    const basis: 'check_date' | 'production_lot' =
        query.basis === 'production_lot' ? 'production_lot' : 'check_date';
    const lotQ = cleanText(query.lot_no, 80);
    const partQ = cleanText(query.part_q, 100);
    const modelQ = cleanText(query.model, 80);
    const customerQ = cleanText(query.customer, 100);
    const shiftId = query.shift_id ? parseStrictPositiveInt(query.shift_id) : null;
    const inspectionTypeId = query.inspection_type_id
        ? parseStrictPositiveInt(query.inspection_type_id)
        : null;
    const ngTypeId = query.ng_type_id ? parseStrictPositiveInt(query.ng_type_id) : null;
    const sourceType =
        query.source_type === 'form' || query.source_type === 'excel_import'
            ? query.source_type
            : 'all';
    const checkCategory =
        query.check_category === 'initial' || query.check_category === 'recheck'
            ? query.check_category
            : 'all';
    const requestedTemplateId = query.flow_template_id
        ? parseStrictPositiveInt(query.flow_template_id)
        : null;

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
        if (from && to && from > to) {
            fail(400, 'Tanggal mulai tidak boleh lebih besar dari tanggal akhir.');
        }
    }

    // 1. Resolve flow template (explicit if matches plant -> part's assigned template -> plant default)
    const templatePlantParam =
        plantFilter === 'KIIC' || plantFilter === 'GIIC' ? plantFilter : null;
    const templatesRes = await pool.query(
        `SELECT t.id, t.plant, t.code, t.name, t.description, t.is_default,
                (SELECT COUNT(*)::int FROM part_variants pv WHERE pv.flow_template_id = t.id) AS linked_parts_count
         FROM process_flow_templates t
         WHERE t.is_active = true AND ($1::text IS NULL OR t.plant = $1)
         ORDER BY CASE WHEN t.plant = 'KIIC' THEN 0 ELSE 1 END, t.is_default DESC, t.sort_order ASC, t.id ASC`,
        [templatePlantParam]
    );

    const validRequestedTemplateId =
        requestedTemplateId &&
        templatesRes.rows.some((t) => Number(t.id) === requestedTemplateId)
            ? requestedTemplateId
            : null;

    let activeTemplateId: number | null = validRequestedTemplateId;
    if (!activeTemplateId && partQ) {
        const pvTpl = await pool.query(
            `SELECT pv.flow_template_id
             FROM part_variants pv
             JOIN process_flow_templates t ON t.id = pv.flow_template_id AND t.is_active = true
             WHERE pv.flow_template_id IS NOT NULL
               AND ($3::text IS NULL OR t.plant = $3)
               AND (lower(pv.part_number) = lower($1) OR pv.part_number ILIKE $2)
             ORDER BY CASE WHEN lower(pv.part_number) = lower($1) THEN 0 ELSE 1 END, pv.id ASC
             LIMIT 1`,
            [partQ, `%${partQ}%`, templatePlantParam]
        );
        if (pvTpl.rows[0]?.flow_template_id) {
            activeTemplateId = Number(pvTpl.rows[0].flow_template_id);
        }
    }
    if (!activeTemplateId && templatesRes.rows.length > 0) {
        activeTemplateId = Number(templatesRes.rows[0].id);
    }

    const stagesRes = activeTemplateId
        ? await pool.query(
              `SELECT s.stage_order,
                      COALESCE(NULLIF(btrim(s.stage_label), ''), a.name) AS stage_label,
                      a.id AS working_area_id,
                      a.code AS working_area_code,
                      a.name AS working_area_name,
                      a.area_type
               FROM process_flow_stages s
               JOIN inspection_working_areas a ON a.id = s.working_area_id
               WHERE s.template_id = $1
               ORDER BY s.stage_order ASC, s.id ASC`,
              [activeTemplateId]
          )
        : { rows: [] };

    // 2. Build WHERE clause for inspection lines & defects
    const lineConds: string[] = ["b.status = 'active'"];
    const lineParams: unknown[] = [];

    if (!scope.unrestricted) {
        if (!scope.allowedAreaIds.length) {
            lineConds.push('1 = 0');
        } else {
            lineParams.push(scope.allowedAreaIds);
            lineConds.push(`b.working_area_id = ANY($${lineParams.length}::int[])`);
        }
    }
    if (plantFilter) {
        lineParams.push(plantFilter);
        // Include CUSTOMER batches when evaluating full plant chain unless explicitly CUSTOMER only
        if (plantFilter === 'KIIC' || plantFilter === 'GIIC') {
            lineConds.push(`(b.plant = $${lineParams.length} OR b.plant = 'CUSTOMER')`);
        } else {
            lineConds.push(`b.plant = $${lineParams.length}`);
        }
    }
    if (basis === 'production_lot' && lotQ) {
        lineParams.push(`%${lotQ}%`);
        lineConds.push(
            `(l.lot_no ILIKE $${lineParams.length} OR l.kanban_id ILIKE $${lineParams.length} OR l.do_number ILIKE $${lineParams.length})`
        );
    } else {
        if (from) {
            lineParams.push(from);
            lineConds.push(`b.working_date >= $${lineParams.length}::date`);
        }
        if (to) {
            lineParams.push(to);
            lineConds.push(`b.working_date <= $${lineParams.length}::date`);
        }
        if (lotQ) {
            lineParams.push(`%${lotQ}%`);
            lineConds.push(
                `(l.lot_no ILIKE $${lineParams.length} OR l.kanban_id ILIKE $${lineParams.length} OR l.do_number ILIKE $${lineParams.length})`
            );
        }
    }
    if (shiftId) {
        lineParams.push(shiftId);
        lineConds.push(`b.shift_id = $${lineParams.length}`);
    }
    if (inspectionTypeId) {
        lineParams.push(inspectionTypeId);
        lineConds.push(`b.inspection_type_id = $${lineParams.length}`);
    }
    if (sourceType !== 'all') {
        lineParams.push(sourceType);
        lineConds.push(`b.source_type = $${lineParams.length}`);
    }
    if (checkCategory === 'initial') {
        lineConds.push(`COALESCE(l.is_first_pass, true) = true`);
    } else if (checkCategory === 'recheck') {
        lineConds.push(`COALESCE(l.is_first_pass, true) = false`);
    }
    if (partQ) {
        lineParams.push(`%${partQ}%`);
        lineConds.push(`(l.part_number ILIKE $${lineParams.length} OR l.part_name ILIKE $${lineParams.length})`);
    }
    if (modelQ) {
        lineParams.push(`%${modelQ}%`);
        lineConds.push(`l.model ILIKE $${lineParams.length}`);
    }
    if (customerQ) {
        lineParams.push(`%${customerQ}%`);
        lineConds.push(`l.customer ILIKE $${lineParams.length}`);
    }
    if (validRequestedTemplateId) {
        const selectedTpl = templatesRes.rows.find((t) => Number(t.id) === validRequestedTemplateId);
        const linkedPartsCount = Number(selectedTpl?.linked_parts_count || 0);
        const stageAreaIds = stagesRes.rows
            .map((r) => Number(r.working_area_id))
            .filter((id) => Number.isFinite(id) && id > 0);
        if (linkedPartsCount > 0) {
            lineParams.push(validRequestedTemplateId);
            lineConds.push(
                `EXISTS (SELECT 1 FROM part_variants pv_t WHERE pv_t.id = l.part_variant_id AND pv_t.flow_template_id = $${lineParams.length})`
            );
        } else if (stageAreaIds.length > 0) {
            lineParams.push(stageAreaIds);
            lineConds.push(`b.working_area_id = ANY($${lineParams.length}::int[])`);
        }
    }

    const defectConds = [...lineConds];
    const defectParams = [...lineParams];
    if (ngTypeId) {
        lineParams.push(ngTypeId);
        lineConds.push(
            `EXISTS (SELECT 1 FROM inspection_line_defects d_f WHERE d_f.line_id = l.id AND d_f.ng_type_id = $${lineParams.length})`
        );
        defectParams.push(ngTypeId);
        defectConds.push(`d.ng_type_id = $${defectParams.length}`);
    }

    const lineWhere = `WHERE ${lineConds.join(' AND ')}`;
    const defectWhere = `WHERE ${defectConds.join(' AND ')}`;

    // 3. Scrap reports filter
    const scrapConds: string[] = [];
    const scrapParams: unknown[] = [];
    if (plantFilter) {
        scrapParams.push(plantFilter);
        if (plantFilter === 'KIIC' || plantFilter === 'GIIC') {
            scrapConds.push(`(s.plant = $${scrapParams.length} OR s.plant = 'CUSTOMER')`);
        } else {
            scrapConds.push(`s.plant = $${scrapParams.length}`);
        }
    }
    if (!(basis === 'production_lot' && lotQ)) {
        if (from) {
            scrapParams.push(from);
            scrapConds.push(`s.report_date >= $${scrapParams.length}::date`);
        }
        if (to) {
            scrapParams.push(to);
            scrapConds.push(`s.report_date <= $${scrapParams.length}::date`);
        }
    }
    if (partQ) {
        scrapParams.push(`%${partQ}%`);
        scrapConds.push(`(s.part_number ILIKE $${scrapParams.length} OR s.part_name ILIKE $${scrapParams.length})`);
    }
    if (modelQ) {
        scrapParams.push(`%${modelQ}%`);
        scrapConds.push(`s.model ILIKE $${scrapParams.length}`);
    }
    if (customerQ) {
        scrapParams.push(`%${customerQ}%`);
        scrapConds.push(`s.customer ILIKE $${scrapParams.length}`);
    }
    const scrapWhere = scrapConds.length ? `WHERE ${scrapConds.join(' AND ')}` : '';

    // 4. Customer delivery logs filter
    const delConds: string[] = [];
    const delParams: unknown[] = [];
    if (plantFilter) {
        delParams.push(plantFilter);
        if (plantFilter === 'KIIC' || plantFilter === 'GIIC') {
            delConds.push(`(c.plant = $${delParams.length} OR c.plant = 'CUSTOMER')`);
        } else {
            delConds.push(`c.plant = $${delParams.length}`);
        }
    }
    if (basis === 'production_lot' && lotQ) {
        delParams.push(`%${lotQ}%`);
        delConds.push(`c.do_number ILIKE $${delParams.length}`);
    } else {
        if (from) {
            delParams.push(from);
            delConds.push(`c.delivery_date >= $${delParams.length}::date`);
        }
        if (to) {
            delParams.push(to);
            delConds.push(`c.delivery_date <= $${delParams.length}::date`);
        }
        if (lotQ) {
            delParams.push(`%${lotQ}%`);
            delConds.push(`c.do_number ILIKE $${delParams.length}`);
        }
    }
    if (partQ) {
        delParams.push(`%${partQ}%`);
        delConds.push(`(c.part_number ILIKE $${delParams.length} OR c.part_name ILIKE $${delParams.length})`);
    }
    if (customerQ) {
        delParams.push(`%${customerQ}%`);
        delConds.push(`c.customer ILIKE $${delParams.length}`);
    }
    const delWhere = delConds.length ? `WHERE ${delConds.join(' AND ')}` : '';

    // Execute the 4 focused aggregate queries in parallel
    const [linesRes, defectsRes, scrapRes, deliveryRes] = await Promise.all([
        pool.query(
            `SELECT b.working_area_id,
                    b.working_area_name_snapshot AS working_area_name,
                    COALESCE(wa.area_type, 'internal') AS area_type,
                    b.qgate_id,
                    COALESCE(NULLIF(btrim(b.qgate_name_snapshot), ''), b.working_area_name_snapshot) AS qgate_name,
                    COALESCE(l.is_first_pass, true) AS is_first_pass,
                    COALESCE(SUM(l.total_ok), 0)::bigint AS total_ok,
                    COALESCE(SUM(l.total_ng), 0)::bigint AS total_ng,
                    COALESCE(SUM(l.total_instant_repair), 0)::bigint AS total_instant_repair
             FROM inspection_batches b
             JOIN inspection_lines l ON l.batch_id = b.id
             LEFT JOIN inspection_working_areas wa ON wa.id = b.working_area_id
             ${lineWhere}
             GROUP BY b.working_area_id, b.working_area_name_snapshot, COALESCE(wa.area_type, 'internal'),
                      b.qgate_id, COALESCE(NULLIF(btrim(b.qgate_name_snapshot), ''), b.working_area_name_snapshot),
                      COALESCE(l.is_first_pass, true)`,
            lineParams
        ),
        pool.query(
            `SELECT b.working_area_id AS detection_area_id,
                    b.working_area_name_snapshot AS detection_area_name,
                    COALESCE(wa_det.area_type, 'internal') AS detection_area_type,
                    d.origin_area_id,
                    COALESCE(NULLIF(btrim(d.origin_area_name_snapshot), ''), wa_orig.name, '') AS origin_area_name,
                    COALESCE(d.disposition, 'UNSPECIFIED') AS disposition,
                    COALESCE(SUM(d.ng_qty), 0)::bigint AS ng_qty,
                    COALESCE(SUM(d.repair_ok_qty), 0)::bigint AS repair_ok_qty
             FROM inspection_batches b
             JOIN inspection_lines l ON l.batch_id = b.id
             JOIN inspection_line_defects d ON d.line_id = l.id
             LEFT JOIN inspection_working_areas wa_det ON wa_det.id = b.working_area_id
             LEFT JOIN inspection_working_areas wa_orig ON wa_orig.id = d.origin_area_id
             ${defectWhere}
             GROUP BY b.working_area_id, b.working_area_name_snapshot, COALESCE(wa_det.area_type, 'internal'),
                      d.origin_area_id, COALESCE(NULLIF(btrim(d.origin_area_name_snapshot), ''), wa_orig.name, ''),
                      COALESCE(d.disposition, 'UNSPECIFIED')`,
            defectParams
        ),
        pool.query(
            `SELECT COALESCE(SUM(s.qty), 0)::bigint AS total_scrap_qty
             FROM scrap_reports s
             ${scrapWhere}`,
            scrapParams
        ),
        pool.query(
            `SELECT COALESCE(SUM(c.qty_delivery), 0)::bigint AS total_delivery_qty,
                    COALESCE(SUM(c.qty_claim), 0)::bigint AS total_claim_qty
             FROM customer_delivery_logs c
             ${delWhere}`,
            delParams
        ),
    ]);

    const metrics = computeQGateChainMetrics({
        stages: stagesRes.rows.map((r) => ({
            stage_order: Number(r.stage_order),
            stage_label: String(r.stage_label || r.working_area_name),
            working_area_id: Number(r.working_area_id),
            working_area_code: String(r.working_area_code || ''),
            working_area_name: String(r.working_area_name || ''),
            area_type: r.area_type === 'external' ? 'external' : 'internal',
        })),
        lines: linesRes.rows.map((r) => ({
            working_area_id: Number(r.working_area_id),
            working_area_name: String(r.working_area_name || ''),
            area_type: r.area_type === 'external' ? 'external' : 'internal',
            qgate_id: r.qgate_id !== null ? Number(r.qgate_id) : null,
            qgate_name: String(r.qgate_name || ''),
            is_first_pass: Boolean(r.is_first_pass),
            total_ok: Number(r.total_ok || 0),
            total_ng: Number(r.total_ng || 0),
            total_instant_repair: Number(r.total_instant_repair || 0),
        })),
        defects: defectsRes.rows.map((r) => ({
            detection_area_id: Number(r.detection_area_id),
            detection_area_name: String(r.detection_area_name || ''),
            detection_area_type: r.detection_area_type === 'external' ? 'external' : 'internal',
            origin_area_id: r.origin_area_id !== null ? Number(r.origin_area_id) : null,
            origin_area_name: String(r.origin_area_name || ''),
            ng_qty: Number(r.ng_qty || 0),
            repair_ok_qty: Number(r.repair_ok_qty || 0),
            disposition: String(r.disposition || 'UNSPECIFIED'),
        })),
        scrap_reports_qty: Number(scrapRes.rows[0]?.total_scrap_qty || 0),
        delivery_qty: Number(deliveryRes.rows[0]?.total_delivery_qty || 0),
        delivery_claim_qty: Number(deliveryRes.rows[0]?.total_claim_qty || 0),
        include_legacy: includeLegacy,
    });

    return {
        filters: {
            from,
            to,
            all_dates: allDates,
            plant: plantFilter || 'all',
            basis,
            lot_no: lotQ,
            part_q: partQ,
            model: modelQ,
            customer: customerQ,
            include_legacy: includeLegacy,
            active_template_id: activeTemplateId,
        },
        templates: templatesRes.rows,
        ...metrics,
    };
}
