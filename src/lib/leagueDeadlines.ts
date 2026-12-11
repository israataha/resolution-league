import { Temporal } from '@js-temporal/polyfill';

import type { Duration, SetRoundScheduleRequest } from '@/api/contract';
import { roundCountFor, roundStartsAt, WEEK } from '../../api/src/rounds/schedule';

export type WeeklyDeadline = { weekday: number; time: string };
export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function nextOccurrence(after: Temporal.ZonedDateTime, selection: WeeklyDeadline, weeks = 0) {
  const day = after.toPlainDate();
  const time = Temporal.PlainTime.from(selection.time);
  const offset = (selection.weekday - after.dayOfWeek + 7) % 7;
  const candidate = day.add({ days: offset }).toPlainDateTime(time);
  const first = candidate.toZonedDateTime(after.timeZoneId);
  const target = candidate.add({ weeks: weeks + Number(first.epochMilliseconds <= after.epochMilliseconds) });
  const resolved = target.toZonedDateTime(after.timeZoneId);
  // Compatible disambiguation keeps the earlier occurrence in fall. Reject skipped spring times.
  return resolved.toPlainDateTime().equals(target) ? resolved : undefined;
}

export function leagueDeadlines(
  start: Date, duration: Duration, checkin: WeeklyDeadline, vote: WeeklyDeadline,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): { startsAt: string; schedules: SetRoundScheduleRequest[]; error?: undefined } | { startsAt?: undefined; schedules?: undefined; error: string } {
  if (!Number.isFinite(start.getTime())) return { error: 'Choose a valid start date.' };
  let startInZone: Temporal.ZonedDateTime;
  try {
    const date = new Temporal.PlainDate(start.getFullYear(), start.getMonth() + 1, start.getDate());
    startInZone = date.toZonedDateTime(timeZone);
    if (!startInZone.toPlainDate().equals(date)) return { error: 'Choose a start date that exists in this time zone.' };
  } catch {
    return { error: 'Choose a valid time zone.' };
  }
  for (const selection of [checkin, vote]) {
    if (!Number.isInteger(selection.weekday) || selection.weekday < 0 || selection.weekday > 6 ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(selection.time)) return { error: 'Choose a valid time for each deadline.' };
  }
  const starts = startInZone.epochMilliseconds;
  const schedules: SetRoundScheduleRequest[] = [];
  for (let n = 1; n <= roundCountFor[duration]; n++) {
    const roundStart = roundStartsAt(starts, n);
    const due = nextOccurrence(startInZone, checkin, n - 1);
    const close = due && nextOccurrence(due, vote);
    if (!due || !close) return { error: `A selected time does not exist during the clock change in week ${n}. Choose another time.` };
    const checkinAt = due.epochMilliseconds, votesAt = close.epochMilliseconds;
    if (checkinAt <= roundStart || checkinAt > roundStart + WEEK || votesAt > checkinAt + WEEK) {
      return { error: `The deadlines in week ${n} fall outside a seven-day window. Choose a different weekday or time.` };
    }
    schedules.push({ checkinDueAt: new Date(checkinAt).toISOString(), votingClosesAt: new Date(votesAt).toISOString() });
  }
  return { startsAt: new Date(starts).toISOString(), schedules };
}
