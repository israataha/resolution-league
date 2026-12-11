import type { WeeklyProgress } from '@/api/contract';

const frequencies = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'];

function frequency(text: string): number | undefined {
  if (/\b(daily|each day|every day|a day|per day)\b|\/day\b/i.test(text)) return 7;
  if (/\b(?:every weekday|on weekdays)\b/i.test(text)) return 5;
  const weekly = /\b([1-7]|one|two|three|four|five|six|seven)\s+(?:times?|days?)\s*(?:(?:a|per|each|this)\s+week\b|\/week\b)/i.exec(text);
  if (weekly) return Number(weekly[1]) || frequencies.indexOf(weekly[1].toLowerCase()) + 1;
  const simple = /\b(once|twice)\s+(?:a|per|each|this)\s+week\b/i.exec(text);
  return simple ? (simple[1].toLowerCase() === 'twice' ? 2 : 1) : undefined;
}

export function checkinWeekEnding(date: Date, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find(value => value.type === type)?.value;
  return [part('year'), part('month'), part('day')].join('-');
}

export function initialWeeklyProgress(weekEnding: string, ...goals: (string | undefined)[]): WeeklyProgress {
  const days = goals.map(goal => goal ? frequency(goal) : undefined).find(value => value !== undefined);
  return days && days > 1 ? { mode: 'days', weekEnding, targetDays: days, completedDays: [] } : { mode: 'once', completed: false };
}

export function progressDayLabel(weekEnding: string, day: number): string {
  const date = new Date(weekEnding + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() - 6 + day);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric',
  }).format(date);
}
