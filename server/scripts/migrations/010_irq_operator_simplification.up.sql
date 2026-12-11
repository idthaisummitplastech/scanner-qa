-- 010_irq_operator_simplification.up.sql

-- 1. Plant separation across masters, batches, imports, and audit logs
ALTER TABLE inspection_working_areas
  ADD COLUMN IF NOT EXISTS site_plant VARCHAR(20) NOT NULL DEFAULT 'KIIC'
  CHECK (site_plant IN ('KIIC', 'GIIC'));

UPDATE inspection_working_areas
SET site_plant = 'GIIC'
WHERE upper(plant) = 'GIIC' AND site_plant <> 'GIIC';

ALTER TABLE part_variants
  ADD COLUMN IF NOT EXISTS plant VARCHAR(20) NOT NULL DEFAULT 'KIIC'
  CHECK (plant IN ('KIIC', 'GIIC'));

CREATE INDEX IF NOT EXISTS part_variants_plant_idx
  ON part_variants(plant, is_active);

ALTER TABLE ng_types
  ADD COLUMN IF NOT EXISTS plant VARCHAR(20) NOT NULL DEFAULT 'ALL'
  CHECK (plant IN ('ALL', 'KIIC', 'GIIC'));

-- 2. Standardize shift schedule (Shift 1: 08:00-17:00 OT 20:00; Shift 2: 20:00-05:00 OT 08:00)
UPDATE inspection_shifts
SET start_time = '08:00', end_time = '17:00', updated_at = now()
WHERE upper(code) = 'DAY';

UPDATE inspection_shifts
SET start_time = '20:00', end_time = '05:00', updated_at = now()
WHERE upper(code) = 'NIGHT';

-- 3. Merge duplicate NG type "Saging" into "Sagging"
DO $$
DECLARE
  v_saging_id INTEGER;
  v_sagging_id INTEGER;
BEGIN
  SELECT id INTO v_saging_id FROM ng_types WHERE lower(name) = 'saging' OR upper(code) = 'SAGING' ORDER BY id ASC LIMIT 1;
  SELECT id INTO v_sagging_id FROM ng_types WHERE lower(name) = 'sagging' OR upper(code) = 'SAGGING' ORDER BY id ASC LIMIT 1;

  IF v_saging_id IS NOT NULL AND v_sagging_id IS NOT NULL AND v_saging_id <> v_sagging_id THEN
    UPDATE inspection_line_defects dst
    SET ng_qty = dst.ng_qty + src.ng_qty,
        repair_ok_qty = LEAST(dst.ng_qty + src.ng_qty, dst.repair_ok_qty + src.repair_ok_qty)
    FROM inspection_line_defects src
    WHERE src.line_id = dst.line_id
      AND src.ng_type_id = v_saging_id
      AND dst.ng_type_id = v_sagging_id;

    DELETE FROM inspection_line_defects src
    USING inspection_line_defects dst
    WHERE src.line_id = dst.line_id
      AND src.ng_type_id = v_saging_id
      AND dst.ng_type_id = v_sagging_id;

    UPDATE inspection_line_defects
    SET ng_type_id = v_sagging_id,
        ng_type_name_snapshot = 'Sagging'
    WHERE ng_type_id = v_saging_id;

    DELETE FROM ng_types WHERE id = v_saging_id;
  ELSIF v_saging_id IS NOT NULL AND v_sagging_id IS NULL THEN
    UPDATE ng_types
    SET code = 'SAGGING', name = 'Sagging', updated_at = now()
    WHERE id = v_saging_id;
  END IF;
END $$;

-- 4. QGate master
CREATE TABLE IF NOT EXISTS inspection_qgates (
  id SERIAL PRIMARY KEY,
  code VARCHAR(50) NOT NULL CHECK (code = btrim(code) AND length(code) > 0),
  name VARCHAR(100) NOT NULL CHECK (name = btrim(name) AND length(name) > 0),
  plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC')),
  working_area_id INTEGER REFERENCES inspection_working_areas(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS inspection_qgates_plant_code_ci
  ON inspection_qgates(plant, lower(code));
CREATE UNIQUE INDEX IF NOT EXISTS inspection_qgates_plant_name_ci
  ON inspection_qgates(plant, lower(name));

INSERT INTO inspection_qgates (code, name, plant, sort_order) VALUES
  ('QGATE_1', 'QGate 1', 'KIIC', 1),
  ('QGATE_2', 'QGate 2', 'KIIC', 2),
  ('QGATE_3', 'QGate 3', 'KIIC', 3),
  ('QGATE_A', 'QGate A', 'KIIC', 4),
  ('QGATE_B', 'QGate B', 'KIIC', 5),
  ('QGATE_1', 'QGate 1', 'GIIC', 1),
  ('QGATE_2', 'QGate 2', 'GIIC', 2),
  ('QGATE_3', 'QGate 3', 'GIIC', 3),
  ('QGATE_A', 'QGate A', 'GIIC', 4),
  ('QGATE_B', 'QGate B', 'GIIC', 5)
ON CONFLICT DO NOTHING;

-- 5. Subpart master & many-to-many part_variant_subparts
CREATE TABLE IF NOT EXISTS subparts (
  id SERIAL PRIMARY KEY,
  code VARCHAR(80) NOT NULL CHECK (code = btrim(code) AND length(code) > 0),
  name VARCHAR(150) NOT NULL CHECK (name = btrim(name) AND length(name) > 0),
  plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS subparts_plant_code_ci
  ON subparts(plant, lower(code));
CREATE UNIQUE INDEX IF NOT EXISTS subparts_plant_name_ci
  ON subparts(plant, lower(name));

CREATE TABLE IF NOT EXISTS part_variant_subparts (
  part_variant_id INTEGER NOT NULL REFERENCES part_variants(id) ON DELETE CASCADE,
  subpart_id INTEGER NOT NULL REFERENCES subparts(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (part_variant_id, subpart_id)
);

CREATE INDEX IF NOT EXISTS part_variant_subparts_subpart_idx
  ON part_variant_subparts(subpart_id, part_variant_id);

-- 6. Many-to-many NG Type grouping by Part
CREATE TABLE IF NOT EXISTS part_ng_types (
  part_variant_id INTEGER NOT NULL REFERENCES part_variants(id) ON DELETE CASCADE,
  ng_type_id INTEGER NOT NULL REFERENCES ng_types(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (part_variant_id, ng_type_id)
);

CREATE INDEX IF NOT EXISTS part_ng_types_ng_idx
  ON part_ng_types(ng_type_id, part_variant_id);

-- 7. Inspection batches & lines extensions
ALTER TABLE inspection_batches
  ADD COLUMN IF NOT EXISTS plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC')),
  ADD COLUMN IF NOT EXISTS qgate_id INTEGER REFERENCES inspection_qgates(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS qgate_name_snapshot TEXT NOT NULL DEFAULT '';

ALTER TABLE inspection_batches
  ALTER COLUMN inspection_type_id DROP NOT NULL,
  ALTER COLUMN inspection_type_name_snapshot SET DEFAULT '';

UPDATE inspection_batches b
SET plant = a.site_plant
FROM inspection_working_areas a
WHERE a.id = b.working_area_id
  AND b.plant <> a.site_plant;

CREATE INDEX IF NOT EXISTS inspection_batches_plant_date_idx
  ON inspection_batches(plant, working_date DESC, status, id DESC);

ALTER TABLE inspection_lines
  ADD COLUMN IF NOT EXISTS subpart_id INTEGER REFERENCES subparts(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS subpart_name_snapshot TEXT NOT NULL DEFAULT '';

-- 8. Inspection line photos (max 3 per line, max 1 MB each)
CREATE TABLE IF NOT EXISTS inspection_line_photos (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES inspection_batches(id) ON DELETE CASCADE,
  line_id INTEGER NOT NULL REFERENCES inspection_lines(id) ON DELETE CASCADE,
  photo_order INTEGER NOT NULL CHECK (photo_order BETWEEN 1 AND 3),
  filename VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size > 0 AND file_size <= 1048576),
  mime_type VARCHAR(50) NOT NULL,
  storage_path TEXT NOT NULL,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT inspection_line_photos_order_uq UNIQUE (line_id, photo_order)
);

CREATE INDEX IF NOT EXISTS inspection_line_photos_batch_idx
  ON inspection_line_photos(batch_id);
CREATE INDEX IF NOT EXISTS inspection_line_photos_line_idx
  ON inspection_line_photos(line_id);

-- 9. Import jobs & audit logs plant attribution
ALTER TABLE irq_import_jobs
  ADD COLUMN IF NOT EXISTS plant VARCHAR(20) NOT NULL DEFAULT 'KIIC'
  CHECK (plant IN ('KIIC', 'GIIC'));

ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS plant VARCHAR(20)
  CHECK (plant IS NULL OR plant IN ('KIIC', 'GIIC'));

CREATE INDEX IF NOT EXISTS audit_logs_plant_created_idx
  ON audit_logs(plant, created_at DESC, id DESC);

-- 10. Subnav menus for Data Master (KIIC/GIIC) & Import Excel (KIIC/GIIC)
INSERT INTO menu_registry (key, label, parent_key, route, sort_order, required_permission, is_active, is_available)
VALUES
  ('master.kiic', 'Data Master KIIC', 'master', '/master/kiic', 101, 'master.manage', true, true),
  ('master.giic', 'Data Master GIIC', 'master', '/master/giic', 102, 'master.manage', true, true),
  ('import.excel.kiic', 'Import Excel KIIC', 'import.excel', '/imports/kiic', 111, 'import.excel', true, true),
  ('import.excel.giic', 'Import Excel GIIC', 'import.excel', '/imports/giic', 112, 'import.excel', true, true)
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    parent_key = EXCLUDED.parent_key,
    route = EXCLUDED.route,
    sort_order = EXCLUDED.sort_order,
    required_permission = EXCLUDED.required_permission,
    is_active = true,
    is_available = true;

INSERT INTO role_menus (role_id, menu_key)
SELECT rm.role_id, m.key
FROM role_menus rm
JOIN menu_registry m ON m.key IN ('master.kiic', 'master.giic')
WHERE rm.menu_key = 'master'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT rm.role_id, m.key
FROM role_menus rm
JOIN menu_registry m ON m.key IN ('import.excel.kiic', 'import.excel.giic')
WHERE rm.menu_key = 'import.excel'
ON CONFLICT DO NOTHING;
