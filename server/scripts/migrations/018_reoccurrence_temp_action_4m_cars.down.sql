-- 018_reoccurrence_temp_action_4m_cars.down.sql
DELETE FROM role_menus WHERE menu_key IN ('reoccurrence.monitor', 'cars.module');
DELETE FROM menu_registry WHERE key IN ('reoccurrence.monitor', 'cars.module');
DELETE FROM role_permissions WHERE permission_id IN (
  SELECT id FROM permissions WHERE key IN (
    'reoccurrence.view', 'reoccurrence.export', 'inspection.temp_action',
    'cars.view', 'cars.manage', 'cars.template'
  )
);
DELETE FROM permissions WHERE key IN (
  'reoccurrence.view', 'reoccurrence.export', 'inspection.temp_action',
  'cars.view', 'cars.manage', 'cars.template'
);

DROP TABLE IF EXISTS cars_report_attachments;
DROP TABLE IF EXISTS cars_reports;
DROP TABLE IF EXISTS cars_templates;
DROP TABLE IF EXISTS inspection_temporary_action_photos;
DROP TABLE IF EXISTS inspection_temporary_actions;

ALTER TABLE trouble_registrations
  DROP COLUMN IF EXISTS effectiveness_notes,
  DROP COLUMN IF EXISTS effectiveness_checks,
  DROP COLUMN IF EXISTS doc_updates_other,
  DROP COLUMN IF EXISTS doc_updates,
  DROP COLUMN IF EXISTS yokotenkai_notes,
  DROP COLUMN IF EXISTS lesson_learned_actual_date,
  DROP COLUMN IF EXISTS lesson_learned_target_date,
  DROP COLUMN IF EXISTS cm_adoption_actual_date,
  DROP COLUMN IF EXISTS cm_adoption_target_date,
  DROP COLUMN IF EXISTS cars_return_actual_date,
  DROP COLUMN IF EXISTS cars_return_target_date,
  DROP COLUMN IF EXISTS containment_actual_date,
  DROP COLUMN IF EXISTS containment_target_at,
  DROP COLUMN IF EXISTS four_m_etc,
  DROP COLUMN IF EXISTS four_m_factors,
  DROP COLUMN IF EXISTS kind_of_problem_etc,
  DROP COLUMN IF EXISTS kind_of_problem,
  DROP COLUMN IF EXISTS repeated_problem_count,
  DROP COLUMN IF EXISTS repeated_claim_count,
  DROP COLUMN IF EXISTS outflow_inspector_soy,
  DROP COLUMN IF EXISTS outflow_inspector_name,
  DROP COLUMN IF EXISTS finding_inspector_soy,
  DROP COLUMN IF EXISTS finding_inspector_name,
  DROP COLUMN IF EXISTS prod_operator_position,
  DROP COLUMN IF EXISTS prod_operator_name,
  DROP COLUMN IF EXISTS production_shift,
  DROP COLUMN IF EXISTS production_date,
  DROP COLUMN IF EXISTS occurance_process,
  DROP COLUMN IF EXISTS occurance_place;
