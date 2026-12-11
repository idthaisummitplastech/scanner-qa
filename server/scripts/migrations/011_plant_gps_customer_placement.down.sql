-- 011_plant_gps_customer_placement.down.sql

DELETE FROM role_menus
WHERE menu_key IN (
  'videos.kiic', 'videos.giic',
  'scan_logs.kiic', 'scan_logs.giic',
  'workstations.kiic', 'workstations.giic'
);

DELETE FROM menu_registry
WHERE key IN (
  'videos.kiic', 'videos.giic',
  'scan_logs.kiic', 'scan_logs.giic',
  'workstations.kiic', 'workstations.giic'
);

ALTER TABLE users DROP COLUMN IF EXISTS customer_working_area_id;
DROP INDEX IF EXISTS users_plant_active_idx;

DROP INDEX IF EXISTS scan_logs_plant_created_idx;
ALTER TABLE scan_logs DROP CONSTRAINT IF EXISTS scan_logs_plant_chk;
ALTER TABLE scan_logs DROP COLUMN IF EXISTS plant;

DROP INDEX IF EXISTS computers_plant_active_idx;
ALTER TABLE computers DROP CONSTRAINT IF EXISTS computers_plant_chk;
ALTER TABLE computers DROP COLUMN IF EXISTS plant;
