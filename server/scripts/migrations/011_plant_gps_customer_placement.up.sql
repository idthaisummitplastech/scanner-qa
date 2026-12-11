-- 011_plant_gps_customer_placement.up.sql
-- Adds KIIC/GIIC plant split for workstations & scan logs, CUSTOMER placement for external operators,
-- and KIIC/GIIC subnav menus for Videos, Scan Logs, and Workstations.

-- 1. Computers (Workstations) plant column
ALTER TABLE computers
  ADD COLUMN IF NOT EXISTS plant VARCHAR(20) NOT NULL DEFAULT 'KIIC';

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = to_regclass(quote_ident(current_schema()) || '.computers')
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%plant%'
  LOOP
    EXECUTE format('ALTER TABLE computers DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE computers
  ADD CONSTRAINT computers_plant_chk CHECK (plant IN ('KIIC', 'GIIC'));

UPDATE computers
SET plant = 'GIIC'
WHERE plant <> 'GIIC'
  AND (
    upper(coalesce(computer_code, '')) LIKE '%GIIC%'
    OR upper(coalesce(name, '')) LIKE '%GIIC%'
    OR upper(coalesce(location, '')) LIKE '%GIIC%'
    OR upper(coalesce(location, '')) LIKE '%CIKARANG%'
  );

CREATE INDEX IF NOT EXISTS computers_plant_active_idx
  ON computers(plant, is_active, computer_code);

-- 2. Scan logs plant column (backfilled from barcode folder or computer)
ALTER TABLE scan_logs
  ADD COLUMN IF NOT EXISTS plant VARCHAR(20) NOT NULL DEFAULT 'KIIC';

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = to_regclass(quote_ident(current_schema()) || '.scan_logs')
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%plant%'
  LOOP
    EXECUTE format('ALTER TABLE scan_logs DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE scan_logs
  ADD CONSTRAINT scan_logs_plant_chk CHECK (plant IN ('KIIC', 'GIIC'));

UPDATE scan_logs l
SET plant = f.plant
FROM barcode_folders f
WHERE l.folder_id = f.id
  AND f.plant IN ('KIIC', 'GIIC')
  AND l.plant <> f.plant;

UPDATE scan_logs l
SET plant = c.plant
FROM computers c
WHERE l.folder_id IS NULL
  AND l.computer_code = c.computer_code
  AND c.plant IN ('KIIC', 'GIIC')
  AND l.plant <> c.plant;

CREATE INDEX IF NOT EXISTS scan_logs_plant_created_idx
  ON scan_logs(plant, created_at DESC, id DESC);

-- 3. Support CUSTOMER placement on users, working areas, inspection batches, and audit logs
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS customer_working_area_id INTEGER REFERENCES inspection_working_areas(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS users_plant_active_idx
  ON users(plant, is_active, id);

DO $$
DECLARE
  r RECORD;
BEGIN
  -- inspection_working_areas.site_plant -> allow KIIC, GIIC, CUSTOMER
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = to_regclass(quote_ident(current_schema()) || '.inspection_working_areas')
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%site_plant%'
  LOOP
    EXECUTE format('ALTER TABLE inspection_working_areas DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  -- inspection_batches.plant -> allow KIIC, GIIC, CUSTOMER
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = to_regclass(quote_ident(current_schema()) || '.inspection_batches')
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%plant%'
  LOOP
    EXECUTE format('ALTER TABLE inspection_batches DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  -- audit_logs.plant -> allow NULL, KIIC, GIIC, CUSTOMER
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = to_regclass(quote_ident(current_schema()) || '.audit_logs')
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%plant%'
  LOOP
    EXECUTE format('ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE inspection_working_areas
  ADD CONSTRAINT inspection_working_areas_site_plant_chk
  CHECK (site_plant IN ('KIIC', 'GIIC', 'CUSTOMER'));

UPDATE inspection_working_areas
SET site_plant = 'CUSTOMER'
WHERE area_type = 'external' AND site_plant <> 'CUSTOMER';

ALTER TABLE inspection_batches
  ADD CONSTRAINT inspection_batches_plant_chk
  CHECK (plant IN ('KIIC', 'GIIC', 'CUSTOMER'));

ALTER TABLE audit_logs
  ADD CONSTRAINT audit_logs_plant_chk
  CHECK (plant IS NULL OR plant IN ('KIIC', 'GIIC', 'CUSTOMER'));

-- 4. Subnav menus for Folders & Videos (KIIC/GIIC), Export & Logs (KIIC/GIIC), and Workstations (KIIC/GIIC)
INSERT INTO menu_registry (key, label, parent_key, route, sort_order, required_permission, is_active, is_available)
VALUES
  ('videos.kiic', 'Folders & Videos KIIC', 'videos', '/videos/kiic', 31, 'videos.manage', true, true),
  ('videos.giic', 'Folders & Videos GIIC', 'videos', '/videos/giic', 32, 'videos.manage', true, true),
  ('scan_logs.kiic', 'Export & Logs KIIC', 'scan_logs', '/logs/kiic', 41, 'scan_logs.view_own', true, true),
  ('scan_logs.giic', 'Export & Logs GIIC', 'scan_logs', '/logs/giic', 42, 'scan_logs.view_own', true, true),
  ('workstations.kiic', 'Workstations KIIC', 'workstations', '/computers/kiic', 51, 'workstations.manage', true, true),
  ('workstations.giic', 'Workstations GIIC', 'workstations', '/computers/giic', 52, 'workstations.manage', true, true)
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
JOIN menu_registry m ON m.key IN ('videos.kiic', 'videos.giic')
WHERE rm.menu_key = 'videos'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT rm.role_id, m.key
FROM role_menus rm
JOIN menu_registry m ON m.key IN ('scan_logs.kiic', 'scan_logs.giic')
WHERE rm.menu_key = 'scan_logs'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT rm.role_id, m.key
FROM role_menus rm
JOIN menu_registry m ON m.key IN ('workstations.kiic', 'workstations.giic')
WHERE rm.menu_key = 'workstations'
ON CONFLICT DO NOTHING;
