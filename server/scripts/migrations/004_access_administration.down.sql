-- Refuse destructive rollback once this stage has committed imports or access mutations.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM user_import_operations) OR EXISTS(SELECT 1 FROM audit_logs WHERE action LIKE 'role.%' OR action LIKE 'user.%') THEN
  RAISE EXCEPTION 'Unsafe rollback refused: export and reconcile Stage 3 mutations first';
 END IF;
END $$;
UPDATE menu_registry SET is_available=false WHERE key='role.manage';
DROP INDEX users_employee_ci;
DROP INDEX users_email_ci;
DROP INDEX users_username_ci;
DROP TABLE user_import_operations;
