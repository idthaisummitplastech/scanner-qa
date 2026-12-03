CREATE TABLE irq_import_jobs (
  id SERIAL PRIMARY KEY,
  operation_id UUID NOT NULL,
  commit_operation_id UUID,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL,
  file_sha256 TEXT NOT NULL,
  source_format VARCHAR(30) NOT NULL CHECK (source_format IN ('record_irq', 'responses_wide')),
  source_sheet TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'committed', 'discarded')),
  total_rows INTEGER NOT NULL DEFAULT 0,
  valid_rows INTEGER NOT NULL DEFAULT 0,
  anomaly_rows INTEGER NOT NULL DEFAULT 0,
  skipped_rows INTEGER NOT NULL DEFAULT 0,
  invalid_rows INTEGER NOT NULL DEFAULT 0,
  duplicate_rows INTEGER NOT NULL DEFAULT 0,
  imported_batches INTEGER NOT NULL DEFAULT 0,
  imported_lines INTEGER NOT NULL DEFAULT 0,
  summary_totals JSONB NOT NULL DEFAULT '{}'::jsonb,
  anomaly_preview JSONB NOT NULL DEFAULT '[]'::jsonb,
  include_anomalies BOOLEAN NOT NULL DEFAULT true,
  committed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX irq_import_jobs_actor_op_uq ON irq_import_jobs(actor_user_id, operation_id);
CREATE UNIQUE INDEX irq_import_jobs_actor_commit_op_uq ON irq_import_jobs(actor_user_id, commit_operation_id) WHERE commit_operation_id IS NOT NULL;
CREATE INDEX irq_import_jobs_sha_status_idx ON irq_import_jobs(file_sha256, status);
CREATE INDEX irq_import_jobs_created_idx ON irq_import_jobs(created_at DESC, id DESC);

CREATE TABLE irq_import_staging (
  id BIGSERIAL PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES irq_import_jobs(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  rows_json JSONB NOT NULL,
  UNIQUE (job_id, chunk_index)
);

CREATE TABLE inspector_aliases (
  id SERIAL PRIMARY KEY,
  historical_name TEXT NOT NULL CHECK (length(btrim(historical_name)) > 0),
  mapped_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  merged_into_label TEXT,
  sample_count INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX inspector_aliases_name_ci ON inspector_aliases(lower(btrim(historical_name)));
CREATE INDEX inspector_aliases_user_idx ON inspector_aliases(mapped_user_id) WHERE mapped_user_id IS NOT NULL;

ALTER TABLE inspection_batches
  ADD COLUMN IF NOT EXISTS import_job_id INTEGER REFERENCES irq_import_jobs(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS source_sheet TEXT,
  ADD COLUMN IF NOT EXISTS source_row_number INTEGER,
  ADD COLUMN IF NOT EXISTS source_row_fingerprint TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS inspection_batches_import_fp_uq
  ON inspection_batches(source_row_fingerprint)
  WHERE source_type = 'excel_import' AND status = 'active' AND source_row_fingerprint IS NOT NULL;
CREATE INDEX IF NOT EXISTS inspection_batches_import_job_idx
  ON inspection_batches(import_job_id)
  WHERE import_job_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS inspection_batches_inspector_label_ci
  ON inspection_batches(lower(inspector_name_snapshot));

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'inspection_lines'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%total_instant_repair%'
  LOOP
    EXECUTE 'ALTER TABLE inspection_lines DROP CONSTRAINT ' || quote_ident(c.conname);
  END LOOP;
END $$;

ALTER TABLE inspection_lines
  ALTER COLUMN part_variant_id DROP NOT NULL,
  ALTER COLUMN method_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS anomaly_reasons TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS source_row_number INTEGER;

ALTER TABLE inspection_lines
  ADD CONSTRAINT inspection_lines_repair_chk
    CHECK (total_instant_repair >= 0 AND (total_instant_repair <= total_ng OR historical_anomaly_flag)),
  ADD CONSTRAINT inspection_lines_part_chk
    CHECK (part_variant_id IS NOT NULL OR historical_anomaly_flag),
  ADD CONSTRAINT inspection_lines_method_chk
    CHECK (method_id IS NOT NULL OR historical_anomaly_flag);

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'inspection_line_defects'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%repair_ok_qty%'
  LOOP
    EXECUTE 'ALTER TABLE inspection_line_defects DROP CONSTRAINT ' || quote_ident(c.conname);
  END LOOP;
END $$;

ALTER TABLE inspection_line_defects
  ALTER COLUMN ng_type_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS historical_anomaly_flag BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE inspection_line_defects
  ADD CONSTRAINT inspection_line_defects_repair_chk
    CHECK (repair_ok_qty >= 0 AND (repair_ok_qty <= ng_qty OR historical_anomaly_flag)),
  ADD CONSTRAINT inspection_line_defects_ng_chk
    CHECK (ng_type_id IS NOT NULL OR historical_anomaly_flag);

UPDATE menu_registry SET is_available = true WHERE key = 'import.excel';
