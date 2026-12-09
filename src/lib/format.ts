// Labels and dates for the screens. The API sends UTC ISO strings; these format
// them in the viewer's own time zone.

import type { Cta, Duration, LeagueMode, Period, RoundInfo, RoundStatus } from '@/api/contract';
import type { PillTone } from '@/theme/brand';

export const durationLabel: Record<Duration, string> = { month: 'Month', quarter: 'Quarter', annual: 'Year' };
export const modeLabel: Record<LeagueMode, string> = { theme: 'Theme', ownGoals: 'Own goals' };
export const periodLabel: Record<Period, string> = {
  weekly: 'Week',
  monthly: 'Month',
  quarterly: 'Quarter',
  annual: 'Year',
};

/** "Sun 9pm" */
export function dayTime(iso: string) {
  const d = new Date(iso);
  const day = d.toLocaleDateString(undefined, { weekday: 'short' });
  const h = d.getHours();
  const m = d.getMinutes();
  const hour = h % 12 || 12;
  return `${day} ${hour}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
}

// Calendar dates (league and round starts, week ranges) are days the API draws in UTC:
// a round starts Monday 00:00 UTC, which is still Sunday in the Americas. Show those in
// UTC so the day is right everywhere. Deadlines (dayTime) are real moments: local time.

/** "Mon, Jan 5" */
export function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
}

/** "Jan 5" */
export function monthDay(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric' });
}

/**
 * "Jan 19 to 25" or "Jan 26 to Feb 1". Periods (weeks, months) are calendar ranges the
 * API draws in UTC, so show them in UTC; in local time a Monday-00:00-UTC week starts on
 * Sunday in the Americas. The end may be the period's last millisecond or the next
 * period's first; stepping back 1 ms gives the right last day either way.
 */
export function dateRange(startIso: string, endIso: string) {
  const fmt = (d: Date, withMonth: boolean) =>
    d.toLocaleDateString(undefined, { timeZone: 'UTC', ...(withMonth ? { month: 'short' } : {}), day: 'numeric' });
  const s = new Date(startIso);
  const e = new Date(new Date(endIso).getTime() - 1);
  const sameMonth = s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear();
  return `${fmt(s, true)} to ${fmt(e, !sameMonth)}`;
}

/** "1st", "2nd", "3rd", "4th" */
export function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function leagueProgress(round: RoundInfo) {
  return round.status === 'upcoming' ? 0 : round.n / round.of;
}

export function weekLabel(round: RoundInfo) {
  return round.status === 'upcoming' ? plural(round.of, 'weekly round') : `Week ${round.n} of ${round.of}`;
}

/** The status pill on a league card: what to do next and by when. */
export function ctaPill(cta: Cta, round: RoundInfo): { label: string; tone: PillTone } {
  if (round.status === 'upcoming') return { label: `Starts ${shortDate(round.startsAt)}`, tone: 'neutral' };
  if (cta === 'checkin') return { label: `Check in by ${dayTime(round.checkinDueAt)}`, tone: 'coral' };
  if (cta === 'vote') return { label: `Vote by ${dayTime(round.votingClosesAt)}`, tone: 'gold' };
  return { label: 'All done this week', tone: 'ok' };
}

export const roundStatusPill: Record<RoundStatus, { label: string; tone: PillTone }> = {
  upcoming: { label: 'Upcoming', tone: 'neutral' },
  checkin: { label: 'Check-ins open', tone: 'coral' },
  voting: { label: 'Voting', tone: 'gold' },
  closed: { label: 'Closed', tone: 'neutral' },
};
