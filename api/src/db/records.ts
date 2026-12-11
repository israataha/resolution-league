// Index of atproto records (goals, check-ins, awards), keyed by record URI. Written whenever the
// API writes a record. Everything here can be dropped and rebuilt from atproto (see resetIndex).

import type * as C from '../contract';
import {
  AWARD_SELECT, CHECKIN_SELECT, GOAL_SELECT, toAward, toCheckin, toGoal,
  type AwardJoinedRow, type CheckinJoinedRow, type GoalJoinedRow,
} from './rows';
import { all, first, mapDbError, nullable, run, stmt, type Db, type SqlValue } from './types';

// ---------- goals ----------

export interface NewGoal {
  id: string;
  uri: string;
  ownerDid: string;
  leagueId?: string; // omit for a private goal
  period: C.Period;
  text: string;
  category?: string;
  parentId?: string;
  startsAt?: string;
}

const goalWhere = (extra: string) => `${GOAL_SELECT} WHERE ${extra}`;

export async function getGoal(db: Db, id: string): Promise<(C.Goal & { ownerDid: string }) | null> {
  const r = await first<GoalJoinedRow>(db, goalWhere(`g.id = ?`), id);
  return r ? { ...toGoal(r), ownerDid: r.owner_did } : null;
}

export async function getCurrentGoal(db: Db, ownerDid: string, leagueId: string | undefined, period: C.Period): Promise<C.Goal | null> {
  const r = await first<GoalJoinedRow>(db, goalWhere(`g.owner_did = ? AND COALESCE(g.league_id, '') = ? AND g.period = ? AND g.ends_at IS NULL`), ownerDid, leagueId ?? '', period);
  return r ? toGoal(r) : null;
}

/**
 * Sets a goal: ends the current goal of the same owner + league (or private) + period and inserts
 * the new one, in one batch. The partial unique index guards against a concurrent set: the loser
 * gets DbConflictError and nothing changes. Returns the stored goal.
 */
export async function setGoal(db: Db, g: NewGoal): Promise<C.Goal> {
  const startsAt = g.startsAt ?? new Date().toISOString();
  const cur = await first<{ id: string }>(
    db,
    `SELECT id FROM goals_index WHERE owner_did = ? AND COALESCE(league_id, '') = ? AND period = ? AND ends_at IS NULL`,
    g.ownerDid, g.leagueId ?? '', g.period,
  );
  try {
    await db.batch([
      ...(cur ? [stmt(db, `UPDATE goals_index SET ends_at = ? WHERE id = ? AND ends_at IS NULL`, startsAt, cur.id)] : []),
      stmt(
        db,
        `INSERT INTO goals_index (id, uri, owner_did, league_id, period, text, category, starts_at, supersedes, parent_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        g.id, g.uri, g.ownerDid, nullable(g.leagueId), g.period, g.text, nullable(g.category), startsAt, nullable(cur?.id), nullable(g.parentId), startsAt,
      ),
    ]);
  } catch (e) {
    mapDbError(e, 'That goal was just changed. Try again.');
  }
  return (await getGoal(db, g.id))!;
}

/** The person's goals, newest first. `currentOnly` for the Goals tab. */
export async function listOwnerGoals(db: Db, ownerDid: string, o: { period?: C.Period; currentOnly?: boolean } = {}): Promise<C.Goal[]> {
  const rows = await all<GoalJoinedRow>(
    db,
    goalWhere(`g.owner_did = ?1 AND (?2 IS NULL OR g.period = ?2) AND (?3 = 0 OR g.ends_at IS NULL) ORDER BY g.starts_at DESC, g.id`),
    ownerDid, nullable(o.period), o.currentOnly ? 1 : 0,
  );
  return rows.map(toGoal);
}

/** Everyone's current goals of one period in a league, e.g. the weekly goals on the league page. */
export async function listLeagueCurrentGoals(db: Db, leagueId: string, period: C.Period): Promise<(C.Goal & { ownerDid: string })[]> {
  const rows = await all<GoalJoinedRow>(db, goalWhere(`g.league_id = ? AND g.period = ? AND g.ends_at IS NULL ORDER BY g.owner_did`), leagueId, period);
  return rows.map((r) => ({ ...toGoal(r), ownerDid: r.owner_did }));
}

/** Earlier versions of a goal by following `supersedes`, newest first (the goal itself is not included). */
export async function goalHistory(db: Db, id: string): Promise<C.Goal[]> {
  const rows = await all<GoalJoinedRow>(
    db,
    `WITH RECURSIVE chain(id, depth) AS (
       SELECT supersedes, 1 FROM goals_index WHERE id = ?1 AND supersedes IS NOT NULL
       UNION ALL
       SELECT g.supersedes, ch.depth + 1 FROM goals_index g JOIN chain ch ON g.id = ch.id WHERE g.supersedes IS NOT NULL AND ch.depth < 100
     ) ${GOAL_SELECT} JOIN chain ch ON ch.id = g.id ORDER BY ch.depth`,
    id,
  );
  return rows.map(toGoal);
}

// ---------- check-ins ----------

export interface NewCheckin {
  progress?: C.WeeklyProgress;
  id: string;
  uri: string;
  authorDid: string;
  period: 'weekly' | 'monthly' | 'quarterly';
  leagueId?: string; // weekly only
  round?: number; // weekly only
  goalId: string;
  mood?: C.Mood;
  text: string;
  links?: string[];
  images?: string[];
  createdAt?: string;
}

/** Throws DbConflictError if this author already checked in for that league + round. */
export async function putCheckin(db: Db, c: NewCheckin): Promise<void> {
  try {
    await run(
      db,
      `INSERT INTO checkins_index (id, uri, author_did, period, league_id, round, goal_id, mood, text, links, images, created_at, progress_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      c.id, c.uri, c.authorDid, c.period, nullable(c.leagueId), nullable(c.round), c.goalId, nullable(c.mood), c.text,
      JSON.stringify(c.links ?? []), JSON.stringify(c.images ?? []), c.createdAt ?? new Date().toISOString(), c.progress ? JSON.stringify(c.progress) : null,
    );
  } catch (e) {
    mapDbError(e, 'You already checked in for this round.');
  }
}

const checkinsWhere = async (db: Db, viewerDid: string, where: string, ...params: SqlValue[]) =>
  (await all<CheckinJoinedRow>(db, `${CHECKIN_SELECT} WHERE ${where}`, ...params)).map((r) => toCheckin(r, viewerDid));

export async function getCheckin(db: Db, id: string, viewerDid: string): Promise<C.Checkin | null> {
  const r = await first<CheckinJoinedRow>(db, `${CHECKIN_SELECT} WHERE c.id = ?`, id);
  return r ? toCheckin(r, viewerDid) : null;
}

/** Weekly check-ins for one round, oldest first. */
export const listRoundCheckins = (db: Db, leagueId: string, round: number, viewerDid: string) =>
  checkinsWhere(db, viewerDid, `c.league_id = ? AND c.round = ? AND c.period = 'weekly' ORDER BY c.created_at, c.id`, leagueId, round);

export const countRoundCheckins = async (db: Db, leagueId: string, round: number) =>
  (await first<{ n: number }>(db, `SELECT COUNT(*) AS n FROM checkins_index WHERE league_id = ? AND round = ? AND period = 'weekly'`, leagueId, round))!.n;

/** Who has checked in for a round (the `submitted` flags). */
export async function submittedDids(db: Db, leagueId: string, round: number): Promise<string[]> {
  return (await all<{ author_did: string }>(db, `SELECT author_did FROM checkins_index WHERE league_id = ? AND round = ? AND period = 'weekly'`, leagueId, round)).map((r) => r.author_did);
}

/** For one author across a league: round numbers they checked in (Goals tab / Home CTA). */
export async function checkedInRounds(db: Db, leagueId: string, authorDid: string): Promise<number[]> {
  return (await all<{ round: number }>(db, `SELECT round FROM checkins_index WHERE league_id = ? AND author_did = ? AND period = 'weekly' ORDER BY round`, leagueId, authorDid)).map((r) => r.round);
}

/** Check-ins that point at a goal, newest first. */
export const listGoalCheckins = (db: Db, goalId: string, viewerDid: string) =>
  checkinsWhere(db, viewerDid, `c.goal_id = ? ORDER BY c.created_at DESC, c.id`, goalId);

/** The person's private check-ins, newest first. */
export const listPrivateCheckins = (db: Db, authorDid: string, period?: 'weekly' | 'monthly' | 'quarterly') =>
  checkinsWhere(db, authorDid, `c.author_did = ?1 AND c.league_id IS NULL AND (?2 IS NULL OR c.period = ?2) ORDER BY c.created_at DESC, c.id`, authorDid, period ?? null);

// ---------- awards ----------

export interface NewAward {
  id: string;
  uri: string;
  leagueId: string;
  subjectDid: string;
  title: string;
  description?: string;
  awardedAt?: string;
}

export async function putAward(db: Db, a: NewAward): Promise<void> {
  try {
    await run(db, `INSERT INTO awards_index (id, uri, league_id, subject_did, title, description, awarded_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, a.id, a.uri, a.leagueId, a.subjectDid, a.title, nullable(a.description), a.awardedAt ?? new Date().toISOString());
  } catch (e) {
    mapDbError(e, 'That award already exists.');
  }
}

export const getAward = async (db: Db, id: string) => {
  const r = await first<AwardJoinedRow>(db, `${AWARD_SELECT} WHERE w.id = ?`, id);
  return r ? toAward(r) : null;
};

export async function listLeagueAwards(db: Db, leagueId: string): Promise<C.Award[]> {
  return (await all<AwardJoinedRow>(db, `${AWARD_SELECT} WHERE w.league_id = ? ORDER BY w.awarded_at DESC, w.id`, leagueId)).map(toAward);
}

export async function listAwardsFor(db: Db, subjectDid: string): Promise<C.Award[]> {
  return (await all<AwardJoinedRow>(db, `${AWARD_SELECT} WHERE w.subject_did = ? ORDER BY w.awarded_at DESC, w.id`, subjectDid)).map(toAward);
}

// ---------- rebuild ----------

/** Empties every rebuildable table (goals, check-ins, awards, actor cache). Ballots, invites and leagues are untouched. */
export async function resetIndex(db: Db): Promise<void> {
  await db.batch(['goals_index', 'checkins_index', 'awards_index', 'actors'].map((t) => stmt(db, `DELETE FROM ${t}`)));
}
