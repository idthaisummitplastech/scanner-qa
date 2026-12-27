import fs from 'fs';
import path from 'path';
import type { Pool, PoolClient } from 'pg';

const DEFAULT_RELEASE_CARS_SCHEMA = [
    { id: 'f_issued_to', type: 'text', label: 'Ditujukan Kepada (Dept / Supplier)', required: true, placeholder: 'Contoh: Dept. Produksi / Supplier ABC' },
    { id: 'f_issue_date', type: 'date', label: 'Tanggal Terbit CARS', required: true },
    { id: 'f_due_date', type: 'date', label: 'Target Jawaban CARS (3 Hari)', required: true },
    { id: 'f_problem_desc', type: 'textarea', label: 'Deskripsi Masalah & Temuan NG', required: true, placeholder: 'Jelaskan kronologi & jumlah NG yang ditemukan...' },
    { id: 'f_lot_qty', type: 'number', label: 'Jumlah Lot / Suspect Qty', required: false },
    { id: 'f_containment', type: 'textarea', label: 'Tindakan Containment Awal (24 Jam)', required: true },
    { id: 'f_root_cause_req', type: 'checkbox_group', label: 'Analisis yang Diminta', options: ['5-Why Analysis', '4M Analysis', 'Fishbone Diagram', 'Sorting Result'] },
    { id: 'f_pic_issuer', type: 'signature', label: 'Disiapkan Oleh (PIC QA/QC)', required: true },
];

const DEFAULT_SHORTING_REPORT_SCHEMA = [
    { id: 's_date', type: 'date', label: 'Tanggal Pelaksanaan Sorting', required: true },
    { id: 's_location', type: 'text', label: 'Lokasi Sorting (Plant / Warehouse / Customer)', required: true },
    { id: 's_lot_no', type: 'text', label: 'Nomor Lot / Batch Produksi', required: true },
    { id: 's_total_check', type: 'number', label: 'Total Qty Diperiksa', required: true },
    { id: 's_total_ok', type: 'number', label: 'Total OK Hasil Sorting', required: true },
    { id: 's_total_ng', type: 'number', label: 'Total NG Ditemukan', required: true },
    { id: 's_ng_detail', type: 'table', label: 'Rincian Temuan Sorting', columns: ['Lot / Label', 'Jenis NG', 'Qty OK', 'Qty NG', 'Keterangan'] },
    { id: 's_pic_sort', type: 'signature', label: 'Penanggung Jawab Sorting', required: true },
];

let phase3Done = false;
let phase3Promise: Promise<void> | null = null;

/**
 * Idempotently guarantees Phase 3 tables, extended trouble_registrations columns,
 * permissions, menu_registry entries, default CARS/Shorting templates, and grants
 * for Admin QC, Supervisor, and Super Admin (never Operator).
 */
export async function ensurePhase3Bootstrap(
    database: Pick<Pool, 'query'> | PoolClient
): Promise<void> {
    if (phase3Done) return;
    if (!phase3Promise) {
        phase3Promise = runPhase3Bootstrap(database).finally(() => {
            phase3Promise = null;
        });
    }
    await phase3Promise;
}

export function resetPhase3BootstrapCache(): void {
    phase3Done = false;
}

async function runPhase3Bootstrap(database: Pick<Pool, 'query'> | PoolClient): Promise<void> {
    try {
        const reg = await database.query(
            `SELECT
                to_regclass(current_schema() || '.inspection_batches') AS batch_tbl,
                to_regclass(current_schema() || '.trouble_registrations') AS trouble_tbl,
                to_regclass(current_schema() || '.inspection_temporary_actions') AS temp_tbl,
                to_regclass(current_schema() || '.cars_templates') AS cars_tpl_tbl,
                to_regclass(current_schema() || '.menu_registry') AS menu_tbl,
                (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = current_schema()
                   AND table_name = 'trouble_registrations'
                   AND column_name = 'four_m_factors' LIMIT 1) AS has_4m`
        );
        const row = reg.rows[0] || {};
        if (!row.batch_tbl || !row.trouble_tbl) {
            return;
        }

        if (!row.temp_tbl || !row.cars_tpl_tbl || !row.has_4m) {
            const sqlPath = path.resolve(
                __dirname,
                '../../scripts/migrations/018_reoccurrence_temp_action_4m_cars.up.sql'
            );
            if (fs.existsSync(sqlPath)) {
                const sql = fs.readFileSync(sqlPath, 'utf8');
                await database.query(sql);
            }
        }

        // Seed starter Drag-and-Drop templates if none exist yet
        const tplCount = await database.query(
            'SELECT template_type, COUNT(*)::int AS cnt FROM cars_templates GROUP BY template_type'
        );
        const counts = new Map<string, number>();
        for (const r of tplCount.rows) {
            counts.set(String(r.template_type), Number(r.cnt || 0));
        }
        if ((counts.get('release_cars') || 0) === 0) {
            await database.query(
                `INSERT INTO cars_templates (template_type, name, description, schema_json, is_default, is_active)
                 VALUES ('release_cars', 'Template Standar Release CARS', 'Template default penerbitan Corrective Action Request Sheet (dapat diubah lewat Drag & Drop).', $1::jsonb, true, true)`,
                [JSON.stringify(DEFAULT_RELEASE_CARS_SCHEMA)]
            );
        }
        if ((counts.get('shorting_report') || 0) === 0) {
            await database.query(
                `INSERT INTO cars_templates (template_type, name, description, schema_json, is_default, is_active)
                 VALUES ('shorting_report', 'Template Standar Shorting Report', 'Template default laporan hasil penyortiran part suspect (dapat diubah lewat Drag & Drop).', $1::jsonb, true, true)`,
                [JSON.stringify(DEFAULT_SHORTING_REPORT_SCHEMA)]
            );
        }

        // Ensure menu_registry & grants for Super Admin, Admin QC, Supervisor
        if (row.menu_tbl) {
            await database.query(
                `INSERT INTO permissions (key, label, permission_group) VALUES
                  ('reoccurrence.view', 'Melihat alert & dashboard Re-Occurrence Problem', 'inspection'),
                  ('reoccurrence.export', 'Ekspor laporan Re-Occurrence Problem (Excel/CSV/PDF)', 'inspection'),
                  ('inspection.temp_action', 'Mengisi Temporary Action terpisah di Riwayat Input', 'inspection'),
                  ('cars.view', 'Melihat menu CARS, Shorting Reports & Upload Dokumen', 'trouble'),
                  ('cars.manage', 'Membuat Release CARS, Shorting Reports & upload dokumen', 'trouble'),
                  ('cars.template', 'Mendesain template Drag & Drop untuk CARS & Shorting Reports', 'trouble')
                 ON CONFLICT (key) DO UPDATE
                 SET label = EXCLUDED.label, permission_group = EXCLUDED.permission_group`
            );
            await database.query(
                `INSERT INTO menu_registry (key, label, parent_key, route, sort_order, required_permission, is_active, is_available) VALUES
                  ('reoccurrence.monitor', 'Re-Occurrence Problem', NULL, '/reoccurrence', 67, 'reoccurrence.view', true, true),
                  ('cars.module', 'CARS & Shorting Reports', NULL, '/cars', 68, 'cars.view', true, true)
                 ON CONFLICT (key) DO UPDATE
                 SET label = EXCLUDED.label, route = EXCLUDED.route, sort_order = EXCLUDED.sort_order,
                     required_permission = EXCLUDED.required_permission, is_active = true, is_available = true`
            );
            await database.query(
                `INSERT INTO role_permissions (role_id, permission_id)
                 SELECT r.id, p.id
                 FROM roles r
                 JOIN permissions p ON p.key IN (
                   'reoccurrence.view', 'reoccurrence.export', 'inspection.temp_action',
                   'cars.view', 'cars.manage', 'cars.template'
                 )
                 WHERE lower(r.name) IN ('super admin', 'admin qc', 'supervisor')
                 ON CONFLICT DO NOTHING`
            );
            await database.query(
                `INSERT INTO role_menus (role_id, menu_key)
                 SELECT r.id, m.key
                 FROM roles r
                 JOIN menu_registry m ON m.key IN ('reoccurrence.monitor', 'cars.module')
                 WHERE lower(r.name) IN ('super admin', 'admin qc', 'supervisor')
                 ON CONFLICT DO NOTHING`
            );

            // Migration 019/020 idempotent bootstrap: Form C replacement JSONB + Admin QC inspection.approve
            await database.query(`ALTER TABLE inspection_lines ADD COLUMN IF NOT EXISTS replacement JSONB`);
            await database.query(
                `CREATE INDEX IF NOT EXISTS inspection_lines_replacement_req_idx
                 ON inspection_lines(batch_id)
                 WHERE (replacement->>'requested') = 'true'`
            );
            await database.query(
                `INSERT INTO role_permissions (role_id, permission_id)
                 SELECT r.id, p.id
                 FROM roles r
                 JOIN permissions p ON p.key = 'inspection.approve'
                 WHERE lower(r.name) = 'admin qc' AND r.is_system = true
                 ON CONFLICT DO NOTHING`
            );

            // Migration 021 idempotent bootstrap: high-concurrency composite/partial indexes
            await database.query(
                `CREATE INDEX IF NOT EXISTS inspection_lines_part_number_batch_idx
                 ON inspection_lines(part_number, batch_id)`
            );
            await database.query(
                `CREATE INDEX IF NOT EXISTS inspection_batches_active_plant_date_idx
                 ON inspection_batches(plant, working_date DESC, id DESC)
                 WHERE status = 'active'`
            );
            await database.query(
                `CREATE INDEX IF NOT EXISTS inspection_edit_requests_batch_status_idx
                 ON inspection_edit_requests(batch_id, status)`
            );
            await database.query(
                `CREATE INDEX IF NOT EXISTS inspection_line_defects_ng_line_idx
                 ON inspection_line_defects(ng_type_id, line_id)`
            );

            // Migration 022 idempotent bootstrap: Laporan Scrap (semua role selain Operator)
            await database.query(
                `CREATE TABLE IF NOT EXISTS scrap_reports (
                   id SERIAL PRIMARY KEY,
                   plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC', 'CUSTOMER')),
                   report_date DATE NOT NULL DEFAULT CURRENT_DATE,
                   part_variant_id INTEGER REFERENCES part_variants(id) ON DELETE SET NULL,
                   part_number TEXT NOT NULL CHECK (length(btrim(part_number)) > 0),
                   part_name TEXT NOT NULL DEFAULT '',
                   model TEXT NOT NULL DEFAULT '',
                   product_type TEXT NOT NULL DEFAULT '',
                   customer TEXT NOT NULL DEFAULT '',
                   manufactured_by TEXT NOT NULL DEFAULT '',
                   check_area_code VARCHAR(50) NOT NULL DEFAULT '',
                   qty INTEGER NOT NULL CHECK (qty > 0),
                   notes TEXT NOT NULL DEFAULT '',
                   created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
                   created_by_name VARCHAR(150) NOT NULL DEFAULT '',
                   created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                   updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                 )`
            );
            await database.query(
                `CREATE INDEX IF NOT EXISTS scrap_reports_date_idx
                 ON scrap_reports(report_date DESC, id DESC)`
            );
            await database.query(
                `CREATE INDEX IF NOT EXISTS scrap_reports_plant_date_idx
                 ON scrap_reports(plant, report_date DESC, id DESC)`
            );
            await database.query(
                `CREATE INDEX IF NOT EXISTS scrap_reports_part_number_ci_idx
                 ON scrap_reports(lower(part_number))`
            );
            await database.query(
                `INSERT INTO permissions (key, label, permission_group) VALUES
                   ('scrap.create', 'Menginput Laporan Scrap baru (Operator: tanggal otomatis hari ini)', 'scrap'),
                   ('scrap.view', 'Melihat riwayat & ringkasan Laporan Scrap (selain Operator)', 'scrap'),
                   ('scrap.edit', 'Mengubah data & tanggal Laporan Scrap (selain Operator)', 'scrap'),
                   ('scrap.delete', 'Menghapus Laporan Scrap (selain Operator)', 'scrap'),
                   ('scrap.export', 'Mengekspor riwayat Laporan Scrap ke Excel (selain Operator)', 'scrap')
                 ON CONFLICT (key) DO UPDATE
                 SET label = EXCLUDED.label, permission_group = EXCLUDED.permission_group`
            );
            await database.query(
                `INSERT INTO menu_registry (key, label, parent_key, route, sort_order, required_permission, is_active, is_available) VALUES
                   ('scrap.module', 'Laporan Scrap', NULL, '/scrap', 69, 'scrap.view', true, true)
                 ON CONFLICT (key) DO UPDATE
                 SET label = EXCLUDED.label, route = EXCLUDED.route, sort_order = EXCLUDED.sort_order,
                     required_permission = EXCLUDED.required_permission, is_active = true, is_available = true`
            );
            await database.query(
                `INSERT INTO role_permissions (role_id, permission_id)
                 SELECT r.id, p.id
                 FROM roles r
                 JOIN permissions p ON p.key = 'scrap.create'
                 WHERE r.is_active = true
                 ON CONFLICT DO NOTHING`
            );
            await database.query(
                `INSERT INTO role_permissions (role_id, permission_id)
                 SELECT r.id, p.id
                 FROM roles r
                 JOIN permissions p ON p.key IN ('scrap.view', 'scrap.edit', 'scrap.delete', 'scrap.export')
                 WHERE NOT r.workstation_bound
                   AND lower(r.name) NOT LIKE '%operator%'
                 ON CONFLICT DO NOTHING`
            );
            await database.query(
                `INSERT INTO role_menus (role_id, menu_key)
                 SELECT r.id, 'scrap.module'
                 FROM roles r
                 WHERE r.is_active = true
                 ON CONFLICT DO NOTHING`
            );

            // Migration 023 idempotent bootstrap: Q-Gate Chain Foundation
            const chainSqlPath = path.resolve(
                __dirname,
                '../../scripts/migrations/023_qgate_chain_foundation.up.sql'
            );
            if (fs.existsSync(chainSqlPath)) {
                const chainSql = fs.readFileSync(chainSqlPath, 'utf8');
                await database.query(chainSql);
            }
        }

        phase3Done = true;
    } catch (err) {
        console.warn('[phase3Bootstrap] Skipping automatic Phase 3 bootstrap:', err instanceof Error ? err.message : err);
    }
}
