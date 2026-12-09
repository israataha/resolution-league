import type { Duration, SetRoundScheduleRequest } from '@/api/contract';
import { roundCountFor, roundStartsAt, WEEK } from '../../api/src/rounds/schedule';

export type WeeklyDeadline = { weekday: number; time: string };
export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function nextOccurrence(after: Date, selection: WeeklyDeadline, weeks = 0): Date | undefined {
  const [h, m] = selection.time.split(':').map(Number);
  const offset = (selection.weekday - after.getDay() + 7) % 7;
  function candidate(days: number) {
    return new Date(after.getFullYear(), after.getMonth(), after.getDate() + days, h, m);
  }
  let result = candidate(offset);
  const firstOffset = offset + (result.getTime() <= after.getTime() ? 7 : 0);
  result = candidate(firstOffset + 7 * weeks);
  // A skipped local time in spring cannot represent the time the creator picked.
  if (result.getHours() !== h || result.getMinutes() !== m || result.getDay() !== selection.weekday) return undefined;
  return result;
}

export function leagueDeadlines(start: Date, duration: Duration, checkin: WeeklyDeadline, vote: WeeklyDeadline):
  { schedules: SetRoundScheduleRequest[]; error?: undefined } | { schedules?: undefined; error: string } {
  if (!Number.isFinite(start.getTime())) return { error: 'Choose a valid start date.' };
  for (const selection of [checkin, vote]) {
    if (!Number.isInteger(selection.weekday) || selection.weekday < 0 || selection.weekday > 6 ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(selection.time)) return { error: 'Enter each deadline as a 24-hour time, such as 21:00.' };
  }
  const schedules: SetRoundScheduleRequest[] = [];
  for (let n = 1; n <= roundCountFor[duration]; n++) {
    const roundStart = roundStartsAt(start.getTime(), n);
    const due = nextOccurrence(start, checkin, n - 1);
    const close = due && nextOccurrence(due, vote);
    if (!due || !close) return { error: `A selected time does not exist during the clock change in week ${n}. Choose another time.` };
    if (+due <= roundStart || +due > roundStart + WEEK || +close > +due + WEEK) {
      return { error: `The deadlines in week ${n} fall outside a seven-day window. Choose a different weekday or time.` };
    }
    schedules.push({ checkinDueAt: due.toISOString(), votingClosesAt: close.toISOString() });
  }
  return { schedules };
}
