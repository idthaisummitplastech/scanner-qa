-- 022_scrap_reports.up.sql
-- Menu Laporan Scrap: pencatatan qty scrap berdasarkan Part Number master, tanggal, dan nama pembuat laporan.
-- Operator: dapat mengakses menu untuk input Laporan Scrap saja (tanggal terkunci otomatis hari ini, tanpa akses riwayat).
-- Selain Operator: memiliki kontrol granular CRUD + Export (Create, Read, Update/Edit, Delete, Export).

CREATE TABLE IF NOT EXISTS scrap_reports (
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
);

CREATE INDEX IF NOT EXISTS scrap_reports_date_idx
  ON scrap_reports(report_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS scrap_reports_plant_date_idx
  ON scrap_reports(plant, report_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS scrap_reports_part_number_ci_idx
  ON scrap_reports(lower(part_number));

INSERT INTO permissions (key, label, permission_group) VALUES
  ('scrap.create', 'Menginput Laporan Scrap baru (Operator: tanggal otomatis hari ini)', 'scrap'),
  ('scrap.view', 'Melihat riwayat & ringkasan Laporan Scrap (selain Operator)', 'scrap'),
  ('scrap.edit', 'Mengubah data & tanggal Laporan Scrap (selain Operator)', 'scrap'),
  ('scrap.delete', 'Menghapus Laporan Scrap (selain Operator)', 'scrap'),
  ('scrap.export', 'Mengekspor riwayat Laporan Scrap ke Excel (selain Operator)', 'scrap')
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    permission_group = EXCLUDED.permission_group;

INSERT INTO menu_registry (key, label, parent_key, route, sort_order, required_permission, is_active, is_available) VALUES
  ('scrap.module', 'Laporan Scrap', NULL, '/scrap', 69, 'scrap.view', true, true)
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    route = EXCLUDED.route,
    sort_order = EXCLUDED.sort_order,
    required_permission = EXCLUDED.required_permission,
    is_active = true,
    is_available = true;

-- Semua role aktif (termasuk Operator) boleh menginput Laporan Scrap dan membuka menu Laporan Scrap
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key = 'scrap.create'
WHERE r.is_active = true
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, 'scrap.module'
FROM roles r
WHERE r.is_active = true
ON CONFLICT DO NOTHING;

-- Riwayat, edit, hapus & ekspor Excel hanya diberikan ke role selain Operator
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN ('scrap.view', 'scrap.edit', 'scrap.delete', 'scrap.export')
WHERE NOT r.workstation_bound
  AND lower(r.name) NOT LIKE '%operator%'
ON CONFLICT DO NOTHING;
