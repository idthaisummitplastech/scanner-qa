-- 012_barcode_generator_menu.up.sql
-- Registers the Cetak Barcode (KIIC/GIIC) menu under master.manage permission
-- and assigns it to roles that currently have access to the Data Master menu.

INSERT INTO menu_registry (key, label, parent_key, route, sort_order, required_permission, is_active, is_available)
VALUES
  ('barcodes', 'Cetak Barcode', NULL, '/barcodes', 56, 'master.manage', true, true),
  ('barcodes.kiic', 'Cetak Barcode KIIC', 'barcodes', '/barcodes/kiic', 57, 'master.manage', true, true),
  ('barcodes.giic', 'Cetak Barcode GIIC', 'barcodes', '/barcodes/giic', 58, 'master.manage', true, true)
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
JOIN menu_registry m ON m.key IN ('barcodes', 'barcodes.kiic', 'barcodes.giic')
WHERE rm.menu_key = 'master'
ON CONFLICT DO NOTHING;
