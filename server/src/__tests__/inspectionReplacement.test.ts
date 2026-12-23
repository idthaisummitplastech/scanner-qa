import { describe, expect, it } from 'vitest';
import { MAX_REPLACEMENT_DOCUMENTS, parseReplacement } from '../irq/validation';
import { uploadReplacementDocuments } from '../irq/inspections';

describe('Bagian C (Permintaan Part Pengganti)', () => {
    it('requests irreparable parts even without types, defaults qty to totalNg, and ignores client approval fields', () => {
        expect(
            parseReplacement(
                {
                    decision: 'irreparable',
                    requested: false,
                    part_id: 99,
                    approval_status: 'approved',
                    approved_by_name: 'Spoofed',
                },
                true,
                2,
                1
            )
        ).toEqual({ decision: 'irreparable', requested: true, qty: 2, types: [] });
    });

    it('allows replacement even when Repair OK equals Total NG (e.g. NG 10, Repair OK 10)', () => {
        expect(parseReplacement({ decision: 'yes', qty: 10, types: ['Scratch'] }, true, 10, 10)).toEqual({
            decision: 'yes',
            requested: true,
            qty: 10,
            types: ['Scratch'],
        });
    });

    it('allows replacement qty greater than Total NG (e.g. NG 10, dikirim 12)', () => {
        expect(parseReplacement({ decision: 'yes', qty: 12, types: ['Crack'] }, true, 10, 10)).toEqual({
            decision: 'yes',
            requested: true,
            qty: 12,
            types: ['Crack'],
        });
    });

    it('normalizes multiple types on the inspection line', () => {
        expect(parseReplacement({ decision: 'yes', qty: 3, types: ['A ', '', 'A', 'B'] }, true, 1, 0)).toEqual({
            decision: 'yes',
            requested: true,
            qty: 3,
            types: ['A', 'B'],
        });
    });

    it('respects a negative decision with qty 0', () => {
        expect(parseReplacement({ decision: 'no', requested: true, qty: 5 }, true, 1, 0)).toEqual({
            decision: 'no',
            requested: false,
            qty: 0,
            types: [],
        });
    });

    it('rejects unauthorized requests, zero NG, and non-positive qty', () => {
        const request = { decision: 'yes' };
        expect(parseReplacement(request, false, 1, 0)).toBeUndefined();
        expect(parseReplacement(request, true, 0, 0)).toBeUndefined();
        expect(parseReplacement({ decision: 'yes', qty: 0 }, true, 5, 0)).toBeUndefined();
        expect(parseReplacement({ decision: 'yes', qty: -2 }, true, 5, 0)).toBeUndefined();
    });

    it('rejects invalid types and decisions', () => {
        for (const types of ['A', [1], ['A'.repeat(101)], Array(101).fill('A')]) {
            expect(parseReplacement({ decision: 'yes', types }, true, 1, 0)).toBeUndefined();
        }
        expect(parseReplacement({ decision: 'maybe' }, true, 1, 0)).toBeUndefined();
    });

    it('accepts and normalizes Spesifik Part NG (subpart_id and specific_ng_part) in Bagian C', () => {
        expect(
            parseReplacement(
                {
                    decision: 'yes',
                    qty: 4,
                    subpart_id: 12,
                    specific_ng_part: '  Inner   Lens LH  ',
                    types: ['Scratch'],
                },
                true,
                3,
                0
            )
        ).toEqual({
            decision: 'yes',
            requested: true,
            qty: 4,
            subpart_id: 12,
            specific_ng_part: 'Inner Lens LH',
            types: ['Scratch'],
        });

        // Custom text without master subpart_id
        expect(
            parseReplacement(
                {
                    decision: 'irreparable',
                    qty: 2,
                    specific_ng_part: 'Bracket Kiri',
                },
                true,
                2,
                0
            )
        ).toEqual({
            decision: 'irreparable',
            requested: true,
            qty: 2,
            specific_ng_part: 'Bracket Kiri',
            types: [],
        });

        // Cleared when decision is "no"
        expect(
            parseReplacement(
                {
                    decision: 'no',
                    subpart_id: 12,
                    specific_ng_part: 'Inner Lens LH',
                },
                true,
                2,
                0
            )
        ).toEqual({
            decision: 'no',
            requested: false,
            qty: 0,
            types: [],
        });

        // Rejects overlong specific_ng_part (>150 chars) or invalid subpart_id
        expect(
            parseReplacement({ decision: 'yes', specific_ng_part: 'X'.repeat(151) }, true, 1, 0)
        ).toBeUndefined();
        expect(
            parseReplacement({ decision: 'yes', subpart_id: -5 }, true, 1, 0)
        ).toBeUndefined();
    });

    it('accepts per-defect replacement items distinguishing Part Utama vs Spesifik Part NG', () => {
        expect(
            parseReplacement(
                {
                    decision: 'yes',
                    items: [
                        { ng_type_name: 'Scratch', target: 'subpart', subpart_id: 7, specific_ng_part: 'Inner Lens', qty: 4 },
                        { ng_type_name: 'Crack', target: 'part', qty: 6 },
                    ],
                },
                true,
                8,
                8
            )
        ).toEqual({
            decision: 'yes',
            requested: true,
            qty: 10,
            specific_ng_part: 'Inner Lens',
            items: [
                { ng_type_name: 'Scratch', target: 'subpart', subpart_id: 7, specific_ng_part: 'Inner Lens', qty: 4 },
                { ng_type_name: 'Crack', target: 'part', qty: 6 },
            ],
            types: ['Scratch', 'Crack'],
        });

        // Invalid target rejected
        expect(
            parseReplacement(
                {
                    decision: 'yes',
                    items: [{ ng_type_name: 'Scratch', target: 'invalid', qty: 2 }],
                },
                true,
                2,
                0
            )
        ).toBeUndefined();
    });

    it('enforces max 5 Surat Jalan documents per replacement request', async () => {
        expect(MAX_REPLACEMENT_DOCUMENTS).toBe(5);
        const dummyActor = {
            id: 1,
            username: 'adminqc',
            email: 'qc@example.com',
            name: 'Admin QC',
            role: 'admin' as const,
            role_id: 2,
            role_name: 'Admin QC',
            workstation_bound: false,
            requires_employee_id: false,
            permissions: ['inspection.approve'],
            menus: [],
            landing_route: '/inspections',
        };
        const sixPdfs = Array.from({ length: 6 }, (_, i) => ({
            buffer: Buffer.from('%PDF-1.4\ntest'),
            originalname: `sj-${i + 1}.pdf`,
            mimetype: 'application/pdf',
            size: 14,
        }));
        await expect(uploadReplacementDocuments(dummyActor, 1, sixPdfs, {})).rejects.toThrow(/Maksimal 5/i);
    });
});
