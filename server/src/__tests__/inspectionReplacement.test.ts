import { describe, expect, it } from 'vitest';
import { parseReplacement } from '../irq/validation';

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
});
