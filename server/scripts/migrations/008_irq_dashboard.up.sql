CREATE INDEX IF NOT EXISTS inspection_lines_dash_idx
  ON inspection_lines(batch_id, part_variant_id, total_ng, total_ok);

CREATE INDEX IF NOT EXISTS inspection_lines_cust_supp_idx
  ON inspection_lines(lower(customer), lower(manufactured_by));

UPDATE menu_registry SET is_available = true WHERE key = 'inspection.dashboard';
