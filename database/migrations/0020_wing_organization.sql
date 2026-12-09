-- Revisions are retained for review. Chart positions are display metadata and
-- do not grant authority, change Directory roles or move Flight memberships.
CREATE TABLE wing_organization_revisions (
  generation INTEGER NOT NULL,
  version INTEGER NOT NULL CHECK(version > 0),
  request_id TEXT NOT NULL,
  term_id TEXT NOT NULL REFERENCES terms(term_id),
  actor_id TEXT NOT NULL REFERENCES principals(principal_id),
  recorded_at TEXT NOT NULL,
  positions_json TEXT NOT NULL CHECK(json_valid(positions_json)),
  PRIMARY KEY(generation,version),
  UNIQUE(generation,request_id)
);
