-- Each revision snapshots staffing alongside the evaluator and TO plan.
ALTER TABLE feedback_plans ADD COLUMN roles TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(roles) AND json_type(roles)='object');
-- All earlier plans were explicit OGV saves. New staffing-only plans can
-- carry proposed TOs without counting them as confirmed training targets.
ALTER TABLE feedback_plans ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 1 CHECK(confirmed IN (0,1));
