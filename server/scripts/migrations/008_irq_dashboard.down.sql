UPDATE menu_registry SET is_available = false WHERE key = 'inspection.dashboard';
DROP INDEX IF EXISTS inspection_lines_cust_supp_idx;
DROP INDEX IF EXISTS inspection_lines_dash_idx;
