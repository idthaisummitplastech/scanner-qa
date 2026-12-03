CREATE INDEX IF NOT EXISTS audit_logs_entity_created_idx
  ON audit_logs(entity_type, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS audit_logs_action_created_idx
  ON audit_logs(action, created_at DESC, id DESC);

UPDATE menu_registry SET is_available = true WHERE key = 'audit.log';
