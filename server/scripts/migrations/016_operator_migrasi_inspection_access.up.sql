-- Ensure inspection menus are active and available
UPDATE menu_registry
SET is_active = true, is_available = true
WHERE key IN ('inspection.form', 'inspection.history');

-- Grant Input Inspeksi & Riwayat Input permissions to both Operator and Operator Migrasi
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN ('inspection.create', 'inspection.view_own', 'inspection.edit_own')
WHERE r.is_system = true AND lower(r.name) IN ('operator', 'operator migrasi')
ON CONFLICT DO NOTHING;

-- Grant Input Inspeksi & Riwayat Input menus to both Operator and Operator Migrasi
INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, m.key
FROM roles r
JOIN menu_registry m ON m.key IN ('inspection.form', 'inspection.history')
WHERE r.is_system = true AND lower(r.name) IN ('operator', 'operator migrasi')
ON CONFLICT DO NOTHING;
