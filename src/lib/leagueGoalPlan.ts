import type { Duration, Period } from '@/api/contract';

export const leagueGoalPeriods: Record<Duration, Period[]> = {
  annual: ['annual', 'quarterly', 'monthly', 'weekly'],
  quarter: ['quarterly', 'monthly', 'weekly'],
  month: ['monthly', 'weekly'],
};

export const goalPrompt: Record<Period, string> = {
  annual: 'What do you want to achieve this year?',
  quarterly: 'What will you work toward this quarter?',
  monthly: 'What will you focus on this month?',
  weekly: 'What will you do this week?',
};
