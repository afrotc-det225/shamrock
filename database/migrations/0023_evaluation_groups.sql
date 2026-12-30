-- Preserve the OGV group roster with the exact LLAB staffing revision.
ALTER TABLE feedback_plans ADD COLUMN evaluation_groups TEXT NOT NULL DEFAULT '[]'
  CHECK(json_valid(evaluation_groups) AND json_type(evaluation_groups)='array');
