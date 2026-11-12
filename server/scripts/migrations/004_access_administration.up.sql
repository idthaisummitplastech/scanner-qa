CREATE TABLE user_import_operations (
 operation_id UUID PRIMARY KEY,
 actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
 request_hash TEXT NOT NULL,
 inserted_count INTEGER NOT NULL CHECK(inserted_count > 0),
 completed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX user_import_actor_completed ON user_import_operations(actor_user_id,completed_at DESC);
CREATE UNIQUE INDEX users_username_ci ON users(lower(username));
CREATE UNIQUE INDEX users_email_ci ON users(lower(email)) WHERE email IS NOT NULL AND email<>'';
CREATE UNIQUE INDEX users_employee_ci ON users(lower(employee_id)) WHERE employee_id IS NOT NULL AND employee_id<>'';
UPDATE menu_registry SET is_available=true WHERE key='role.manage';
