-- 023_qgate_chain_foundation.down.sql
-- Safe rollback: keeps all historical inspection and scrap rows intact.
DELETE FROM role_menus WHERE menu_key = 'qgate_chain.module';
DELETE FROM role_permissions
WHERE permission_id IN (
  SELECT id FROM permissions
  WHERE key IN ('qgate_chain.view', 'qgate_chain.create', 'qgate_chain.edit', 'qgate_chain.delete', 'qgate_chain.export')
);
DELETE FROM menu_registry WHERE key = 'qgate_chain.module';
DELETE FROM permissions
WHERE key IN ('qgate_chain.view', 'qgate_chain.create', 'qgate_chain.edit', 'qgate_chain.delete', 'qgate_chain.export');
DROP TABLE IF EXISTS customer_delivery_logs;
DROP INDEX IF EXISTS scrap_reports_origin_area_idx;
ALTER TABLE scrap_reports
  DROP COLUMN IF EXISTS origin_area_name_snapshot,
  DROP COLUMN IF EXISTS origin_area_id;
DROP INDEX IF EXISTS inspection_line_defects_origin_area_idx;
ALTER TABLE inspection_line_defects
  DROP CONSTRAINT IF EXISTS inspection_line_defects_disposition_chk,
  DROP COLUMN IF EXISTS disposition,
  DROP COLUMN IF EXISTS origin_area_name_snapshot,
  DROP COLUMN IF EXISTS origin_area_id;
DROP INDEX IF EXISTS inspection_lines_lot_no_idx;
ALTER TABLE inspection_lines
  DROP COLUMN IF EXISTS do_number,
  DROP COLUMN IF EXISTS kanban_id,
  DROP COLUMN IF EXISTS lot_no,
  DROP COLUMN IF EXISTS is_first_pass;
DROP TABLE IF EXISTS ng_type_origin_defaults;
DROP INDEX IF EXISTS part_variants_flow_tpl_idx;
ALTER TABLE part_variants
  DROP COLUMN IF EXISTS flow_template_id;
DROP TABLE IF EXISTS process_flow_stages;
DROP TABLE IF EXISTS process_flow_templates;
