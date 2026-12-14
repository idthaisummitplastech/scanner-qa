-- 015_live_presence_api_studio.up.sql
-- Real-time Web/APK active user presence + Super Admin External IT API Studio (Keys, Endpoints, Audit Logs)

-- 1. Live active user presence across Web, PWA, and Android APK
CREATE TABLE IF NOT EXISTS user_live_sessions (
  session_key VARCHAR(120) PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform VARCHAR(20) NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'android_apk', 'pwa')),
  device_label VARCHAR(160) NOT NULL DEFAULT '',
  current_route VARCHAR(200) NOT NULL DEFAULT '/',
  plant VARCHAR(20) NOT NULL DEFAULT 'KIIC',
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_online BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS user_live_sessions_last_seen_idx
  ON user_live_sessions(is_online, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS user_live_sessions_user_idx
  ON user_live_sessions(user_id, last_seen_at DESC);

-- 2. Scoped read-only API Keys for external IT systems
CREATE TABLE IF NOT EXISTS external_api_keys (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL CHECK (length(btrim(name)) > 0),
  key_prefix VARCHAR(24) NOT NULL,
  key_hash VARCHAR(64) NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  allowed_endpoints TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  is_active BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  request_count INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Saved read-only Data API Endpoints (managed by Super Admin)
CREATE TABLE IF NOT EXISTS external_api_endpoints (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(80) NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{1,79}$'),
  name VARCHAR(140) NOT NULL CHECK (length(btrim(name)) > 0),
  description TEXT NOT NULL DEFAULT '',
  category VARCHAR(60) NOT NULL DEFAULT 'quality',
  sql_query TEXT NOT NULL CHECK (length(btrim(sql_query)) > 0),
  default_params JSONB NOT NULL DEFAULT '{}'::jsonb,
  max_rows INTEGER NOT NULL DEFAULT 500 CHECK (max_rows BETWEEN 1 AND 5000),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. External API access audit log
CREATE TABLE IF NOT EXISTS external_api_logs (
  id BIGSERIAL PRIMARY KEY,
  endpoint_slug VARCHAR(80) NOT NULL,
  api_key_id INTEGER REFERENCES external_api_keys(id) ON DELETE SET NULL,
  status_code INTEGER NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS external_api_logs_created_idx
  ON external_api_logs(created_at DESC, id DESC);

-- 5. Seed 6 ready-to-use Enterprise Read-Only API Endpoints for External IT
INSERT INTO external_api_endpoints (slug, name, description, category, sql_query, default_params, max_rows)
VALUES
  (
    'ng-rate-harian',
    'NG Rate Harian per Plant',
    'Rekap total pemeriksaan (OK, NG, Repair OK) dan persentase NG Rate harian. Parameter opsional: plant (KIIC/GIIC/CUSTOMER), date_from (YYYY-MM-DD), date_to (YYYY-MM-DD).',
    'quality',
    'SELECT b.working_date::text AS working_date, b.plant, COUNT(DISTINCT b.id)::int AS total_batches, COALESCE(SUM(l.total_ok), 0)::bigint AS total_ok, COALESCE(SUM(l.total_ng), 0)::bigint AS total_ng, COALESCE(SUM(l.total_instant_repair), 0)::bigint AS total_repair_ok, COALESCE(SUM(l.total_ok + l.total_ng), 0)::bigint AS total_checked, CASE WHEN COALESCE(SUM(l.total_ok + l.total_ng), 0) > 0 THEN ROUND((SUM(l.total_ng)::numeric / SUM(l.total_ok + l.total_ng)::numeric) * 100, 2) ELSE 0 END AS ng_rate_pct FROM inspection_batches b JOIN inspection_lines l ON l.batch_id = b.id WHERE b.status = ''active'' AND ({{plant}} = '''' OR upper(b.plant) = upper({{plant}})) AND ({{date_from}} = '''' OR b.working_date >= {{date_from}}::date) AND ({{date_to}} = '''' OR b.working_date <= {{date_to}}::date) GROUP BY b.working_date, b.plant ORDER BY b.working_date DESC, b.plant ASC',
    '{"plant":"","date_from":"","date_to":""}'::jsonb,
    365
  ),
  (
    'top-part-ng',
    'Top Part NG & NG Rate',
    'Daftar part dengan jumlah NG tertinggi beserta model, customer, dan persentase NG Rate.',
    'quality',
    'SELECT l.part_number, MAX(l.part_name) AS part_name, MAX(l.model) AS model, MAX(l.customer) AS customer, b.plant, COUNT(DISTINCT b.id)::int AS batch_count, SUM(l.total_ok)::bigint AS total_ok, SUM(l.total_ng)::bigint AS total_ng, SUM(l.total_instant_repair)::bigint AS total_repair_ok, CASE WHEN SUM(l.total_ok + l.total_ng) > 0 THEN ROUND((SUM(l.total_ng)::numeric / SUM(l.total_ok + l.total_ng)::numeric) * 100, 2) ELSE 0 END AS ng_rate_pct FROM inspection_batches b JOIN inspection_lines l ON l.batch_id = b.id WHERE b.status = ''active'' AND ({{plant}} = '''' OR upper(b.plant) = upper({{plant}})) AND ({{date_from}} = '''' OR b.working_date >= {{date_from}}::date) AND ({{date_to}} = '''' OR b.working_date <= {{date_to}}::date) GROUP BY l.part_number, b.plant HAVING SUM(l.total_ng) > 0 ORDER BY total_ng DESC, ng_rate_pct DESC',
    '{"plant":"","date_from":"","date_to":""}'::jsonb,
    200
  ),
  (
    'repeat-spesifik-part-ng',
    'Repeat NG (Part & Spesifik Part NG Berulang)',
    'Part dan Spesifik Part NG yang mengalami temuan NG berulang (>= 2 kejadian batch).',
    'quality',
    'SELECT l.part_number, MAX(l.part_name) AS part_name, COALESCE(NULLIF(d.subpart_name_snapshot, ''''), NULLIF(d.specified_ng_part, ''''), ''Umum'') AS spesifik_part_ng, d.ng_type_name_snapshot AS ng_type, b.plant, COUNT(DISTINCT b.id)::int AS occurrence_count, SUM(d.ng_qty)::bigint AS total_ng_qty, MAX(b.working_date)::text AS last_seen_date FROM inspection_batches b JOIN inspection_lines l ON l.batch_id = b.id JOIN inspection_line_defects d ON d.line_id = l.id WHERE b.status = ''active'' AND ({{plant}} = '''' OR upper(b.plant) = upper({{plant}})) AND ({{date_from}} = '''' OR b.working_date >= {{date_from}}::date) AND ({{date_to}} = '''' OR b.working_date <= {{date_to}}::date) GROUP BY l.part_number, COALESCE(NULLIF(d.subpart_name_snapshot, ''''), NULLIF(d.specified_ng_part, ''''), ''Umum''), d.ng_type_name_snapshot, b.plant HAVING COUNT(DISTINCT b.id) >= 2 ORDER BY occurrence_count DESC, total_ng_qty DESC',
    '{"plant":"","date_from":"","date_to":""}'::jsonb,
    200
  ),
  (
    'rekap-qgate-area',
    'Rekap Pemeriksaan per QGate & Area Kerja',
    'Ringkasan output inspeksi dan NG Rate dikelompokkan berdasarkan Plant, Area Kerja, dan QGate.',
    'production',
    'SELECT b.plant, b.working_area_name_snapshot AS working_area, COALESCE(NULLIF(b.qgate_name_snapshot, ''''), ''-'') AS qgate, COUNT(DISTINCT b.id)::int AS total_batches, SUM(l.total_ok)::bigint AS total_ok, SUM(l.total_ng)::bigint AS total_ng, CASE WHEN SUM(l.total_ok + l.total_ng) > 0 THEN ROUND((SUM(l.total_ng)::numeric / SUM(l.total_ok + l.total_ng)::numeric) * 100, 2) ELSE 0 END AS ng_rate_pct FROM inspection_batches b JOIN inspection_lines l ON l.batch_id = b.id WHERE b.status = ''active'' AND ({{plant}} = '''' OR upper(b.plant) = upper({{plant}})) AND ({{date_from}} = '''' OR b.working_date >= {{date_from}}::date) AND ({{date_to}} = '''' OR b.working_date <= {{date_to}}::date) GROUP BY b.plant, b.working_area_name_snapshot, COALESCE(NULLIF(b.qgate_name_snapshot, ''''), ''-'') ORDER BY total_ng DESC, total_batches DESC',
    '{"plant":"","date_from":"","date_to":""}'::jsonb,
    200
  ),
  (
    'trouble-registrations',
    'Daftar Trouble Registration',
    'Seluruh catatan inspeksi yang ditandai Leader/Supervisor ke Trouble Registration beserta status dan PIC.',
    'trouble',
    'SELECT t.id AS trouble_id, b.receipt_code, b.working_date::text AS working_date, t.plant, b.working_area_name_snapshot AS working_area, b.qgate_name_snapshot AS qgate, t.status, t.severity, t.title, t.root_cause, t.countermeasure, t.pic_name, t.due_date::text AS due_date, t.registered_at FROM trouble_registrations t JOIN inspection_batches b ON b.id = t.batch_id WHERE b.status = ''active'' AND ({{plant}} = '''' OR upper(t.plant) = upper({{plant}})) AND ({{status}} = '''' OR lower(t.status) = lower({{status}})) ORDER BY t.registered_at DESC',
    '{"plant":"","status":""}'::jsonb,
    500
  ),
  (
    'master-parts-active',
    'Master Part Aktif',
    'Daftar part master aktif beserta Check Area, Model, Customer, dan Plant.',
    'master',
    'SELECT id, part_number, check_area_code, plant, material_description, model, product_type, customer, supplier_name FROM part_variants WHERE is_active = true AND ({{plant}} = '''' OR upper(plant) = upper({{plant}})) ORDER BY plant ASC, part_number ASC',
    '{"plant":""}'::jsonb,
    2000
  )
ON CONFLICT (slug) DO NOTHING;
