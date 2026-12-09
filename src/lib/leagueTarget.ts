import type { Duration, Theme } from '@/api/contract';
import { readingGoalsByDuration } from '../../api/src/theme-goals';
export { validLeagueTarget } from '../../api/src/league-target-validation';

export function defaultLeagueTarget(theme: Theme, duration: Duration) {
  return theme.sharedGoals?.[duration] ?? (theme.id === 'reading' ? readingGoalsByDuration[duration] : theme.sharedGoal);
}
