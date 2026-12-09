// Per-round schedules chosen by the league admin: storage, plus adapters onto the shared rounds rules.

import type * as C from '../contract';
import * as R from '../rounds';
import type { LeagueRow } from './rows';
import { all, first, run, type Db } from './types';

export interface ScheduleRow {
  league_id: string;
  round: number;
  checkin_due_at: string;
  voting_closes_at: string;
  set_by: string;
  updated_at: string;
}

export const getSchedule = (db: Db, leagueId: string, round: number) =>
  first<ScheduleRow>(db, `SELECT * FROM round_schedules WHERE league_id = ? AND round = ?`, leagueId, round);

export const listSchedules = (db: Db, leagueId: string) =>
  all<ScheduleRow>(db, `SELECT * FROM round_schedules WHERE league_id = ? ORDER BY round`, leagueId);

/** Insert or replace the times for one round (the admin check and rounds.validateSchedule are the caller's). */
export async function setSchedule(
  db: Db,
  o: { leagueId: string; round: number; checkinDueAt: string; votingClosesAt: string; setBy: string; now?: string },
): Promise<ScheduleRow> {
  const updatedAt = o.now ?? new Date().toISOString();
  await run(
    db,
    `INSERT INTO round_schedules (league_id, round, checkin_due_at, voting_closes_at, set_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (league_id, round) DO UPDATE SET checkin_due_at = excluded.checkin_due_at,
       voting_closes_at = excluded.voting_closes_at, set_by = excluded.set_by, updated_at = excluded.updated_at`,
    o.leagueId, o.round, o.checkinDueAt, o.votingClosesAt, o.setBy, updatedAt,
  );
  return { league_id: o.leagueId, round: o.round, checkin_due_at: o.checkinDueAt, voting_closes_at: o.votingClosesAt, set_by: o.setBy, updated_at: updatedAt };
}

export const clearSchedule = async (db: Db, leagueId: string, round: number) =>
  (await run(db, `DELETE FROM round_schedules WHERE league_id = ? AND round = ?`, leagueId, round)).meta.changes > 0;

// ---------- round timing ----------
// The rules (defaults, status, schedule validation) live in ../rounds. These adapt stored rows to them.

const custom = (row: Pick<ScheduleRow, 'checkin_due_at' | 'voting_closes_at'> | null | undefined): R.CustomSchedule | undefined =>
  row ? { checkinDueAt: Date.parse(row.checkin_due_at), votingClosesAt: Date.parse(row.voting_closes_at) } : undefined;

const leagueOf = (league: Pick<LeagueRow, 'starts_at' | 'duration'>): R.League => ({
  startsAt: Date.parse(league.starts_at),
  duration: league.duration,
});

/** Round n as the contract shows it. Pass the stored schedule row, or null for the defaults. */
export function roundInfo(
  league: Pick<LeagueRow, 'starts_at' | 'duration'>,
  n: number,
  schedule: Pick<ScheduleRow, 'checkin_due_at' | 'voting_closes_at'> | null,
  now: string | number = Date.now(),
): C.RoundInfo {
  return R.roundInfo(leagueOf(league), n, custom(schedule), typeof now === 'number' ? now : Date.parse(now));
}

/** All rounds of a league with their stored schedules applied (one query). */
export async function listRoundInfos(db: Db, league: LeagueRow, now: string | number = Date.now()): Promise<C.RoundInfo[]> {
  const byRound = new Map((await listSchedules(db, league.id)).map((r) => [r.round, custom(r)!]));
  return R.allRounds(leagueOf(league), byRound, typeof now === 'number' ? now : Date.parse(now));
}
