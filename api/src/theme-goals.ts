import type { Duration } from './contract';

export const readingGoalsByDuration: Record<Duration, string> = {
  month: 'Read 1 book this month',
  quarter: 'Read 4 books this quarter',
  annual: 'Read 12 books this year',
};
