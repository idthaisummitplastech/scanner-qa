-- 012_barcode_generator_menu.down.sql
-- Reverts the Cetak Barcode menu registration.

DELETE FROM role_menus WHERE menu_key IN ('barcodes', 'barcodes.kiic', 'barcodes.giic');
DELETE FROM menu_registry WHERE key IN ('barcodes.kiic', 'barcodes.giic', 'barcodes');
