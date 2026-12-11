CREATE TABLE league_groups (
  league_id TEXT PRIMARY KEY NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  group_did TEXT NOT NULL
);

CREATE INDEX league_groups_by_group ON league_groups (group_did);
