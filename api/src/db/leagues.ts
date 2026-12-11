// League index and membership.

import type * as C from '../contract';
import type { CustomSchedule } from '../rounds';
import { ROUND_COUNT, actorColumns, joinedActor, type JoinedActor, type LeagueRow, type MemberRow } from './rows';
import { all, first, likeEscape, mapDbError, nullable, run, stmt, DbNotFoundError, type Db } from './types';
import { getInvite } from './invites';

const WEEK = 7 * 24 * 60 * 60 * 1000;

export interface NewLeague {
  schedules?: CustomSchedule[];
  groupDid?: string;
  id: string;
  uri: string;
  name: string;
  description?: string;
  icon?: string;
  duration: C.Duration;
  mode: C.LeagueMode;
  theme?: C.Theme;
  visibility: C.Visibility;
  startsAt: string;
  adminDid: string;
  /** The admin's own membership record. */
  membershipUri: string;
  createdAt?: string;
}

/** Creates the league and the admin's membership in one batch. */
export async function insertLeague(db: Db, l: NewLeague): Promise<void> {
  const createdAt = l.createdAt ?? new Date().toISOString();
  const endsAt = new Date(Date.parse(l.startsAt) + ROUND_COUNT[l.duration] * WEEK).toISOString();
  try {
    const writes = [
      stmt(
        db,
        `INSERT INTO leagues (id, uri, name, description, icon, duration, mode, theme_id, theme_name, theme_icon, theme_category,
           shared_goal, visibility, starts_at, ends_at, admin_did, member_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        l.id, l.uri, l.name, l.description ?? '', nullable(l.icon), l.duration, l.mode,
        nullable(l.theme?.id), nullable(l.theme?.name), nullable(l.theme?.icon), nullable(l.theme?.category),
        nullable(l.theme?.sharedGoal), l.visibility, l.startsAt, endsAt, l.adminDid, createdAt,
      ),
      stmt(db, `INSERT INTO league_members (league_id, did, membership_uri, joined_at) VALUES (?, ?, ?, ?)`, l.id, l.adminDid, l.membershipUri, createdAt),
    ];
    if (l.groupDid) {
      writes.push(stmt(db, 'INSERT INTO league_groups (league_id, group_did) VALUES (?, ?)', l.id, l.groupDid));
    }
    if (l.schedules?.length) {
      const deadlines = l.schedules.map(schedule => ({
        checkin: new Date(schedule.checkinDueAt).toISOString(),
        voting: new Date(schedule.votingClosesAt).toISOString(),
      }));
      writes.push(stmt(db, `INSERT INTO round_schedules (league_id, round, checkin_due_at, voting_closes_at, set_by, updated_at)
        SELECT ?, key + 1, json_extract(value, '$.checkin'), json_extract(value, '$.voting'), ?, ?
        FROM json_each(?)`, l.id, l.adminDid, createdAt, JSON.stringify(deadlines)));
    }
    await db.batch(writes);
  } catch (e) {
    mapDbError(e, 'A league with that id already exists.');
  }
}

export const getLeague = (db: Db, id: string) => first<LeagueRow>(db, `SELECT * FROM leagues WHERE id = ?`, id);

/** Every league the person is in, soonest start first (Home filters out finished ones using ends_at). */
export const listLeaguesForMember = (db: Db, did: string) =>
  all<LeagueRow>(
    db,
    `SELECT l.* FROM leagues l JOIN league_members m ON m.league_id = l.id WHERE m.did = ? ORDER BY l.starts_at, l.name`,
    did,
  );

export interface OpenLeagueQuery {
  /** Exclude leagues this person is already in. */
  excludeMemberDid?: string;
  q?: string;
  duration?: C.Duration;
  /** Only leagues that end after this time (hides finished leagues). */
  endsAfter?: string;
  limit?: number;
}

export function listOpenLeagues(db: Db, o: OpenLeagueQuery = {}) {
  const like = o.q?.trim() ? `%${likeEscape(o.q.trim())}%` : null;
  return all<LeagueRow>(
    db,
    `SELECT l.* FROM leagues l
     WHERE l.visibility = 'open'
       AND (?1 IS NULL OR l.duration = ?1)
       AND (?2 IS NULL OR l.name LIKE ?2 ESCAPE '\\' OR l.description LIKE ?2 ESCAPE '\\' OR l.theme_name LIKE ?2 ESCAPE '\\')
       AND (?3 IS NULL OR l.ends_at > ?3)
       AND (?4 IS NULL OR NOT EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = l.id AND m.did = ?4))
     ORDER BY l.starts_at, l.name
     LIMIT ?5`,
    nullable(o.duration), like, nullable(o.endsAfter), nullable(o.excludeMemberDid), Math.min(o.limit ?? 50, 200),
  );
}

export function listUpcomingGroupLeagues(db: Db, groupDids: string[], viewerDid: string, now: string, excludeJoined = false) {
  if (!groupDids.length) return Promise.resolve([]);
  return all<LeagueRow & { group_did: string; joined: 0 | 1 }>(db,
    `SELECT l.*, g.group_did, EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = l.id AND m.did = ?1) AS joined
     FROM league_groups g JOIN leagues l ON l.id = g.league_id
     WHERE g.group_did IN (SELECT value FROM json_each(?2))
       AND l.visibility = 'open' AND l.starts_at > ?3
       AND (?4 = 0 OR NOT EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = l.id AND m.did = ?1))
     ORDER BY l.starts_at, l.name LIMIT 50`,
    viewerDid, JSON.stringify(groupDids), now, Number(excludeJoined),
  );
}

// ---------- members ----------

export interface MemberWithActor extends MemberRow, JoinedActor {}

export interface LeagueMemberRow {
  did: string;
  actor: C.Actor;
  membershipUri: string;
  joinedAt: string;
}

/** Members in join order (the admin first), with cached profiles where we have them. */
export async function listMembers(db: Db, leagueId: string): Promise<LeagueMemberRow[]> {
  const rows = await all<MemberWithActor>(
    db,
    `SELECT m.*, ${actorColumns('a', 'm')} FROM league_members m LEFT JOIN actors a ON a.did = m.did
     WHERE m.league_id = ? ORDER BY m.joined_at, m.did`,
    leagueId,
  );
  return rows.map((r) => ({ did: r.did, actor: joinedActor(r.did, r, 'm'), membershipUri: r.membership_uri, joinedAt: r.joined_at }));
}

export const getMember = (db: Db, leagueId: string, did: string) =>
  first<MemberRow>(db, `SELECT * FROM league_members WHERE league_id = ? AND did = ?`, leagueId, did);

export const memberDids = async (db: Db, leagueId: string) =>
  (await all<{ did: string }>(db, `SELECT did FROM league_members WHERE league_id = ? ORDER BY joined_at, did`, leagueId)).map((r) => r.did);

export interface JoinOptions {
  leagueId: string;
  did: string;
  membershipUri: string;
  /** Joining through an invite: checked (league, expiry) and its use_count bumped in the same batch. */
  inviteCode?: string;
  now?: string;
}

/**
 * Member row + member_count (+ invite use) in one batch. A duplicate member throws
 * DbConflictError and nothing changes. An unknown league, or an unknown/expired/other-league
 * invite, throws DbNotFoundError. Whether an open league may be joined without an invite
 * is the caller's check (visibility === 'open').
 */
export async function joinLeague(db: Db, o: JoinOptions): Promise<void> {
  const now = o.now ?? new Date().toISOString();
  if (o.inviteCode !== undefined) {
    const inv = await getInvite(db, o.inviteCode, now);
    if (!inv || inv.expired || inv.invite.league_id !== o.leagueId) throw new DbNotFoundError('Invite not found or expired.');
  }
  const batch = [
    stmt(db, `INSERT INTO league_members (league_id, did, membership_uri, invite_code, joined_at) VALUES (?, ?, ?, ?, ?)`, o.leagueId, o.did, o.membershipUri, nullable(o.inviteCode), now),
    stmt(db, `UPDATE leagues SET member_count = (SELECT COUNT(*) FROM league_members WHERE league_id = ?1) WHERE id = ?1`, o.leagueId),
    ...(o.inviteCode !== undefined ? [stmt(db, `UPDATE invites SET use_count = use_count + 1 WHERE code = ?`, o.inviteCode)] : []),
  ];
  try {
    await db.batch(batch);
  } catch (e) {
    mapDbError(e, 'Already a member of this league.', 'League not found.');
  }
}

/** Recompute member_count from league_members (repair tool). */
export const recountMembers = (db: Db, leagueId: string) =>
  run(db, `UPDATE leagues SET member_count = (SELECT COUNT(*) FROM league_members WHERE league_id = ?1) WHERE id = ?1`, leagueId);

/** After the authority deletes the Space, remove the app index and complete the receipt atomically. */
export async function finishLeagueDeletion(db: Db, leagueId: string, did: string) {
  await db.batch([
    ...['goals_index', 'checkins_index', 'awards_index'].map(table =>
      stmt(db, `DELETE FROM ${table} WHERE league_id = ? AND EXISTS (
        SELECT 1 FROM league_deletions WHERE league_id = ? AND admin_did = ?
      )`, leagueId, leagueId, did)),
    stmt(db, 'DELETE FROM leagues WHERE id = ? AND admin_did = ?', leagueId, did),
    stmt(db, 'UPDATE league_deletions SET completed = 1 WHERE league_id = ? AND admin_did = ?', leagueId, did),
  ]);
}
