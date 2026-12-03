CREATE TABLE inspection_working_areas (
  id SERIAL PRIMARY KEY,
  code VARCHAR(50) NOT NULL CHECK (code = btrim(code) AND length(code) > 0),
  name VARCHAR(150) NOT NULL CHECK (name = btrim(name) AND length(name) > 0),
  area_type VARCHAR(20) NOT NULL DEFAULT 'internal' CHECK (area_type IN ('internal', 'external')),
  plant VARCHAR(30) NOT NULL DEFAULT 'KIIC',
  source_check_areas TEXT[] NOT NULL DEFAULT '{}',
  part_scope_mode VARCHAR(20) NOT NULL DEFAULT 'mapped' CHECK (part_scope_mode IN ('mapped', 'all_active')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX inspection_working_areas_code_ci ON inspection_working_areas(lower(code));
CREATE UNIQUE INDEX inspection_working_areas_name_ci ON inspection_working_areas(lower(name));

INSERT INTO inspection_working_areas (code, name, area_type, plant, source_check_areas, part_scope_mode, sort_order) VALUES
  ('KIIC_INC', 'KIIC Incoming Floor', 'internal', 'KIIC', ARRAY['INC'], 'mapped', 1),
  ('KIIC_AS1', 'KIIC Assembly 1st Floor', 'internal', 'KIIC', ARRAY['AS1'], 'mapped', 2),
  ('KIIC_AS2', 'KIIC Assy and Bulb 2nd Floor', 'internal', 'KIIC', ARRAY['AS2'], 'mapped', 3),
  ('KIIC_PNT', 'KIIC Painting and Buffing Floor', 'internal', 'KIIC', ARRAY['PNT'], 'mapped', 4),
  ('KIIC_INJ', 'KIIC Injection Floor', 'internal', 'KIIC', ARRAY['INJ'], 'mapped', 5),
  ('KIIC_LGC', 'KIIC Laser Scoring Floor', 'internal', 'KIIC', ARRAY['LGC'], 'mapped', 6),
  ('SUP_FRINA', 'PT. Frina', 'external', 'SUPPLIER', ARRAY[]::text[], 'all_active', 7),
  ('SUP_MJI', 'PT. MJI', 'external', 'SUPPLIER', ARRAY[]::text[], 'all_active', 8),
  ('SUP_SENOPATI', 'PT. Senopati', 'external', 'CUSTOMER', ARRAY['DCT'], 'mapped', 9),
  ('CUS_MMKI', 'PT. MMKI', 'external', 'CUSTOMER', ARRAY[]::text[], 'mapped', 10);

ALTER TABLE role_area_scopes
  ADD COLUMN IF NOT EXISTS working_area_id INTEGER REFERENCES inspection_working_areas(id) ON DELETE RESTRICT;

UPDATE role_area_scopes s
SET working_area_id = a.id
FROM inspection_working_areas a
WHERE lower(s.area_reference) = lower(a.name)
  AND s.working_area_id IS NULL;

CREATE TABLE inspection_shifts (
  id SERIAL PRIMARY KEY,
  code VARCHAR(50) NOT NULL CHECK (code = btrim(code) AND length(code) > 0),
  name VARCHAR(100) NOT NULL CHECK (name = btrim(name) AND length(name) > 0),
  start_time VARCHAR(10),
  end_time VARCHAR(10),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX inspection_shifts_code_ci ON inspection_shifts(lower(code));
CREATE UNIQUE INDEX inspection_shifts_name_ci ON inspection_shifts(lower(name));

INSERT INTO inspection_shifts (code, name, start_time, end_time, sort_order) VALUES
  ('DAY', 'Day Shift', '07:30', '16:30', 1),
  ('NIGHT', 'Night Shift', '19:30', '04:30', 2);

CREATE TABLE inspection_types (
  id SERIAL PRIMARY KEY,
  code VARCHAR(50) NOT NULL CHECK (code = btrim(code) AND length(code) > 0),
  name VARCHAR(150) NOT NULL CHECK (name = btrim(name) AND length(name) > 0),
  category VARCHAR(20) NOT NULL DEFAULT 'initial' CHECK (category IN ('initial', 'recheck')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX inspection_types_code_ci ON inspection_types(lower(code));
CREATE UNIQUE INDEX inspection_types_name_ci ON inspection_types(lower(name));

INSERT INTO inspection_types (code, name, category, sort_order) VALUES
  ('INIT_INTERNAL', 'Initial Check at Internal KIIC', 'initial', 1),
  ('INIT_SUPPLIER', 'Initial Check at Supplier', 'initial', 2),
  ('RECHECK_CUSTOMER', 'Re-Check at Customer', 'recheck', 3),
  ('RECHECK_LOGISTIC', 'Re-Check at Logistic', 'recheck', 4);

CREATE TABLE inspection_methods (
  id SERIAL PRIMARY KEY,
  code VARCHAR(50) NOT NULL CHECK (code = btrim(code) AND length(code) > 0),
  name VARCHAR(100) NOT NULL CHECK (name = btrim(name) AND length(name) > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX inspection_methods_code_ci ON inspection_methods(lower(code));
CREATE UNIQUE INDEX inspection_methods_name_ci ON inspection_methods(lower(name));

INSERT INTO inspection_methods (code, name, sort_order) VALUES
  ('100_PCT', '100% Check', 1),
  ('SAMPLING', 'Sampling Check', 2),
  ('SME', 'SME Check', 3);

CREATE TABLE ng_types (
  id SERIAL PRIMARY KEY,
  code VARCHAR(80) NOT NULL CHECK (code = btrim(code) AND length(code) > 0),
  name VARCHAR(150) NOT NULL CHECK (name = btrim(name) AND length(name) > 0),
  ng_group VARCHAR(100) NOT NULL DEFAULT 'Umum',
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ng_types_code_ci ON ng_types(lower(code));
CREATE UNIQUE INDEX ng_types_name_ci ON ng_types(lower(name));

INSERT INTO ng_types (code, name, ng_group, sort_order) VALUES
  ('ABSORB', 'Absorb', 'Umum', 1),
  ('BARCODE_NG', 'Barcode NG', 'Label & Barcode', 2),
  ('BARCODE_WRONG', 'Barcode Wrong', 'Label & Barcode', 3),
  ('BLACK_DOT', 'Black Dot', 'Appearance', 4),
  ('BLISTER', 'Blister', 'Appearance', 5),
  ('BROKEN', 'Broken', 'Kerusakan Fisik', 6),
  ('BROKEN_BOX', 'Broken Box', 'Packaging', 7),
  ('BUBBLE', 'Bubble', 'Appearance', 8),
  ('BUFFING_MARK', 'Buffing Mark', 'Painting & Buffing', 9),
  ('BURRY', 'Burry', 'Molding', 10),
  ('BURRY_PARTING_LINE', 'Burry Parting Line', 'Molding', 11),
  ('CLOUDY', 'Cloudy', 'Appearance', 12),
  ('CONTAMINATION', 'Contamination', 'Appearance', 13),
  ('CRACK', 'Crack', 'Kerusakan Fisik', 14),
  ('DEFORM', 'Deform', 'Dimensi & Bentuk', 15),
  ('DENTED', 'Dented', 'Kerusakan Fisik', 16),
  ('DIMENSION_OUT_OF_SPEC', 'Dimension Out Of Spec', 'Dimensi & Bentuk', 17),
  ('DIRTY_BOX', 'Dirty Box', 'Packaging', 18),
  ('DIRTY_DUST', 'Dirty Dust', 'Appearance', 19),
  ('DIRTY_GLUE', 'Dirty Glue', 'Assembly', 20),
  ('DIRTY_MARKING', 'Dirty Marking', 'Label & Barcode', 21),
  ('DISCOLOUR', 'Discolour', 'Appearance', 22),
  ('DOUBLE_LASER', 'Double Laser', 'Laser', 23),
  ('DUST', 'Dust', 'Appearance', 24),
  ('EJECTOR_MARK', 'Ejector Mark', 'Molding', 25),
  ('FIBER', 'Fiber', 'Appearance', 26),
  ('FINGER_MARK', 'Finger Mark', 'Appearance', 27),
  ('FLEX', 'Flex', 'Molding', 28),
  ('FLOW_MARK', 'Flow Mark', 'Molding', 29),
  ('GAP', 'Gap', 'Assembly', 30),
  ('GAS_MARK', 'Gas Mark', 'Molding', 31),
  ('GATE_NOT_CUT', 'Gate Not Cut', 'Molding', 32),
  ('GATE_NOT_SMOOTH', 'Gate Not Smooth', 'Molding', 33),
  ('GLOSSY', 'Glossy', 'Appearance', 34),
  ('HAIR_MARK', 'Hair Mark', 'Appearance', 35),
  ('LASER_MARK', 'Laser Mark', 'Laser', 36),
  ('MISALIGNED_LASER', 'Misaligned Laser', 'Laser', 37),
  ('MIXING', 'Mixing', 'Proses & Material', 38),
  ('NOISE', 'Noise', 'Fungsi & Assembly', 39),
  ('OIL_MARK', 'Oil Mark', 'Appearance', 40),
  ('ORANGE_PEEL', 'Orange Peel', 'Painting & Buffing', 41),
  ('OVER_BURNING', 'Over Burning', 'Laser', 42),
  ('OVER_CUT', 'Over Cut', 'Molding', 43),
  ('OVER_FLOWING', 'Over Flowing', 'Molding', 44),
  ('OVER_PAINT', 'Over Paint', 'Painting & Buffing', 45),
  ('OVER_WEIGHT', 'Over Weight', 'Dimensi & Bentuk', 46),
  ('OVERPACK', 'Overpack', 'Packaging', 47),
  ('PAINTING_ROUGH', 'Painting Rough', 'Painting & Buffing', 48),
  ('PAINTING_THIN', 'Painting Thin', 'Painting & Buffing', 49),
  ('PEEL_OFF', 'Peel Off', 'Painting & Buffing', 50),
  ('PIN_MARK', 'Pin Mark', 'Molding', 51),
  ('POPPING', 'Popping', 'Painting & Buffing', 52),
  ('QTY_NOT_COMPLETED', 'QTY Not Completed', 'Packaging', 53),
  ('SAGGING', 'Sagging', 'Painting & Buffing', 54),
  ('SAGING', 'Saging', 'Painting & Buffing', 55),
  ('SANDING_MARK', 'Sanding Mark', 'Painting & Buffing', 56),
  ('SCRATCH', 'Scratch', 'Appearance', 57),
  ('SHINING', 'Shining', 'Appearance', 58),
  ('SHORTSHOT', 'Shortshot', 'Molding', 59),
  ('SILVER_MARK', 'Silver Mark', 'Molding', 60),
  ('SINK_MARK', 'Sink Mark', 'Molding', 61),
  ('SKIP_PROCESS', 'Skip Process', 'Proses & Material', 62),
  ('START_LOT', 'Start Lot', 'Proses & Material', 63),
  ('UNCOMPLETED_ASSY', 'Uncompleted Assy', 'Assembly', 64),
  ('UNDER_WEIGHT', 'Under Weight', 'Dimensi & Bentuk', 65),
  ('UNDERCUT', 'Undercut', 'Molding', 66),
  ('UNPAINTED', 'Unpainted', 'Painting & Buffing', 67),
  ('UNPROPER_ASSY', 'Unproper Assy', 'Assembly', 68),
  ('UNSMOOTH', 'Unsmooth', 'Appearance', 69),
  ('WELD_LINE', 'Weld Line', 'Molding', 70),
  ('WHITE_MARK', 'White Mark', 'Appearance', 71),
  ('WRINKLE', 'Wrinkle', 'Painting & Buffing', 72),
  ('WRONG_TAG', 'Wrong Tag', 'Label & Barcode', 73);

CREATE TABLE part_variants (
  id SERIAL PRIMARY KEY,
  part_number TEXT NOT NULL CHECK (length(btrim(part_number)) > 0),
  check_area_code VARCHAR(50) NOT NULL CHECK (check_area_code = btrim(check_area_code) AND length(check_area_code) > 0),
  material_description TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  product_type TEXT NOT NULL DEFAULT '',
  manufactured_by TEXT NOT NULL DEFAULT '',
  customer TEXT NOT NULL DEFAULT '',
  delivery_by TEXT NOT NULL DEFAULT '',
  supplier_name TEXT NOT NULL DEFAULT '',
  supplier_nick_name TEXT NOT NULL DEFAULT '',
  unique_code TEXT NOT NULL CHECK (length(btrim(unique_code)) > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX part_variants_unique_code_ci ON part_variants(lower(unique_code));
CREATE INDEX part_variants_pn_ci ON part_variants(lower(part_number));
CREATE INDEX part_variants_check_area_active ON part_variants(check_area_code, is_active);

CREATE TABLE part_variant_areas (
  part_variant_id INTEGER NOT NULL REFERENCES part_variants(id) ON DELETE CASCADE,
  working_area_id INTEGER NOT NULL REFERENCES inspection_working_areas(id) ON DELETE CASCADE,
  PRIMARY KEY (part_variant_id, working_area_id)
);
CREATE INDEX part_variant_areas_area_idx ON part_variant_areas(working_area_id, part_variant_id);

CREATE TABLE part_barcode_aliases (
  id SERIAL PRIMARY KEY,
  part_variant_id INTEGER NOT NULL REFERENCES part_variants(id) ON DELETE CASCADE,
  barcode_value TEXT NOT NULL CHECK (length(btrim(barcode_value)) > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX part_barcode_aliases_val_ci ON part_barcode_aliases(lower(barcode_value)) WHERE is_active;

CREATE TABLE master_import_operations (
  operation_id UUID PRIMARY KEY,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  import_target VARCHAR(50) NOT NULL CHECK (import_target IN ('parts', 'ng_types')),
  request_hash TEXT NOT NULL,
  inserted_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX master_import_actor_completed ON master_import_operations(actor_user_id, completed_at DESC);

UPDATE menu_registry SET is_available = true WHERE key = 'master';
