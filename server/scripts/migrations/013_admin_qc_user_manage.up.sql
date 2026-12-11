-- Migration 013: Grant Admin QC user.manage & user.import permissions + User Management menu
-- Anti-escalation (assertAssignable) remains enforced in application logic so Admin QC can only
-- create/manage non-privileged roles (Operator, Operator Migrasi, Admin QC) and cannot modify Super Admin/Supervisor.

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN ('user.manage', 'user.import')
WHERE lower(r.name) = 'admin qc' AND r.is_system = true
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, 'user.manage'
FROM roles r
WHERE lower(r.name) = 'admin qc' AND r.is_system = true
  AND EXISTS (SELECT 1 FROM menu_registry m WHERE m.key = 'user.manage')
ON CONFLICT DO NOTHING;
