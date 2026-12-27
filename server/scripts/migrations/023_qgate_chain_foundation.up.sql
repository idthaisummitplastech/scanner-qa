-- 023_qgate_chain_foundation.up.sql
-- Q-Gate Chain Foundation (100% backward-compatible):
-- 1. Master Process Flow Templates & Stages (drag-and-drop sortable stages supporting parallel areas)
-- 2. Part-to-Flow Template assignment (part_variants.flow_template_id)
-- 3. NG Type Default Origin Area per Plant (ng_type_origin_defaults)
-- 4. Dual Location (Origin Area) + Disposition on inspection_line_defects
-- 5. Traceability (lot_no, kanban_id, do_number) & is_first_pass on inspection_lines
-- 6. Optional origin_area_id on scrap_reports for Final Scrap NG Rate
-- 7. Customer Delivery & Claim logs for Customer PPM

CREATE TABLE IF NOT EXISTS process_flow_templates (
  id SERIAL PRIMARY KEY,
  plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC')),
  code VARCHAR(60) NOT NULL CHECK (code = btrim(code) AND length(code) > 0),
  name VARCHAR(150) NOT NULL CHECK (name = btrim(name) AND length(name) > 0),
  description TEXT NOT NULL DEFAULT '',
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS process_flow_templates_plant_code_ci
  ON process_flow_templates(plant, lower(code));
CREATE UNIQUE INDEX IF NOT EXISTS process_flow_templates_plant_name_ci
  ON process_flow_templates(plant, lower(name));

CREATE TABLE IF NOT EXISTS process_flow_stages (
  id SERIAL PRIMARY KEY,
  template_id INTEGER NOT NULL REFERENCES process_flow_templates(id) ON DELETE CASCADE,
  stage_order INTEGER NOT NULL CHECK (stage_order > 0),
  stage_label VARCHAR(120) NOT NULL DEFAULT '',
  working_area_id INTEGER NOT NULL REFERENCES inspection_working_areas(id) ON DELETE CASCADE,
  is_optional BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT process_flow_stages_tpl_area_uq UNIQUE (template_id, working_area_id)
);

CREATE INDEX IF NOT EXISTS process_flow_stages_tpl_order_idx
  ON process_flow_stages(template_id, stage_order ASC, id ASC);

ALTER TABLE part_variants
  ADD COLUMN IF NOT EXISTS flow_template_id INTEGER REFERENCES process_flow_templates(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS part_variants_flow_tpl_idx
  ON part_variants(flow_template_id)
  WHERE flow_template_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS ng_type_origin_defaults (
  ng_type_id INTEGER NOT NULL REFERENCES ng_types(id) ON DELETE CASCADE,
  plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC')),
  origin_area_id INTEGER NOT NULL REFERENCES inspection_working_areas(id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (ng_type_id, plant)
);

ALTER TABLE inspection_lines
  ADD COLUMN IF NOT EXISTS is_first_pass BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS lot_no VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS kanban_id VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS do_number VARCHAR(80) NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS inspection_lines_lot_no_idx
  ON inspection_lines(lower(lot_no))
  WHERE length(btrim(lot_no)) > 0;

ALTER TABLE inspection_line_defects
  ADD COLUMN IF NOT EXISTS origin_area_id INTEGER REFERENCES inspection_working_areas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS origin_area_name_snapshot TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS disposition VARCHAR(20) NOT NULL DEFAULT 'UNSPECIFIED';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'inspection_line_defects_disposition_chk'
      AND conrelid = 'inspection_line_defects'::regclass
  ) THEN
    ALTER TABLE inspection_line_defects
      ADD CONSTRAINT inspection_line_defects_disposition_chk
      CHECK (disposition IN ('UNSPECIFIED', 'SCRAP', 'REWORK', 'SORTING', 'CONCESSION'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS inspection_line_defects_origin_area_idx
  ON inspection_line_defects(origin_area_id)
  WHERE origin_area_id IS NOT NULL;

ALTER TABLE scrap_reports
  ADD COLUMN IF NOT EXISTS origin_area_id INTEGER REFERENCES inspection_working_areas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS origin_area_name_snapshot TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS scrap_reports_origin_area_idx
  ON scrap_reports(origin_area_id)
  WHERE origin_area_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS customer_delivery_logs (
  id SERIAL PRIMARY KEY,
  plant VARCHAR(20) NOT NULL DEFAULT 'KIIC' CHECK (plant IN ('KIIC', 'GIIC', 'CUSTOMER')),
  delivery_date DATE NOT NULL DEFAULT CURRENT_DATE,
  customer TEXT NOT NULL CHECK (length(btrim(customer)) > 0),
  part_variant_id INTEGER REFERENCES part_variants(id) ON DELETE SET NULL,
  part_number TEXT NOT NULL DEFAULT '',
  part_name TEXT NOT NULL DEFAULT '',
  qty_delivery INTEGER NOT NULL CHECK (qty_delivery >= 0),
  qty_claim INTEGER NOT NULL DEFAULT 0 CHECK (qty_claim >= 0),
  do_number VARCHAR(80) NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by_name VARCHAR(150) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customer_delivery_logs_plant_date_idx
  ON customer_delivery_logs(plant, delivery_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS customer_delivery_logs_customer_idx
  ON customer_delivery_logs(lower(customer), delivery_date DESC);

-- Seed starter flow templates for KIIC & GIIC (idempotent)
INSERT INTO process_flow_templates (plant, code, name, description, is_default, sort_order) VALUES
  ('KIIC', 'PAINTED_STD', 'Flow Part Painted (Standar)', 'Alur standar part cat: Injection -> Laser -> Painting -> Assembly -> Customer', true, 1),
  ('KIIC', 'NON_PAINTED_STD', 'Flow Part Non-Painted (Polos)', 'Alur part tanpa painting: Injection -> Assembly -> Customer', false, 2),
  ('KIIC', 'SUBCON_INCOMING', 'Flow Sub-con / Incoming', 'Alur part dari supplier: Supplier -> Incoming -> Assembly -> Customer', false, 3),
  ('GIIC', 'PAINTED_STD', 'Flow Part Painted (Standar)', 'Alur standar part cat GIIC', true, 1),
  ('GIIC', 'NON_PAINTED_STD', 'Flow Part Non-Painted (Polos)', 'Alur part tanpa painting GIIC', false, 2)
ON CONFLICT DO NOTHING;

-- Populate starter stages for KIIC Painted template if empty
INSERT INTO process_flow_stages (template_id, stage_order, stage_label, working_area_id)
SELECT t.id, v.stage_order, v.stage_label, a.id
FROM process_flow_templates t
JOIN (VALUES
  (1, 'Injection', 'KIIC_INJ'),
  (2, 'Laser Scoring', 'KIIC_LGC'),
  (3, 'Painting & Buffing', 'KIIC_PNT'),
  (4, 'Assembly', 'KIIC_AS1'),
  (4, 'Assembly', 'KIIC_AS2'),
  (5, 'Customer', 'CUS_MMKI'),
  (5, 'Customer', 'SUP_SENOPATI')
) AS v(stage_order, stage_label, area_code) ON true
JOIN inspection_working_areas a ON upper(a.code) = v.area_code
WHERE t.plant = 'KIIC' AND t.code = 'PAINTED_STD'
  AND NOT EXISTS (SELECT 1 FROM process_flow_stages s WHERE s.template_id = t.id)
ON CONFLICT DO NOTHING;

-- Populate starter stages for KIIC Non-Painted template if empty
INSERT INTO process_flow_stages (template_id, stage_order, stage_label, working_area_id)
SELECT t.id, v.stage_order, v.stage_label, a.id
FROM process_flow_templates t
JOIN (VALUES
  (1, 'Injection', 'KIIC_INJ'),
  (2, 'Assembly', 'KIIC_AS1'),
  (2, 'Assembly', 'KIIC_AS2'),
  (3, 'Customer', 'CUS_MMKI'),
  (3, 'Customer', 'SUP_SENOPATI')
) AS v(stage_order, stage_label, area_code) ON true
JOIN inspection_working_areas a ON upper(a.code) = v.area_code
WHERE t.plant = 'KIIC' AND t.code = 'NON_PAINTED_STD'
  AND NOT EXISTS (SELECT 1 FROM process_flow_stages s WHERE s.template_id = t.id)
ON CONFLICT DO NOTHING;

-- Populate starter stages for KIIC Sub-con / Incoming template if empty
INSERT INTO process_flow_stages (template_id, stage_order, stage_label, working_area_id)
SELECT t.id, v.stage_order, v.stage_label, a.id
FROM process_flow_templates t
JOIN (VALUES
  (1, 'Supplier', 'SUP_FRINA'),
  (1, 'Supplier', 'SUP_MJI'),
  (2, 'Incoming', 'KIIC_INC'),
  (3, 'Assembly', 'KIIC_AS1'),
  (3, 'Assembly', 'KIIC_AS2'),
  (4, 'Customer', 'CUS_MMKI')
) AS v(stage_order, stage_label, area_code) ON true
JOIN inspection_working_areas a ON upper(a.code) = v.area_code
WHERE t.plant = 'KIIC' AND t.code = 'SUBCON_INCOMING'
  AND NOT EXISTS (SELECT 1 FROM process_flow_stages s WHERE s.template_id = t.id)
ON CONFLICT DO NOTHING;

-- Seed sensible default origin areas for NG groups on KIIC (idempotent)
INSERT INTO ng_type_origin_defaults (ng_type_id, plant, origin_area_id)
SELECT nt.id, 'KIIC', a.id
FROM ng_types nt
JOIN inspection_working_areas a ON (
  (nt.ng_group = 'Molding' AND upper(a.code) = 'KIIC_INJ')
  OR (nt.ng_group = 'Painting & Buffing' AND upper(a.code) = 'KIIC_PNT')
  OR (nt.ng_group = 'Laser' AND upper(a.code) = 'KIIC_LGC')
  OR (nt.ng_group IN ('Assembly', 'Fungsi & Assembly') AND upper(a.code) = 'KIIC_AS1')
)
ON CONFLICT DO NOTHING;

-- Permissions & Menu for Alur Q-Gate Chain (CRUD + Export, default granted to all non-Operator roles)
INSERT INTO permissions (key, label, permission_group) VALUES
  ('qgate_chain.view', 'Read: Melihat Alur Q-Gate Chain & analitik', 'qgate_chain'),
  ('qgate_chain.create', 'Create: Membuat template alur Q-Gate & input Delivery/Claim', 'qgate_chain'),
  ('qgate_chain.edit', 'Update: Mengatur drag-and-drop alur, assign Part & default area asal NG', 'qgate_chain'),
  ('qgate_chain.delete', 'Delete: Menghapus template alur Q-Gate & log Delivery', 'qgate_chain'),
  ('qgate_chain.export', 'Export: Ekspor laporan Q-Gate Chain', 'qgate_chain')
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    permission_group = EXCLUDED.permission_group;

INSERT INTO menu_registry (key, label, parent_key, route, sort_order, required_permission, is_active, is_available) VALUES
  ('qgate_chain.module', 'Alur Q-Gate Chain', NULL, '/qgate-chain', 68, 'qgate_chain.view', true, true)
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    route = EXCLUDED.route,
    sort_order = EXCLUDED.sort_order,
    required_permission = EXCLUDED.required_permission,
    is_active = true,
    is_available = true;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN (
  'qgate_chain.view', 'qgate_chain.create', 'qgate_chain.edit', 'qgate_chain.delete', 'qgate_chain.export'
)
WHERE NOT r.workstation_bound
  AND lower(r.name) NOT LIKE '%operator%'
ON CONFLICT DO NOTHING;

INSERT INTO role_menus (role_id, menu_key)
SELECT r.id, 'qgate_chain.module'
FROM roles r
WHERE NOT r.workstation_bound
  AND lower(r.name) NOT LIKE '%operator%'
ON CONFLICT DO NOTHING;
