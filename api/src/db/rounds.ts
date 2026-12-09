// Per-round schedules chosen by the league admin, and the pure round-timing helpers built on them.

import type * as C from '../contract';
import { ROUND_COUNT, type LeagueRow } from './rows';
import { all, first, run, type Db } from './types';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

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

/** Insert or replace the times for one round (the admin check and validateSchedule are the caller's). */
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

// ---------- pure helpers ----------

export const roundStartsAt = (league: Pick<LeagueRow, 'starts_at'>, n: number) =>
  new Date(Date.parse(league.starts_at) + (n - 1) * 7 * DAY).toISOString();

export const roundCount = (league: Pick<LeagueRow, 'duration'>) => ROUND_COUNT[league.duration];

/** Defaults: check-ins due Sunday 21:00 UTC (startsAt is a Monday 00:00), voting closes the following Wednesday 21:00. */
export function defaultSchedule(startsAt: string) {
  const t = Date.parse(startsAt);
  return {
    checkinDueAt: new Date(t + 6 * DAY + 21 * HOUR).toISOString(),
    votingClosesAt: new Date(t + 9 * DAY + 21 * HOUR).toISOString(),
  };
}

/** Round n as the contract shows it. Pass the stored schedule row, or null for the defaults. */
export function roundInfo(
  league: Pick<LeagueRow, 'starts_at' | 'duration'>,
  n: number,
  schedule: Pick<ScheduleRow, 'checkin_due_at' | 'voting_closes_at'> | null,
  now: string | number = Date.now(),
): C.RoundInfo {
  const startsAt = roundStartsAt(league, n);
  const d = defaultSchedule(startsAt);
  const checkinDueAt = schedule?.checkin_due_at ?? d.checkinDueAt;
  const votingClosesAt = schedule?.voting_closes_at ?? d.votingClosesAt;
  const t = typeof now === 'number' ? now : Date.parse(now);
  let status: C.RoundStatus = 'closed';
  if (t < Date.parse(startsAt)) status = 'upcoming';
  else if (t < Date.parse(checkinDueAt)) status = 'checkin';
  else if (t < Date.parse(votingClosesAt)) status = 'voting';
  return {
    n,
    of: roundCount(league),
    status,
    startsAt,
    checkinDueAt,
    votingOpensAt: checkinDueAt,
    votingClosesAt,
    customSchedule: schedule !== null,
  };
}

/** All rounds of a league with their stored schedules applied (one query). */
export async function listRoundInfos(db: Db, league: LeagueRow, now: string | number = Date.now()): Promise<C.RoundInfo[]> {
  const byRound = new Map((await listSchedules(db, league.id)).map((s) => [s.round, s]));
  return Array.from({ length: roundCount(league) }, (_, i) => roundInfo(league, i + 1, byRound.get(i + 1) ?? null, now));
}

/**
 * The contract's rules for PUT .../schedule. `current` is the round as it stands now
 * (roundInfo of the stored or default times). Returns null when the change is allowed.
 */
export function validateSchedule(
  current: C.RoundInfo,
  req: C.SetRoundScheduleRequest,
  now: string | number = Date.now(),
): { error: 'invalid_request' | 'round_closed'; message: string } | null {
  const t = typeof now === 'number' ? now : Date.parse(now);
  const start = Date.parse(current.startsAt);
  const due = Date.parse(req.checkinDueAt);
  const close = Date.parse(req.votingClosesAt);
  if (Number.isNaN(due) || Number.isNaN(close)) return { error: 'invalid_request', message: 'checkinDueAt and votingClosesAt must be ISO dates.' };
  if (t >= Date.parse(current.votingClosesAt)) return { error: 'round_closed', message: 'This round is over.' };
  if (!(due > start && due <= start + 7 * DAY)) return { error: 'invalid_request', message: 'checkinDueAt must be within the round week.' };
  if (!(close > due && close <= due + 7 * DAY)) return { error: 'invalid_request', message: 'votingClosesAt must be after checkinDueAt, within 7 days.' };
  if (t >= Date.parse(current.checkinDueAt) && due !== Date.parse(current.checkinDueAt)) {
    return { error: 'invalid_request', message: 'Check-ins have closed; checkinDueAt can no longer change.' };
  }
  if (t >= Date.parse(current.checkinDueAt) && close <= t) return { error: 'invalid_request', message: 'votingClosesAt must be in the future.' };
  return null;
}
