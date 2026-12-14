-- 014_defect_photos_trouble_roles.up.sql
-- 1. Move Spesifik Part NG (subpart_id) & per-defect photos (max 3 per NG detail) onto inspection_line_defects
-- 2. Record client_submitted_at on inspection_batches for offline-first sync fidelity
-- 3. Create trouble_registrations table (checklist from Riwayat Input, Leader+ only)
-- 4. Seed Leader & GM system roles, Trouble Registration, Monitoring User Aktif, API Studio, and Panduan SOP menus

-- 1. Spesifik Part NG per detail NG
ALTER TABLE inspection_line_defects
  ADD COLUMN IF NOT EXISTS subpart_id INTEGER REFERENCES subparts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS subpart_name_snapshot TEXT NOT NULL DEFAULT '';

-- Backfill existing defects from parent line subpart where present
UPDATE inspection_line_defects d
SET subpart_id = l.subpart_id,
    subpart_name_snapshot = COALESCE(NULLIF(d.subpart_name_snapshot, ''), l.subpart_name_snapshot, '')
FROM inspection_lines l
WHERE d.line_id = l.id
  AND d.subpart_id IS NULL
  AND l.subpart_id IS NOT NULL;

-- Allow same NG type across different Spesifik Part NG on the same part line
ALTER TABLE inspection_line_defects
  DROP CONSTRAINT IF EXISTS inspection_line_defects_line_ng_uq;

CREATE UNIQUE INDEX IF NOT EXISTS inspection_line_defects_line_ng_sp_uq
  ON inspection_line_defects(line_id, ng_type_id, COALESCE(subpart_id, 0));

CREATE INDEX IF NOT EXISTS inspection_line_defects_subpart_idx
  ON inspection_line_defects(subpart_id)
  WHERE subpart_id IS NOT NULL;

-- 2. Per-NG-detail photos (max 3 photos per NG detail, while preserving line-level SME Check photos)
ALTER TABLE inspection_line_photos
  ADD COLUMN IF NOT EXISTS defect_id INTEGER REFERENCES inspection_line_defects(id) ON DELETE CASCADE;

ALTER TABLE inspection_line_photos
  DROP CONSTRAINT IF EXISTS inspection_line_photos_order_uq;

CREATE UNIQUE INDEX IF NOT EXISTS inspection_line_photos_line_order_uq
  ON inspection_line_photos(line_id, photo_order)
  WHERE defect_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS inspection_line_photos_defect_order_uq
  ON inspection_line_photos(defect_id, photo_order)
  WHERE defect_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS inspection_line_photos_defect_idx
  ON inspection_line_photos(defect_id)
  WHERE defect_id IS NOT NULL;

-- 3. Offline original timestamp fidelity on inspection_batches
ALTER TABLE inspection_batches
  ADD COLUMN IF NOT EXISTS client_submitted_at TIMESTAMPTZ;

-- 4. Trouble Registration table
CREATE TABLE IF NOT EXISTS trouble_registrations (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL UNIQUE REFERENCES inspection_batches(id) ON DELETE CASCADE,
  plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC', 'CUSTOMER')),
  status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'countermeasure', 'closed')),
  severity VARCHAR(20) NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  title VARCHAR(200) NOT NULL DEFAULT '',
  root_cause TEXT NOT NULL DEFAULT '',
  countermeasure TEXT NOT NULL DEFAULT '',
  pic_name VARCHAR(120) NOT NULL DEFAULT '',
  due_date DATE,
  registered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS trouble_registrations_plant_status_idx
  ON trouble_registrations(plant, status, registered_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS trouble_registrations_batch_idx
  ON trouble_registrations(batch_id);

-- 5. New permissions
INSERT INTO permissions (key, label, permission_group) VALUES
  ('trouble.view', 'Melihat daftar Trouble Registration', 'trouble'),
  ('trouble.manage', 'Menandai dan mengelola Trouble Registration', 'trouble'),
  ('trouble.export', 'Ekspor data Trouble Registration (Excel/CSV/PDF)', 'trouble'),
  ('session.monitor', 'Memantau user aktif Web & APK secara real-time', 'administration'),
  ('api.studio', 'Mengelola API Studio & API Key integrasi IT eksternal', 'administration'),
  ('sop.view', 'Membaca dan mengunduh SOP Pengguna', 'general')
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    permission_group = EXCLUDED.permission_group;

-- 6. New menus
INSERT INTO menu_registry (key, label, parent_key, route, sort_order, required_permission, is_active, is_available) VALUES
  ('trouble.registration', 'Trouble Registration', NULL, '/trouble-registration', 66, 'trouble.view', true, true),
  ('active.users', 'Monitoring User Aktif', NULL, '/active-users', 135, 'session.monitor', true, true),
  ('api.studio', 'API Studio (IT)', NULL, '/api-studio', 136, 'api.studio', true, true),
  ('sop.guide', 'Panduan & SOP', NULL, '/sop', 140, 'sop.view', true, true)
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    parent_key = EXCLUDED.parent_key,
    route = EXCLUDED.route,
    sort_order = EXCLUDED.sort_order,
    required_permission = EXCLUDED.required_permission,
    is_active = true,
    is_available = true;

-- 7. Seed Leader & GM system roles
INSERT INTO roles (name, description, is_system, is_active, workstation_bound, requires_employee_id)
VALUES
  ('Leader', 'Leader QC: input & pantau inspeksi serta mendaftarkan temuan ke Trouble Registration', true, true, false, false),
  ('GM', 'General Manager: akses ringkas khusus Dashboard Inspeksi & Analitik Kualitas', true, true, false, false)
ON CONFLICT (lower(name)) DO UPDATE
SET is_system = true,
    is_active = true,
    description = EXCLUDED.description,
    updated_at = now();

-- Leader permissions & menus
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN (
  'scanner.use', 'scan_logs.view_own',
  'inspection.create', 'inspection.view_all', 'inspection.edit_own',
  'inspection_dashboard.view',
  'trouble.view', 'trouble.manage', 'trouble.export',
  'sop.view'
)
WHERE lower(r.name) = 'leader'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, m.key
FROM roles r
JOIN menu_registry m ON m.key IN (
  'scanner', 'inspection.form', 'inspection.history',
  'trouble.registration', 'inspection.dashboard', 'sop.guide'
)
WHERE lower(r.name) = 'leader'
ON CONFLICT DO NOTHING;

-- GM permissions & menus (STRICTLY Dashboard Inspeksi only)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN ('inspection_dashboard.view', 'inspection_dashboard.export')
WHERE lower(r.name) = 'gm'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, m.key
FROM roles r
JOIN menu_registry m ON m.key IN ('inspection.dashboard')
WHERE lower(r.name) = 'gm'
ON CONFLICT DO NOTHING;

-- Grant Trouble Registration + SOP to Super Admin, Admin QC, Supervisor
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN ('trouble.view', 'trouble.manage', 'trouble.export', 'sop.view')
WHERE r.is_system = true AND lower(r.name) IN ('super admin', 'admin qc', 'supervisor')
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, m.key
FROM roles r
JOIN menu_registry m ON m.key IN ('trouble.registration', 'sop.guide')
WHERE r.is_system = true AND lower(r.name) IN ('super admin', 'admin qc', 'supervisor')
ON CONFLICT DO NOTHING;

-- Grant Super Admin exclusive monitoring & API Studio
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN ('session.monitor', 'api.studio')
WHERE r.is_system = true AND lower(r.name) = 'super admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, m.key
FROM roles r
JOIN menu_registry m ON m.key IN ('active.users', 'api.studio')
WHERE r.is_system = true AND lower(r.name) = 'super admin'
ON CONFLICT DO NOTHING;

-- Grant SOP access to Operator & Operator Migrasi (NO trouble permissions)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key = 'sop.view'
WHERE r.is_system = true AND lower(r.name) IN ('operator', 'operator migrasi')
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, 'sop.guide'
FROM roles r
WHERE r.is_system = true AND lower(r.name) IN ('operator', 'operator migrasi')
  AND EXISTS (SELECT 1 FROM menu_registry m WHERE m.key = 'sop.guide')
ON CONFLICT DO NOTHING;
