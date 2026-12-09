import type { Duration, RoundInfo, SetRoundScheduleRequest } from '../contract';
import { roundStatus } from './status';

// All times are epoch milliseconds in UTC. Nothing here uses local time, so a
// DST change never shifts a round.
export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;

export const roundCountFor: Record<Duration, number> = { month: 4, quarter: 13, annual: 52 };

export interface League {
  startsAt: number;
  duration: Duration;
}
/** Admin-chosen times for one round. */
export interface CustomSchedule {
  checkinDueAt: number;
  votingClosesAt: number;
}

export const isValidRound = (duration: Duration, n: number) =>
  Number.isInteger(n) && n >= 1 && n <= roundCountFor[duration];

export const roundStartsAt = (leagueStartsAt: number, n: number) => leagueStartsAt + (n - 1) * WEEK;

/** Defaults: check-ins due 6d 21h after the round starts, voting closes 9d 21h after. */
export function defaultSchedule(startsAt: number): CustomSchedule {
  return { checkinDueAt: startsAt + 6 * DAY + 21 * HOUR, votingClosesAt: startsAt + 9 * DAY + 21 * HOUR };
}

export function roundInfo(league: League, n: number, custom: CustomSchedule | undefined, now: number): RoundInfo {
  const startsAt = roundStartsAt(league.startsAt, n);
  const { checkinDueAt, votingClosesAt } = custom ?? defaultSchedule(startsAt);
  return {
    n,
    of: roundCountFor[league.duration],
    status: roundStatus({ startsAt, checkinDueAt, votingClosesAt }, now),
    startsAt: new Date(startsAt).toISOString(),
    checkinDueAt: new Date(checkinDueAt).toISOString(),
    votingOpensAt: new Date(checkinDueAt).toISOString(), // voting opens when check-ins close
    votingClosesAt: new Date(votingClosesAt).toISOString(),
    customSchedule: !!custom,
  };
}

export function allRounds(league: League, customs: Map<number, CustomSchedule>, now: number): RoundInfo[] {
  return Array.from({ length: roundCountFor[league.duration] }, (_, i) =>
    roundInfo(league, i + 1, customs.get(i + 1), now),
  );
}

export type ScheduleError = { code: 'invalid_request' | 'round_closed'; message: string };
export type ScheduleResult = ({ ok: true } & CustomSchedule) | ({ ok: false } & ScheduleError);

const fail = (code: ScheduleError['code'], message: string): ScheduleResult => ({ ok: false, code, message });

function parseDeadline(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return NaN;
  const date = value.slice(0, 10);
  const midnight = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date) return NaN;
  return Date.parse(value);
}

/**
 * Checks an admin's SetRoundScheduleRequest for round `n`. `code` maps to HTTP:
 * invalid_request -> 400, round_closed -> 409. The caller checks that n exists.
 */
export function validateSchedule(
  league: League,
  n: number,
  current: CustomSchedule | undefined,
  body: Partial<SetRoundScheduleRequest> | null | undefined,
  now: number,
): ScheduleResult {
  const info = roundInfo(league, n, current, now);
  if (info.status === 'closed') return fail('round_closed', `Round ${n} is over`);

  const checkin = parseDeadline(body?.checkinDueAt);
  const voting = parseDeadline(body?.votingClosesAt);
  if (Number.isNaN(checkin) || Number.isNaN(voting))
    return fail('invalid_request', 'checkinDueAt and votingClosesAt must be ISO 8601 times');

  // Once check-ins have closed, only votingClosesAt may change.
  if (info.status === 'voting' && checkin !== Date.parse(info.checkinDueAt))
    return fail('round_closed', 'Check-ins have closed; only votingClosesAt can change');

  const start = Date.parse(info.startsAt);
  if (checkin <= start || checkin > start + WEEK)
    return fail('invalid_request', "checkinDueAt must fall within the round's week");
  if (voting <= checkin || voting > checkin + WEEK)
    return fail('invalid_request', 'votingClosesAt must be after checkinDueAt, within 7 days');
  if (info.status !== 'upcoming' && voting <= now) return fail('invalid_request', 'votingClosesAt must be in the future');
  // Still collecting check-ins: the deadline can't be moved into the past.
  if (info.status === 'checkin' && checkin <= now) return fail('invalid_request', 'checkinDueAt must be in the future');

  return { ok: true, checkinDueAt: checkin, votingClosesAt: voting };
}

/** Validate the complete creation payload before allocating a Space or touching the index. */
export function creationSchedules(league: League, body: unknown, now: number):
  { ok: true; schedules: CustomSchedule[] } | { ok: false; message: string } {
  if (body === undefined) return { ok: true, schedules: [] };
  const count = roundCountFor[league.duration];
  if (!Array.isArray(body) || body.length !== count) {
    return { ok: false, message: `Provide exactly ${count} round schedules in order.` };
  }
  const schedules: CustomSchedule[] = [];
  for (const [index, entry] of body.entries()) {
    const parsed = validateSchedule(league, index + 1, undefined, entry, now);
    if (!parsed.ok) return { ok: false, message: `Round ${index + 1}: ${parsed.message}` };
    if (index && parsed.votingClosesAt <= schedules[index - 1].votingClosesAt) {
      return { ok: false, message: 'Voting deadlines must advance in round order.' };
    }
    schedules.push({ checkinDueAt: parsed.checkinDueAt, votingClosesAt: parsed.votingClosesAt });
  }
  return { ok: true, schedules };
}
