-- Refuse destructive rollback
UPDATE menu_registry SET is_available = false WHERE key = 'master';
ALTER TABLE role_area_scopes DROP COLUMN IF EXISTS working_area_id;
DROP TABLE IF EXISTS master_import_operations;
DROP TABLE IF EXISTS part_barcode_aliases;
DROP TABLE IF EXISTS part_variant_areas;
DROP TABLE IF EXISTS part_variants;
DROP TABLE IF EXISTS ng_types;
DROP TABLE IF EXISTS inspection_methods;
DROP TABLE IF EXISTS inspection_types;
DROP TABLE IF EXISTS inspection_shifts;
DROP TABLE IF EXISTS inspection_working_areas;
