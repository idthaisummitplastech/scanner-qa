CREATE SEQUENCE IF NOT EXISTS inspection_receipt_seq START 1;

CREATE TABLE inspection_batches (
  id SERIAL PRIMARY KEY,
  receipt_code VARCHAR(40) NOT NULL CHECK (length(btrim(receipt_code)) > 0),
  operation_id UUID NOT NULL,
  request_hash TEXT NOT NULL,
  actor_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  working_date DATE NOT NULL,
  shift_id INTEGER NOT NULL REFERENCES inspection_shifts(id) ON DELETE RESTRICT,
  shift_name_snapshot TEXT NOT NULL,
  inspector_user_id INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  inspector_name_snapshot TEXT NOT NULL CHECK (length(btrim(inspector_name_snapshot)) > 0),
  inspection_type_id INTEGER NOT NULL REFERENCES inspection_types(id) ON DELETE RESTRICT,
  inspection_type_name_snapshot TEXT NOT NULL,
  working_area_id INTEGER NOT NULL REFERENCES inspection_working_areas(id) ON DELETE RESTRICT,
  working_area_name_snapshot TEXT NOT NULL,
  source_type VARCHAR(20) NOT NULL DEFAULT 'form' CHECK (source_type IN ('form', 'excel_import')),
  notes TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  delete_reason TEXT,
  deleted_at TIMESTAMPTZ,
  deleted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT inspection_batches_actor_op_uq UNIQUE (actor_user_id, operation_id),
  CONSTRAINT inspection_batches_deleted_state CHECK (
    (status = 'active' AND deleted_at IS NULL)
    OR (status = 'deleted' AND deleted_at IS NOT NULL AND delete_reason IS NOT NULL AND length(btrim(delete_reason)) > 0)
  )
);
CREATE UNIQUE INDEX inspection_batches_receipt_uq ON inspection_batches(receipt_code);
CREATE INDEX inspection_batches_date_area_status ON inspection_batches(working_date DESC, working_area_id, status, id DESC);
CREATE INDEX inspection_batches_inspector_idx ON inspection_batches(inspector_user_id, created_at DESC);
CREATE INDEX inspection_batches_status_created ON inspection_batches(status, created_at DESC, id DESC);

CREATE TABLE inspection_lines (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES inspection_batches(id) ON DELETE CASCADE,
  line_order INTEGER NOT NULL CHECK (line_order > 0),
  method_id INTEGER NOT NULL REFERENCES inspection_methods(id) ON DELETE RESTRICT,
  method_name_snapshot TEXT NOT NULL,
  part_variant_id INTEGER NOT NULL REFERENCES part_variants(id) ON DELETE RESTRICT,
  part_number TEXT NOT NULL,
  part_name TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  product_type TEXT NOT NULL DEFAULT '',
  manufactured_by TEXT NOT NULL DEFAULT '',
  customer TEXT NOT NULL DEFAULT '',
  total_ok INTEGER NOT NULL CHECK (total_ok >= 0),
  total_ng INTEGER NOT NULL CHECK (total_ng >= 0),
  total_instant_repair INTEGER NOT NULL DEFAULT 0 CHECK (total_instant_repair >= 0 AND total_instant_repair <= total_ng),
  remarks TEXT NOT NULL DEFAULT '',
  historical_anomaly_flag BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT inspection_lines_batch_order_uq UNIQUE (batch_id, line_order)
);
CREATE INDEX inspection_lines_part_idx ON inspection_lines(part_variant_id);

CREATE TABLE inspection_line_defects (
  id SERIAL PRIMARY KEY,
  line_id INTEGER NOT NULL REFERENCES inspection_lines(id) ON DELETE CASCADE,
  ng_type_id INTEGER NOT NULL REFERENCES ng_types(id) ON DELETE RESTRICT,
  ng_type_name_snapshot TEXT NOT NULL,
  ng_qty INTEGER NOT NULL CHECK (ng_qty > 0),
  repair_ok_qty INTEGER NOT NULL DEFAULT 0 CHECK (repair_ok_qty >= 0 AND repair_ok_qty <= ng_qty),
  specified_ng_part TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT inspection_line_defects_line_ng_uq UNIQUE (line_id, ng_type_id)
);
CREATE INDEX inspection_line_defects_line_idx ON inspection_line_defects(line_id);
CREATE INDEX inspection_line_defects_ng_idx ON inspection_line_defects(ng_type_id);

CREATE TABLE inspection_edit_requests (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES inspection_batches(id) ON DELETE CASCADE,
  operation_id UUID,
  requested_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL CHECK (length(btrim(reason)) > 0),
  before_snapshot JSONB NOT NULL,
  proposed_payload JSONB NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  review_note TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX inspection_edit_requests_one_pending ON inspection_edit_requests(batch_id) WHERE status = 'pending';
CREATE UNIQUE INDEX inspection_edit_requests_actor_op_uq ON inspection_edit_requests(requested_by, operation_id) WHERE operation_id IS NOT NULL;
CREATE INDEX inspection_edit_requests_status_created ON inspection_edit_requests(status, created_at DESC, id DESC);
CREATE INDEX inspection_edit_requests_requester_idx ON inspection_edit_requests(requested_by, created_at DESC);

INSERT INTO permissions (key, label, permission_group)
VALUES ('inspection.approve', 'Menyetujui perubahan inspeksi', 'inspection')
ON CONFLICT (key) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key = 'inspection.approve'
WHERE r.is_system = true AND lower(r.name) = 'super admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN ('inspection.approve', 'inspection.delete')
WHERE lower(r.name) = 'supervisor'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, m.key
FROM roles r
JOIN menu_registry m ON m.key = 'inspection.history'
WHERE lower(r.name) = 'supervisor'
ON CONFLICT DO NOTHING;

UPDATE menu_registry
SET is_available = true
WHERE key IN ('inspection.form', 'inspection.history');
