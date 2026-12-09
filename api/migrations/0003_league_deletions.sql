-- Keep the authority and Space reference until remote deletion is confirmed.
CREATE TABLE league_deletions (
  league_id TEXT PRIMARY KEY,
  admin_did TEXT NOT NULL,
  space_uri TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0
);

-- In-flight mutations can reach their index write after the deletion transaction.
CREATE TRIGGER goals_index_deleted_league BEFORE INSERT ON goals_index
WHEN EXISTS (SELECT 1 FROM league_deletions WHERE league_id = NEW.league_id)
BEGIN
  SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed');
END;

-- In-flight mutations can reach their index write after the deletion transaction.
CREATE TRIGGER awards_index_deleted_league BEFORE INSERT ON awards_index
WHEN EXISTS (SELECT 1 FROM league_deletions WHERE league_id = NEW.league_id)
BEGIN
  SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed');
END;

-- In-flight mutations can reach their index write after the deletion transaction.
CREATE TRIGGER checkins_index_deleted_league BEFORE INSERT ON checkins_index
WHEN EXISTS (SELECT 1 FROM league_deletions WHERE league_id = NEW.league_id)
BEGIN
  SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed');
END;

CREATE TRIGGER leagues_deleted_id BEFORE INSERT ON leagues
WHEN EXISTS (SELECT 1 FROM league_deletions WHERE league_id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'Previously deleted league id');
END;
