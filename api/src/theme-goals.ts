import type { Duration, Theme } from './contract';

export const readingGoalsByDuration: Record<Duration, string> = {
  month: 'Read 1 book this month',
  quarter: 'Read 4 books this quarter',
  annual: 'Read 12 books this year',
};

export const themes: Theme[] = [
  { id: 'reading', name: 'Reading', category: 'reading', sharedGoal: readingGoalsByDuration.quarter, sharedGoals: readingGoalsByDuration },
  { id: 'fitness', name: 'Fitness', category: 'fitness', sharedGoal: 'Move for 30 minutes every day' },
  { id: 'writing', name: 'Writing', category: 'writing', sharedGoal: 'Write 500 words a day' },
  { id: 'cooking', name: 'Kitchen adventures', category: 'habit', sharedGoal: 'Try one new recipe each week' },
  { id: 'outdoors', name: 'Get outside', category: 'fitness', sharedGoal: 'Take two walks outdoors each week' },
  { id: 'art', name: 'Sketchbook club', category: 'writing', sharedGoal: 'Fill one sketchbook page each week' },
  { id: 'language', name: 'Language practice', category: 'reading', sharedGoal: 'Use five new phrases in a conversation each week' },
  { id: 'connection', name: 'Keep in touch', category: 'wellness', sharedGoal: 'Catch up with one friend each week' },
];
