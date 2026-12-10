CREATE TABLE checkins_new (
  id          TEXT PRIMARY KEY,
  uri         TEXT NOT NULL UNIQUE,
  author_did  TEXT NOT NULL,
  period      TEXT NOT NULL CHECK (period IN ('weekly', 'monthly', 'quarterly')),
  league_id   TEXT,                               -- NULL for private check-ins
  round       INTEGER,                            -- weekly only
  goal_id     TEXT NOT NULL,
  mood        TEXT CHECK (mood IN ('onTrack', 'mixed', 'offTrack')),
  text        TEXT NOT NULL,
  links       TEXT NOT NULL DEFAULT '[]',         -- JSON array of strings
  images      TEXT NOT NULL DEFAULT '[]',         -- JSON array of URLs
  created_at  TEXT NOT NULL,
  CHECK (
    (period = 'weekly' AND league_id IS NOT NULL AND round IS NOT NULL)
    OR (league_id IS NULL AND round IS NULL)
  )
);
INSERT INTO checkins_new SELECT * FROM checkins_index;
DROP TABLE checkins_index;
ALTER TABLE checkins_new RENAME TO checkins_index;

-- One weekly check-in per author per league per round.
CREATE UNIQUE INDEX checkins_one_per_round
  ON checkins_index (league_id, round, author_did) WHERE period = 'weekly';
CREATE INDEX checkins_goal ON checkins_index (goal_id, created_at);
CREATE INDEX checkins_author ON checkins_index (author_did, period, created_at);

CREATE TRIGGER checkins_index_deleted_league BEFORE INSERT ON checkins_index
WHEN EXISTS (SELECT 1 FROM league_deletions WHERE league_id = NEW.league_id)
BEGIN
  SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed');
END;
