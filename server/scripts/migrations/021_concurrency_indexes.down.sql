-- 021_concurrency_indexes.down.sql
DROP INDEX IF EXISTS inspection_line_defects_ng_line_idx;
DROP INDEX IF EXISTS inspection_edit_requests_batch_status_idx;
DROP INDEX IF EXISTS inspection_batches_active_plant_date_idx;
DROP INDEX IF EXISTS inspection_lines_part_number_batch_idx;
