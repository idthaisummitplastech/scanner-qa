-- 021_concurrency_indexes.up.sql
-- High-concurrency composite & partial indexes to prevent sequential scans
-- and shorten transaction/lock durations on inspections, re-occurrence alerts, and edit approvals.

CREATE INDEX IF NOT EXISTS inspection_lines_part_number_batch_idx
  ON inspection_lines(part_number, batch_id);

CREATE INDEX IF NOT EXISTS inspection_batches_active_plant_date_idx
  ON inspection_batches(plant, working_date DESC, id DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS inspection_edit_requests_batch_status_idx
  ON inspection_edit_requests(batch_id, status);

CREATE INDEX IF NOT EXISTS inspection_line_defects_ng_line_idx
  ON inspection_line_defects(ng_type_id, line_id);
