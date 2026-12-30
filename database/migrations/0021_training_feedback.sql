-- Only pointers to original evaluator sheets belong in D1.
CREATE TABLE feedback_plans (
  term_id TEXT NOT NULL REFERENCES terms(term_id),
  event_id TEXT NOT NULL REFERENCES events(event_id),
  version INTEGER NOT NULL CHECK(version > 0),
  actor_id TEXT NOT NULL REFERENCES principals(principal_id),
  recorded_at TEXT NOT NULL,
  evaluators TEXT NOT NULL CHECK(json_valid(evaluators)),
  opportunities TEXT NOT NULL CHECK(json_valid(opportunities)),
  PRIMARY KEY(term_id,event_id,version)
);

CREATE TABLE feedback_photos (
  photo_id TEXT PRIMARY KEY,
  term_id TEXT NOT NULL REFERENCES terms(term_id),
  event_id TEXT NOT NULL REFERENCES events(event_id),
  actor_id TEXT NOT NULL REFERENCES principals(principal_id),
  digest TEXT NOT NULL,
  drive_id TEXT NOT NULL UNIQUE,
  reserved_at TEXT NOT NULL,
  archived_at TEXT,
  UNIQUE(term_id,event_id,digest)
);

CREATE TABLE feedback_submissions (
  submission_id TEXT PRIMARY KEY,
  term_id TEXT NOT NULL REFERENCES terms(term_id),
  event_id TEXT NOT NULL REFERENCES events(event_id),
  actor_id TEXT NOT NULL REFERENCES principals(principal_id),
  submitted_at TEXT NOT NULL,
  digest TEXT NOT NULL
);
CREATE INDEX feedback_semester ON feedback_submissions(term_id,event_id);

CREATE TABLE feedback_entries (
  entry_id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES feedback_submissions(submission_id),
  photo_id TEXT REFERENCES feedback_photos(photo_id),
  person_id TEXT NOT NULL REFERENCES people(person_id),
  objectives TEXT NOT NULL CHECK(json_valid(objectives)),
  comment TEXT NOT NULL CHECK(length(comment) BETWEEN 1 AND 1200),
  version INTEGER NOT NULL CHECK(version > 0),
  withdrawn INTEGER NOT NULL CHECK(withdrawn IN (0,1))
);
CREATE INDEX feedback_recipient ON feedback_entries(person_id,submission_id);
CREATE INDEX feedback_sheet ON feedback_entries(photo_id);

-- Keep prior versions only in the restricted audit history.
CREATE TABLE feedback_corrections (
  entry_id TEXT NOT NULL REFERENCES feedback_entries(entry_id),
  version INTEGER NOT NULL,
  actor_id TEXT NOT NULL REFERENCES principals(principal_id),
  recorded_at TEXT NOT NULL,
  previous_person_id TEXT NOT NULL REFERENCES people(person_id),
  previous_objectives TEXT NOT NULL,
  previous_comment TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('correct','withdraw')),
  PRIMARY KEY(entry_id,version)
);
