-- The approved folder follows the semester. A pending link cannot receive files.
CREATE TABLE feedback_archive_settings (
  term_id TEXT NOT NULL REFERENCES terms(term_id),
  version INTEGER NOT NULL CHECK(version > 0),
  actor_id TEXT NOT NULL REFERENCES principals(principal_id),
  recorded_at TEXT NOT NULL,
  folder_id TEXT NOT NULL,
  verified INTEGER NOT NULL CHECK(verified IN (0,1)),
  PRIMARY KEY(term_id,version)
);
