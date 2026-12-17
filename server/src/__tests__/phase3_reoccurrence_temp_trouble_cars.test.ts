import { describe, it, expect } from 'vitest';
import type { AccessUser } from '../access/repository';
import { isNonOperatorActor } from '../irq/reoccurrence';
import { sanitizeTemplateSchema, hasSafeDocSignature } from '../routes/cars';

function makeActor(overrides: Partial<AccessUser>): AccessUser {
    return {
        id: 1,
        username: 'user',
        email: 'user@qgate.local',
        name: 'Test User',
        role: 'Operator',
        role_id: 2,
        role_name: 'Operator',
        employee_id: 'OP-01',
        plant: 'KIIC',
        assigned_computer_code: 'PC-LINE-01',
        is_active: true,
        mfa_enabled: false,
        must_change_password: false,
        workstation_bound: true,
        requires_employee_id: true,
        permissions: ['inspection.create', 'inspection.view_own'],
        menus: [],
        area_scopes: [],
        ...overrides,
    };
}

describe('Phase 3 Quality Workflows — Role Guards, CARS Template Schema & Document Magic Bytes', () => {
    describe('isNonOperatorActor role boundary (4 core roles)', () => {
        it('blocks Operator role and workstation-bound roles', () => {
            const op = makeActor({ role_name: 'Operator', role: 'Operator', workstation_bound: true });
            const opMigrasi = makeActor({ role_name: 'Operator Migrasi', role: 'Operator Migrasi', workstation_bound: false });
            expect(isNonOperatorActor(op)).toBe(false);
            expect(isNonOperatorActor(opMigrasi)).toBe(false);
            expect(isNonOperatorActor(undefined)).toBe(false);
        });

        it('allows Admin QC, Supervisor, and Super Admin', () => {
            const adminQc = makeActor({
                role_name: 'Admin QC',
                role: 'Admin QC',
                workstation_bound: false,
                permissions: ['inspection.view_all', 'reoccurrence.view', 'cars.view'],
            });
            const supervisor = makeActor({
                role_name: 'Supervisor',
                role: 'Supervisor',
                workstation_bound: false,
                permissions: ['inspection.view_all', 'inspection.approve_edit', 'reoccurrence.view', 'cars.view'],
            });
            const superAdmin = makeActor({
                role_name: 'Super Admin',
                role: 'Super Admin',
                workstation_bound: false,
                permissions: ['*'],
            });
            expect(isNonOperatorActor(adminQc)).toBe(true);
            expect(isNonOperatorActor(supervisor)).toBe(true);
            expect(isNonOperatorActor(superAdmin)).toBe(true);
        });
    });

    describe('sanitizeTemplateSchema for Drag & Drop CARS/Shorting Builder', () => {
        it('normalizes valid drag-and-drop field definitions and falls back unknown types to text', () => {
            const schema = sanitizeTemplateSchema([
                { id: 'sec header', type: 'section', label: '1. Identitas CARS' },
                { id: 'lot_no', type: 'text', label: 'Nomor Lot', required: true, placeholder: 'LOT-001' },
                { id: 'action_opts', type: 'checkbox_group', label: 'Aksi', options: ['Sortir', 'Rework', ''] },
                { id: 'sorting_tbl', type: 'table', label: 'Tabel Sortir', columns: ['Lot', 'OK', 'NG'] },
                { id: 'bad_type', type: 'script_injection', label: 'Fallback' },
            ]);
            expect(schema).toHaveLength(5);
            expect(schema[0].id).toBe('sec_header');
            expect(schema[0].type).toBe('section');
            expect(schema[1].required).toBe(true);
            expect(schema[2].options).toEqual(['Sortir', 'Rework']);
            expect(schema[3].columns).toEqual(['Lot', 'OK', 'NG']);
            expect(schema[4].type).toBe('text');
        });

        it('rejects empty arrays or non-arrays', () => {
            expect(() => sanitizeTemplateSchema([])).toThrow(/minimal harus memiliki 1 elemen/i);
            expect(() => sanitizeTemplateSchema('not-an-array')).toThrow(/daftar \(array\)/i);
        });
    });

    describe('hasSafeDocSignature for CARS Answer & Investigation Report uploads', () => {
        it('accepts valid PDF, OOXML (.xlsx/.docx), OLE2 (.xls/.doc), PNG, JPEG, WebP, and CSV', () => {
            expect(hasSafeDocSignature(Buffer.from('%PDF-1.7\n...'), '.pdf')).toBe(true);
            expect(hasSafeDocSignature(Buffer.from([0x50, 0x4b, 0x03, 0x04]), '.xlsx')).toBe(true);
            expect(hasSafeDocSignature(Buffer.from([0x50, 0x4b, 0x03, 0x04]), '.docx')).toBe(true);
            expect(hasSafeDocSignature(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), '.xls')).toBe(true);
            expect(hasSafeDocSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47]), '.png')).toBe(true);
            expect(hasSafeDocSignature(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), '.jpg')).toBe(true);
            expect(hasSafeDocSignature(Buffer.from('RIFF1234WEBP'), '.webp')).toBe(true);
            expect(hasSafeDocSignature(Buffer.from('col1,col2\n1,2'), '.csv')).toBe(true);
        });

        it('rejects spoofed executables or mismatched extensions', () => {
            const exeHeader = Buffer.from([0x4d, 0x5a, 0x90, 0x00]); // MZ Windows executable
            expect(hasSafeDocSignature(exeHeader, '.pdf')).toBe(false);
            expect(hasSafeDocSignature(exeHeader, '.xlsx')).toBe(false);
            expect(hasSafeDocSignature(exeHeader, '.png')).toBe(false);
            expect(hasSafeDocSignature(Buffer.from('%PDF-1.7'), '.xlsx')).toBe(false);
            expect(hasSafeDocSignature(Buffer.from('%PDF-1.7'), '.exe')).toBe(false);
        });
    });
});
