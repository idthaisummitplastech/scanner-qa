UPDATE menu_registry SET is_available = false WHERE key = 'audit.log';
DROP INDEX IF EXISTS audit_logs_action_created_idx;
DROP INDEX IF EXISTS audit_logs_entity_created_idx;
