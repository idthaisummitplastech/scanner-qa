-- Refuse destructive rollback when imported inspection batches or committed jobs exist (enforced in importsMigration.ts)
UPDATE menu_registry SET is_available = false WHERE key = 'import.excel';

ALTER TABLE inspection_line_defects DROP CONSTRAINT IF EXISTS inspection_line_defects_repair_chk;
ALTER TABLE inspection_line_defects DROP CONSTRAINT IF EXISTS inspection_line_defects_ng_chk;
ALTER TABLE inspection_line_defects DROP COLUMN IF EXISTS historical_anomaly_flag;
ALTER TABLE inspection_line_defects ALTER COLUMN ng_type_id SET NOT NULL;
ALTER TABLE inspection_line_defects ADD CHECK (repair_ok_qty >= 0 AND repair_ok_qty <= ng_qty);

ALTER TABLE inspection_lines DROP CONSTRAINT IF EXISTS inspection_lines_repair_chk;
ALTER TABLE inspection_lines DROP CONSTRAINT IF EXISTS inspection_lines_part_chk;
ALTER TABLE inspection_lines DROP CONSTRAINT IF EXISTS inspection_lines_method_chk;
ALTER TABLE inspection_lines DROP COLUMN IF EXISTS source_row_number;
ALTER TABLE inspection_lines DROP COLUMN IF EXISTS anomaly_reasons;
ALTER TABLE inspection_lines ALTER COLUMN method_id SET NOT NULL;
ALTER TABLE inspection_lines ALTER COLUMN part_variant_id SET NOT NULL;
ALTER TABLE inspection_lines ADD CHECK (total_instant_repair >= 0 AND total_instant_repair <= total_ng);

DROP INDEX IF EXISTS inspection_batches_inspector_label_ci;
DROP INDEX IF EXISTS inspection_batches_import_job_idx;
DROP INDEX IF EXISTS inspection_batches_import_fp_uq;
ALTER TABLE inspection_batches DROP COLUMN IF EXISTS source_row_fingerprint;
ALTER TABLE inspection_batches DROP COLUMN IF EXISTS source_row_number;
ALTER TABLE inspection_batches DROP COLUMN IF EXISTS source_sheet;
ALTER TABLE inspection_batches DROP COLUMN IF EXISTS import_job_id;

DROP TABLE IF EXISTS inspector_aliases;
DROP TABLE IF EXISTS irq_import_staging;
DROP TABLE IF EXISTS irq_import_jobs;
