-- 010_irq_operator_simplification.down.sql

DELETE FROM role_menus
WHERE menu_key IN ('master.kiic', 'master.giic', 'import.excel.kiic', 'import.excel.giic');

DELETE FROM menu_registry
WHERE key IN ('master.kiic', 'master.giic', 'import.excel.kiic', 'import.excel.giic');

DROP INDEX IF EXISTS audit_logs_plant_created_idx;
ALTER TABLE audit_logs DROP COLUMN IF EXISTS plant;

ALTER TABLE irq_import_jobs DROP COLUMN IF EXISTS plant;

DROP TABLE IF EXISTS inspection_line_photos;

ALTER TABLE inspection_lines
  DROP COLUMN IF EXISTS subpart_name_snapshot,
  DROP COLUMN IF EXISTS subpart_id;

DROP INDEX IF EXISTS inspection_batches_plant_date_idx;
ALTER TABLE inspection_batches
  DROP COLUMN IF EXISTS qgate_name_snapshot,
  DROP COLUMN IF EXISTS qgate_id,
  DROP COLUMN IF EXISTS plant;

ALTER TABLE inspection_batches
  ALTER COLUMN inspection_type_id SET NOT NULL;

DROP TABLE IF EXISTS part_ng_types;
DROP TABLE IF EXISTS part_variant_subparts;
DROP TABLE IF EXISTS subparts;
DROP TABLE IF EXISTS inspection_qgates;

ALTER TABLE ng_types DROP COLUMN IF EXISTS plant;
DROP INDEX IF EXISTS part_variants_plant_idx;
ALTER TABLE part_variants DROP COLUMN IF EXISTS plant;
ALTER TABLE inspection_working_areas DROP COLUMN IF EXISTS site_plant;
