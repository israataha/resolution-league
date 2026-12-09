-- Resolution League app database (Cloudflare D1 / SQLite).
-- Timestamps are ISO 8601 UTC text ("2027-01-04T00:00:00.000Z"); they sort correctly as text.
-- Booleans are 0/1. D1 enforces foreign keys; the test adapter turns them on too.
--
-- AUTHORITATIVE tables (never on atproto, cannot be rebuilt): ballots, invites.
-- Also authoritative: leagues, league_members, round_schedules (league index and admin choices).
-- INDEX/CACHE tables (safe to drop and rebuild from atproto): goals_index, checkins_index,
-- awards_index, actors. Nothing authoritative references them, on purpose.

-- ---------- league index + membership ----------

CREATE TABLE leagues (
  id             TEXT PRIMARY KEY,
  uri            TEXT NOT NULL UNIQUE,            -- the league's atproto Space URI
  name           TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  icon           TEXT,
  duration       TEXT NOT NULL CHECK (duration IN ('month', 'quarter', 'annual')),
  mode           TEXT NOT NULL CHECK (mode IN ('theme', 'ownGoals')),
  theme_id       TEXT,
  theme_name     TEXT,
  theme_icon     TEXT,
  theme_category TEXT,
  shared_goal    TEXT,                            -- theme leagues: the goal everyone shares
  visibility     TEXT NOT NULL CHECK (visibility IN ('open', 'inviteOnly')),
  starts_at      TEXT NOT NULL,                   -- round 1 starts here
  ends_at        TEXT NOT NULL,                   -- starts_at + round count weeks
  admin_did      TEXT NOT NULL,                   -- creator = Space authority = admin
  member_count   INTEGER NOT NULL DEFAULT 0,      -- denormalised; kept in step by the join batch
  created_at     TEXT NOT NULL,
  CHECK (mode <> 'theme' OR theme_id IS NOT NULL)
);
CREATE INDEX leagues_open ON leagues (visibility, duration, starts_at);
CREATE INDEX leagues_admin ON leagues (admin_did);

CREATE TABLE league_members (
  league_id      TEXT NOT NULL REFERENCES leagues (id) ON DELETE CASCADE,
  did            TEXT NOT NULL,
  membership_uri TEXT NOT NULL,
  invite_code    TEXT,                            -- how they got in, if by invite
  joined_at      TEXT NOT NULL,
  PRIMARY KEY (league_id, did)
);
CREATE INDEX league_members_did ON league_members (did);

-- ---------- admin-chosen round times (rounds without a row use the defaults) ----------

CREATE TABLE round_schedules (
  league_id        TEXT NOT NULL REFERENCES leagues (id) ON DELETE CASCADE,
  round            INTEGER NOT NULL CHECK (round >= 1),
  checkin_due_at   TEXT NOT NULL,
  voting_closes_at TEXT NOT NULL,
  set_by           TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  PRIMARY KEY (league_id, round),
  CHECK (voting_closes_at > checkin_due_at)
);

-- ---------- invites (never on atproto) ----------

CREATE TABLE invites (
  code       TEXT PRIMARY KEY,
  league_id  TEXT NOT NULL REFERENCES leagues (id) ON DELETE CASCADE,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT,                                -- NULL = never
  use_count  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX invites_league ON invites (league_id);

-- ---------- ballots (never on atproto; hidden until the round closes) ----------

-- first/second/third are check-in ids. No foreign key: the check-in index is rebuildable
-- and ballots must survive a rebuild.
CREATE TABLE ballots (
  league_id  TEXT NOT NULL REFERENCES leagues (id) ON DELETE CASCADE,
  round      INTEGER NOT NULL CHECK (round >= 1),
  voter_did  TEXT NOT NULL,
  first      TEXT NOT NULL,
  second     TEXT NOT NULL,
  third      TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (league_id, round, voter_did),      -- one ballot per voter per round
  CHECK (first <> second AND first <> third AND second <> third)
);

-- ---------- INDEX / CACHE: rebuildable from atproto records ----------

CREATE TABLE goals_index (
  id          TEXT PRIMARY KEY,
  uri         TEXT NOT NULL UNIQUE,               -- the goal record's URI
  owner_did   TEXT NOT NULL,
  league_id   TEXT,                               -- NULL = private goal
  period      TEXT NOT NULL CHECK (period IN ('weekly', 'monthly', 'quarterly', 'annual')),
  text        TEXT NOT NULL,
  category    TEXT,
  starts_at   TEXT NOT NULL,
  ends_at     TEXT,                               -- NULL while current
  supersedes  TEXT,                               -- id of the goal this replaced
  parent_id   TEXT,                               -- the goal one level up
  created_at  TEXT NOT NULL
);
-- At most one current goal per owner + league (or private) + period.
CREATE UNIQUE INDEX goals_one_current
  ON goals_index (owner_did, COALESCE(league_id, ''), period) WHERE ends_at IS NULL;
CREATE INDEX goals_owner ON goals_index (owner_did, period);
CREATE INDEX goals_league ON goals_index (league_id, period) WHERE ends_at IS NULL;
CREATE INDEX goals_supersedes ON goals_index (supersedes);

CREATE TABLE checkins_index (
  id          TEXT PRIMARY KEY,
  uri         TEXT NOT NULL UNIQUE,
  author_did  TEXT NOT NULL,
  period      TEXT NOT NULL CHECK (period IN ('weekly', 'monthly', 'quarterly')),
  league_id   TEXT,                               -- weekly only; monthly/quarterly are private
  round       INTEGER,                            -- weekly only
  goal_id     TEXT NOT NULL,
  mood        TEXT CHECK (mood IN ('onTrack', 'mixed', 'offTrack')),
  text        TEXT NOT NULL,
  links       TEXT NOT NULL DEFAULT '[]',         -- JSON array of strings
  images      TEXT NOT NULL DEFAULT '[]',         -- JSON array of URLs
  created_at  TEXT NOT NULL,
  CHECK (
    (period = 'weekly' AND league_id IS NOT NULL AND round IS NOT NULL)
    OR (period <> 'weekly' AND league_id IS NULL AND round IS NULL)
  )
);
-- One weekly check-in per author per league per round.
CREATE UNIQUE INDEX checkins_one_per_round
  ON checkins_index (league_id, round, author_did) WHERE period = 'weekly';
CREATE INDEX checkins_goal ON checkins_index (goal_id, created_at);
CREATE INDEX checkins_author ON checkins_index (author_did, period, created_at);

CREATE TABLE awards_index (
  id          TEXT PRIMARY KEY,
  uri         TEXT NOT NULL UNIQUE,
  league_id   TEXT NOT NULL,
  subject_did TEXT NOT NULL,
  title       TEXT NOT NULL,
  description TEXT,
  awarded_at  TEXT NOT NULL
);
CREATE INDEX awards_subject ON awards_index (subject_did, awarded_at);
CREATE INDEX awards_league ON awards_index (league_id, awarded_at);

CREATE TABLE actors (
  did          TEXT PRIMARY KEY,
  handle       TEXT NOT NULL,
  display_name TEXT,
  avatar       TEXT,
  description  TEXT,
  pronouns     TEXT,
  fetched_at   TEXT NOT NULL
);
