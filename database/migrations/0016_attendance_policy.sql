-- Preserve the current all-active-cadets Secondary PT default. No roster/fact rewrite.
CREATE TABLE operational_attendance_policy (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  version INTEGER NOT NULL CHECK(version>0),
  poc_secondary_required INTEGER NOT NULL CHECK(poc_secondary_required IN(0,1)),
  updated_by_command TEXT REFERENCES admin_commands(command_id),
  updated_at TEXT
);
INSERT INTO operational_attendance_policy VALUES(1,1,1,NULL,NULL);
