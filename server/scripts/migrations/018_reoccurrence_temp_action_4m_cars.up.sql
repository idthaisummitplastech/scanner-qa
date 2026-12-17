-- 018_reoccurrence_temp_action_4m_cars.up.sql
-- Phase 3: Re-Occurrence Tracking & Alerts, Standalone Temporary Action (non-Operator),
-- Extended Trouble Investigation (Operator/Inspector Evaluation, Kind of Problem, 4M Analysis,
-- Auto-Targets +24H/+3D, Yokotenkai, Document Review, Effectiveness), and CARS / Shorting Reports
-- with Drag-and-Drop Template Builder & Document Uploads.

-- 1. Standalone Temporary Action (strictly separate from Operator's original inspection records)
CREATE TABLE IF NOT EXISTS inspection_temporary_actions (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES inspection_batches(id) ON DELETE CASCADE,
  plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC', 'CUSTOMER')),
  working_area_id INTEGER REFERENCES inspection_working_areas(id) ON DELETE SET NULL,
  working_area_name_snapshot VARCHAR(160) NOT NULL DEFAULT '',
  part_variant_id INTEGER REFERENCES part_variants(id) ON DELETE SET NULL,
  part_number VARCHAR(120) NOT NULL DEFAULT '',
  part_name VARCHAR(240) NOT NULL DEFAULT '',
  model VARCHAR(120) NOT NULL DEFAULT '',
  total_ok INTEGER NOT NULL DEFAULT 0 CHECK (total_ok >= 0),
  total_ng INTEGER NOT NULL DEFAULT 0 CHECK (total_ng >= 0),
  total_repair_ok INTEGER NOT NULL DEFAULT 0 CHECK (total_repair_ok >= 0),
  remark TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by_name VARCHAR(160) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inspection_temp_actions_batch_idx
  ON inspection_temporary_actions(batch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inspection_temp_actions_plant_date_idx
  ON inspection_temporary_actions(plant, created_at DESC);

CREATE TABLE IF NOT EXISTS inspection_temporary_action_photos (
  id SERIAL PRIMARY KEY,
  temp_action_id INTEGER NOT NULL REFERENCES inspection_temporary_actions(id) ON DELETE CASCADE,
  photo_order SMALLINT NOT NULL CHECK (photo_order BETWEEN 1 AND 3),
  original_name VARCHAR(255) NOT NULL DEFAULT '',
  mime_type VARCHAR(80) NOT NULL DEFAULT 'image/jpeg',
  file_size INTEGER NOT NULL DEFAULT 0 CHECK (file_size >= 0 AND file_size <= 1048576),
  storage_path TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (temp_action_id, photo_order)
);

-- 2. Extended Trouble Registration investigation, 4M Analysis, auto-target schedule & effectiveness
ALTER TABLE trouble_registrations
  ADD COLUMN IF NOT EXISTS occurance_place VARCHAR(240) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS occurance_process VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS production_date DATE,
  ADD COLUMN IF NOT EXISTS production_shift VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS prod_operator_name VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS prod_operator_position VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS finding_inspector_name VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS finding_inspector_soy VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS outflow_inspector_name VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS outflow_inspector_soy VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS repeated_claim_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS repeated_problem_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS kind_of_problem TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS kind_of_problem_etc TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS four_m_factors TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS four_m_etc TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS containment_target_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS containment_actual_date DATE,
  ADD COLUMN IF NOT EXISTS cars_return_target_date DATE,
  ADD COLUMN IF NOT EXISTS cars_return_actual_date DATE,
  ADD COLUMN IF NOT EXISTS cm_adoption_target_date DATE,
  ADD COLUMN IF NOT EXISTS cm_adoption_actual_date DATE,
  ADD COLUMN IF NOT EXISTS lesson_learned_target_date DATE,
  ADD COLUMN IF NOT EXISTS lesson_learned_actual_date DATE,
  ADD COLUMN IF NOT EXISTS yokotenkai_notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS doc_updates TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS doc_updates_other TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS effectiveness_checks TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS effectiveness_notes TEXT NOT NULL DEFAULT '';

-- Backfill auto-targets and occurance defaults for existing Trouble Registration records
UPDATE trouble_registrations t
SET occurance_place = CASE
      WHEN COALESCE(btrim(t.occurance_place), '') = '' THEN
        TRIM(BOTH ' · ' FROM CONCAT_WS(' · ', NULLIF(b.qgate_name_snapshot, ''), NULLIF(b.working_area_name_snapshot, '')))
      ELSE t.occurance_place
    END,
    occurance_process = CASE
      WHEN COALESCE(btrim(t.occurance_process), '') = '' THEN
        COALESCE((SELECT l.method_name_snapshot FROM inspection_lines l WHERE l.batch_id = b.id ORDER BY l.id ASC LIMIT 1), '')
      ELSE t.occurance_process
    END,
    production_date = COALESCE(t.production_date, b.working_date),
    production_shift = CASE WHEN COALESCE(btrim(t.production_shift), '') = '' THEN COALESCE(b.shift_name_snapshot, '') ELSE t.production_shift END,
    containment_target_at = COALESCE(t.containment_target_at, COALESCE(b.client_submitted_at, b.created_at) + INTERVAL '24 hours'),
    cars_return_target_date = COALESCE(t.cars_return_target_date, ((COALESCE(b.client_submitted_at, b.created_at) AT TIME ZONE 'Asia/Jakarta')::date + 3)),
    cm_adoption_target_date = COALESCE(t.cm_adoption_target_date, ((COALESCE(b.client_submitted_at, b.created_at) AT TIME ZONE 'Asia/Jakarta')::date + 3))
FROM inspection_batches b
WHERE b.id = t.batch_id;

-- 3. CARS & Shorting Reports module (Drag-and-Drop Templates, Submissions, Attachments)
CREATE TABLE IF NOT EXISTS cars_templates (
  id SERIAL PRIMARY KEY,
  template_type VARCHAR(30) NOT NULL CHECK (template_type IN ('release_cars', 'shorting_report')),
  name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  schema_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cars_templates_type_idx
  ON cars_templates(template_type, is_active, updated_at DESC);

CREATE TABLE IF NOT EXISTS cars_reports (
  id SERIAL PRIMARY KEY,
  report_number VARCHAR(40) NOT NULL UNIQUE,
  report_type VARCHAR(30) NOT NULL CHECK (report_type IN ('release_cars', 'shorting_report')),
  template_id INTEGER REFERENCES cars_templates(id) ON DELETE SET NULL,
  template_name_snapshot VARCHAR(160) NOT NULL DEFAULT '',
  template_schema_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  trouble_id INTEGER REFERENCES trouble_registrations(id) ON DELETE SET NULL,
  plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC', 'CUSTOMER')),
  title VARCHAR(200) NOT NULL DEFAULT '',
  part_number VARCHAR(120) NOT NULL DEFAULT '',
  part_name VARCHAR(240) NOT NULL DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'submitted', 'closed')),
  values_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by_name VARCHAR(160) NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cars_reports_type_plant_idx
  ON cars_reports(report_type, plant, created_at DESC);
CREATE INDEX IF NOT EXISTS cars_reports_trouble_idx
  ON cars_reports(trouble_id) WHERE trouble_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS cars_report_attachments (
  id SERIAL PRIMARY KEY,
  report_id INTEGER REFERENCES cars_reports(id) ON DELETE CASCADE,
  trouble_id INTEGER REFERENCES trouble_registrations(id) ON DELETE SET NULL,
  category VARCHAR(40) NOT NULL CHECK (category IN ('cars_answer', 'investigation_report')),
  plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC', 'CUSTOMER')),
  title VARCHAR(200) NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
  file_size INTEGER NOT NULL DEFAULT 0 CHECK (file_size >= 0 AND file_size <= 10485760),
  storage_path TEXT NOT NULL,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  uploaded_by_name VARCHAR(160) NOT NULL DEFAULT '',
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cars_attachments_category_idx
  ON cars_report_attachments(category, plant, uploaded_at DESC);

-- 4. Permissions & Menu Registry (focused on 4 core roles: Admin QC, Supervisor, Super Admin; blocked for Operator)
INSERT INTO permissions (key, label, permission_group) VALUES
  ('reoccurrence.view', 'Melihat alert & dashboard Re-Occurrence Problem', 'inspection'),
  ('reoccurrence.export', 'Ekspor laporan Re-Occurrence Problem (Excel/CSV/PDF)', 'inspection'),
  ('inspection.temp_action', 'Mengisi Temporary Action terpisah di Riwayat Input', 'inspection'),
  ('cars.view', 'Melihat menu CARS, Shorting Reports & Upload Dokumen', 'trouble'),
  ('cars.manage', 'Membuat Release CARS, Shorting Reports & upload dokumen', 'trouble'),
  ('cars.template', 'Mendesain template Drag & Drop untuk CARS & Shorting Reports', 'trouble')
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    permission_group = EXCLUDED.permission_group;

INSERT INTO menu_registry (key, label, parent_key, route, sort_order, required_permission, is_active, is_available) VALUES
  ('reoccurrence.monitor', 'Re-Occurrence Problem', NULL, '/reoccurrence', 67, 'reoccurrence.view', true, true),
  ('cars.module', 'CARS & Shorting Reports', NULL, '/cars', 68, 'cars.view', true, true)
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    parent_key = EXCLUDED.parent_key,
    route = EXCLUDED.route,
    sort_order = EXCLUDED.sort_order,
    required_permission = EXCLUDED.required_permission,
    is_active = true,
    is_available = true;

-- Grant to Super Admin, Admin QC, and Supervisor (never Operator)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN (
  'reoccurrence.view', 'reoccurrence.export', 'inspection.temp_action',
  'cars.view', 'cars.manage', 'cars.template'
)
WHERE lower(r.name) IN ('super admin', 'admin qc', 'supervisor')
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, m.key
FROM roles r
JOIN menu_registry m ON m.key IN ('reoccurrence.monitor', 'cars.module')
WHERE lower(r.name) IN ('super admin', 'admin qc', 'supervisor')
ON CONFLICT DO NOTHING;
