-- These tables are unavailable in production workflows. Abort the entire
-- migration if a retired table contains records that still need review.
CREATE TABLE shamrock_retirement_guard (
  ok INTEGER NOT NULL CHECK (ok = 1)
);
INSERT INTO shamrock_retirement_guard
SELECT EXISTS(SELECT 1 FROM system_control WHERE singleton=1 AND environment='production')
  AND NOT EXISTS(SELECT 1 FROM excusal_requests)
  AND NOT EXISTS(SELECT 1 FROM excusal_decisions)
  AND NOT EXISTS(SELECT 1 FROM notification_tasks)
  AND NOT EXISTS(SELECT 1 FROM owner_mail_cases)
  AND NOT EXISTS(SELECT 1 FROM owner_mail_attempts)
  AND NOT EXISTS(SELECT 1 FROM owner_mail_audit);
DROP TABLE notification_tasks;
DROP TABLE excusal_decisions;
DROP TABLE excusal_requests;
DROP TABLE owner_mail_audit;
DROP TABLE owner_mail_attempts;
DROP TABLE owner_mail_cases;

-- Retain the committed cutover maintenance receipt and audit. Only its
-- temporary SQL assertion was left behind.
DELETE FROM command_assertions
WHERE command_id='maintenance.cutover-fixture-cleanup.g2'
  AND EXISTS (
    SELECT 1 FROM admin_commands
    WHERE command_id=command_assertions.command_id AND operation='maintenance.removeFixture'
  )
  AND EXISTS (
    SELECT 1 FROM admin_audit_events
    WHERE command_id=command_assertions.command_id AND operation='maintenance.removeFixture'
  );
DROP TABLE shamrock_retirement_guard;
