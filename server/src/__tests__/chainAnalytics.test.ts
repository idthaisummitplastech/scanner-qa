import { describe, it, expect } from 'vitest';
import {
    calcPct,
    calcPpm,
    computeQGateChainMetrics,
    type ChainStageInput,
} from '../irq/chainAnalytics';

const PAINTED_STAGES: ChainStageInput[] = [
    {
        stage_order: 1,
        stage_label: 'Injection',
        working_area_id: 1,
        working_area_code: 'KIIC_INJ',
        working_area_name: 'KIIC Injection Floor',
        area_type: 'internal',
    },
    {
        stage_order: 2,
        stage_label: 'Painting & Buffing',
        working_area_id: 2,
        working_area_code: 'KIIC_PNT',
        working_area_name: 'KIIC Painting and Buffing Floor',
        area_type: 'internal',
    },
    {
        stage_order: 3,
        stage_label: 'Assembly',
        working_area_id: 3,
        working_area_code: 'KIIC_AS1',
        working_area_name: 'KIIC Assembly 1st Floor',
        area_type: 'internal',
    },
    {
        stage_order: 4,
        stage_label: 'Customer',
        working_area_id: 4,
        working_area_code: 'CUS_MMKI',
        working_area_name: 'PT. MMKI',
        area_type: 'external',
    },
];

describe('Q-Gate Chain Calculation Engine', () => {
    it('computes exact Detection Rate, True Origin Rate, Escape Rate, RTY, Final Scrap & Customer PPM for Painted 4-stage chain', () => {
        const result = computeQGateChainMetrics({
            stages: PAINTED_STAGES,
            lines: [
                // Stage 1 Injection: 950 OK, 50 NG, 20 Repair -> checked=1000, passed=970, FPY=0.95
                {
                    working_area_id: 1,
                    working_area_name: 'KIIC Injection Floor',
                    area_type: 'internal',
                    qgate_id: 11,
                    qgate_name: 'QGate INJ',
                    is_first_pass: true,
                    total_ok: 950,
                    total_ng: 50,
                    total_instant_repair: 20,
                },
                // Stage 2 Painting: 920 OK, 30 NG, 10 Repair -> checked=950, passed=930, FPY=920/950
                {
                    working_area_id: 2,
                    working_area_name: 'KIIC Painting and Buffing Floor',
                    area_type: 'internal',
                    qgate_id: 12,
                    qgate_name: 'QGate PNT',
                    is_first_pass: true,
                    total_ok: 920,
                    total_ng: 30,
                    total_instant_repair: 10,
                },
                // Stage 3 Assembly: 900 OK, 20 NG, 0 Repair -> checked=920, passed=900, FPY=900/920
                {
                    working_area_id: 3,
                    working_area_name: 'KIIC Assembly 1st Floor',
                    area_type: 'internal',
                    qgate_id: 13,
                    qgate_name: 'QGate AS1',
                    is_first_pass: true,
                    total_ok: 900,
                    total_ng: 20,
                    total_instant_repair: 0,
                },
            ],
            defects: [
                // 50 NG detected on-site at Injection
                {
                    detection_area_id: 1,
                    detection_area_name: 'KIIC Injection Floor',
                    detection_area_type: 'internal',
                    origin_area_id: 1,
                    origin_area_name: 'KIIC Injection Floor',
                    ng_qty: 50,
                    repair_ok_qty: 20,
                    disposition: 'REWORK',
                },
                // 10 NG from Injection ESCAPED to Painting
                {
                    detection_area_id: 2,
                    detection_area_name: 'KIIC Painting and Buffing Floor',
                    detection_area_type: 'internal',
                    origin_area_id: 1,
                    origin_area_name: 'KIIC Injection Floor',
                    ng_qty: 10,
                    repair_ok_qty: 0,
                    disposition: 'SCRAP',
                },
                // 20 NG detected on-site at Painting
                {
                    detection_area_id: 2,
                    detection_area_name: 'KIIC Painting and Buffing Floor',
                    detection_area_type: 'internal',
                    origin_area_id: 2,
                    origin_area_name: 'KIIC Painting and Buffing Floor',
                    ng_qty: 20,
                    repair_ok_qty: 10,
                    disposition: 'REWORK',
                },
                // 5 NG from Injection ESCAPED to Assembly
                {
                    detection_area_id: 3,
                    detection_area_name: 'KIIC Assembly 1st Floor',
                    detection_area_type: 'internal',
                    origin_area_id: 1,
                    origin_area_name: 'KIIC Injection Floor',
                    ng_qty: 5,
                    repair_ok_qty: 0,
                    disposition: 'SCRAP',
                },
                // 15 NG detected on-site at Assembly
                {
                    detection_area_id: 3,
                    detection_area_name: 'KIIC Assembly 1st Floor',
                    detection_area_type: 'internal',
                    origin_area_id: 3,
                    origin_area_name: 'KIIC Assembly 1st Floor',
                    ng_qty: 15,
                    repair_ok_qty: 0,
                    disposition: 'SORTING',
                },
                // 5 NG from Painting ESCAPED to Customer
                {
                    detection_area_id: 4,
                    detection_area_name: 'PT. MMKI',
                    detection_area_type: 'external',
                    origin_area_id: 2,
                    origin_area_name: 'KIIC Painting and Buffing Floor',
                    ng_qty: 5,
                    repair_ok_qty: 0,
                    disposition: 'UNSPECIFIED',
                },
            ],
            scrap_reports_qty: 10,
            delivery_qty: 10_000,
            delivery_claim_qty: 5,
        });

        // 1. RTY = (950/1000) * (920/950) * (900/920) = 900/1000 = 0.90 exact!
        expect(result.kpis.active_stages_count).toBe(3);
        expect(result.kpis.rty_pct).toBe(90);
        expect(result.kpis.end_to_end_first_pass_ng_rate).toBe(10);

        // 2. Injection: Detection = 5.00%, True Origin = 65/1000 = 6.50%, Escape = 15/970 = 1.55%
        const injStage = result.stages.find((s) => s.stage_order === 1)!;
        expect(injStage.detection_ng_rate).toBe(5);
        expect(injStage.true_origin_ng).toBe(65);
        expect(injStage.escaped_ng).toBe(15);
        expect(injStage.true_origin_rate).toBe(6.5);
        expect(injStage.escape_rate).toBe(1.55);

        // 3. Painting: Detection = 30/950 = 3.16%, True Origin = 25/950 = 2.63%, Escape = 5/930 = 0.54%
        const pntStage = result.stages.find((s) => s.stage_order === 2)!;
        expect(pntStage.detection_ng_rate).toBe(3.16);
        expect(pntStage.true_origin_ng).toBe(25);
        expect(pntStage.escaped_ng).toBe(5);
        expect(pntStage.true_origin_rate).toBe(2.63);
        expect(pntStage.escape_rate).toBe(0.54);

        // 4. Final Scrap NG Rate: scrap_reports(10) + defect_scrap(10+5=15) + claim(5) = 30 / 1000 = 3.00%
        expect(result.kpis.scrap_reports_qty).toBe(10);
        expect(result.kpis.defect_scrap_qty).toBe(15);
        expect(result.kpis.customer_claim_qty).toBe(5);
        expect(result.kpis.total_final_scrap_qty).toBe(30);
        expect(result.kpis.final_scrap_ng_rate).toBe(3);

        // 5. Customer PPM = 5 / 10,000 * 1,000,000 = 500 PPM
        expect(result.kpis.customer_ppm).toBe(500);

        // 6. Total Escape = 10 + 5 + 5 = 20 pcs
        expect(result.kpis.total_escape_qty).toBe(20);

        // 7. Cross-Tab checks
        const injRow = result.cross_tab.rows.find((r) => r.origin_area_id === 1)!;
        const injToPntCell = injRow.cells.find((c) => c.detection_area_id === 2)!;
        expect(injToPntCell.qty).toBe(10);
        expect(injToPntCell.cell_type).toBe('escape');
    });

    it('skips inactive stages (e.g. Painting for Non-Painted parts) cleanly without distorting RTY', () => {
        const result = computeQGateChainMetrics({
            stages: PAINTED_STAGES,
            lines: [
                // Injection: 980 OK, 20 NG -> FPY = 0.98
                {
                    working_area_id: 1,
                    working_area_name: 'KIIC Injection Floor',
                    area_type: 'internal',
                    qgate_id: 11,
                    qgate_name: 'QGate INJ',
                    is_first_pass: true,
                    total_ok: 980,
                    total_ng: 20,
                    total_instant_repair: 0,
                },
                // Painting skipped (0 rows)!
                // Assembly: 960 OK, 40 NG -> FPY = 0.96
                {
                    working_area_id: 3,
                    working_area_name: 'KIIC Assembly 1st Floor',
                    area_type: 'internal',
                    qgate_id: 13,
                    qgate_name: 'QGate AS1',
                    is_first_pass: true,
                    total_ok: 960,
                    total_ng: 40,
                    total_instant_repair: 0,
                },
            ],
            defects: [],
            scrap_reports_qty: 0,
            delivery_qty: 0,
            delivery_claim_qty: 0,
        });

        const pntStage = result.stages.find((s) => s.stage_order === 2)!;
        expect(pntStage.is_active_stage).toBe(false);
        expect(pntStage.fpy).toBeNull();
        expect(pntStage.detection_ng_rate).toBeNull();

        // RTY = 0.98 * 0.96 = 0.9408 -> 94.08%; E2E NG = 5.92%
        expect(result.kpis.active_stages_count).toBe(2);
        expect(result.kpis.rty_pct).toBe(94.08);
        expect(result.kpis.end_to_end_first_pass_ng_rate).toBe(5.92);
        expect(result.kpis.customer_ppm).toBeNull();
    });

    it('prevents rework double-counting in RTY and Final Scrap NG Rate', () => {
        const result = computeQGateChainMetrics({
            stages: PAINTED_STAGES.slice(0, 1),
            lines: [
                // First-pass inspection: 90 OK, 10 NG (all 10 reworked)
                {
                    working_area_id: 1,
                    working_area_name: 'KIIC Injection Floor',
                    area_type: 'internal',
                    qgate_id: 11,
                    qgate_name: 'QGate INJ',
                    is_first_pass: true,
                    total_ok: 90,
                    total_ng: 10,
                    total_instant_repair: 10,
                },
                // Re-check pass (is_first_pass: false): 10 OK, 0 NG -> must NOT dilute FPY!
                {
                    working_area_id: 1,
                    working_area_name: 'KIIC Injection Floor',
                    area_type: 'internal',
                    qgate_id: 11,
                    qgate_name: 'QGate INJ',
                    is_first_pass: false,
                    total_ok: 10,
                    total_ng: 0,
                    total_instant_repair: 0,
                },
            ],
            defects: [
                {
                    detection_area_id: 1,
                    detection_area_name: 'KIIC Injection Floor',
                    detection_area_type: 'internal',
                    origin_area_id: 1,
                    origin_area_name: 'KIIC Injection Floor',
                    ng_qty: 10,
                    repair_ok_qty: 10,
                    disposition: 'REWORK',
                },
            ],
            scrap_reports_qty: 3,
            delivery_qty: 500,
            delivery_claim_qty: 1,
        });

        // FPY strictly uses first_pass only -> 90/100 = 90%, E2E NG = 10%
        expect(result.kpis.rty_pct).toBe(90);
        expect(result.kpis.end_to_end_first_pass_ng_rate).toBe(10);
        // Final Scrap strictly excludes REWORK defects -> 3 (scrap report) + 0 + 1 (claim) = 4
        expect(result.kpis.defect_scrap_qty).toBe(0);
        expect(result.kpis.total_final_scrap_qty).toBe(4);
    });

    it('handles zero division safely and separates legacy unmapped NG transparently', () => {
        expect(calcPct(5, 0)).toBeNull();
        expect(calcPpm(5, 0)).toBeNull();

        const withLegacy = computeQGateChainMetrics({
            stages: PAINTED_STAGES.slice(0, 2),
            lines: [],
            defects: [
                {
                    detection_area_id: 2,
                    detection_area_name: 'KIIC Painting and Buffing Floor',
                    detection_area_type: 'internal',
                    origin_area_id: null,
                    origin_area_name: '',
                    ng_qty: 12,
                    repair_ok_qty: 0,
                    disposition: 'UNSPECIFIED',
                },
            ],
            scrap_reports_qty: 0,
            delivery_qty: 0,
            delivery_claim_qty: 0,
            include_legacy: true,
        });

        expect(withLegacy.kpis.rty).toBeNull();
        expect(withLegacy.kpis.final_scrap_ng_rate).toBeNull();
        expect(withLegacy.kpis.legacy_unmapped_ng_qty).toBe(12);
        expect(withLegacy.cross_tab.rows.some((r) => r.is_legacy && r.total_ng === 12)).toBe(true);

        const withoutLegacy = computeQGateChainMetrics({
            stages: PAINTED_STAGES.slice(0, 2),
            lines: [],
            defects: [
                {
                    detection_area_id: 2,
                    detection_area_name: 'KIIC Painting and Buffing Floor',
                    detection_area_type: 'internal',
                    origin_area_id: null,
                    origin_area_name: '',
                    ng_qty: 12,
                    repair_ok_qty: 0,
                    disposition: 'UNSPECIFIED',
                },
            ],
            scrap_reports_qty: 0,
            delivery_qty: 0,
            delivery_claim_qty: 0,
            include_legacy: false,
        });
        expect(withoutLegacy.kpis.legacy_unmapped_ng_qty).toBe(12);
        expect(withoutLegacy.cross_tab.rows.some((r) => r.is_legacy)).toBe(false);
    });
});
