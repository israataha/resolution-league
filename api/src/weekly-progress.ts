import type { WeeklyProgress } from './contract';

export function readWeeklyProgress(input: unknown): WeeklyProgress | undefined {
  if (typeof input === 'string') {
    try { input = JSON.parse(input); } catch { return; }
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return;
  const value = input as Record<string, unknown>;
  if (value.mode === 'once' && typeof value.completed === 'boolean') {
    return { mode: 'once', completed: value.completed };
  }
  const { weekEnding, completedDays, targetDays } = value;
  if (value.mode !== 'days' || typeof weekEnding !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(weekEnding)) return;
  const date = new Date(weekEnding + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== weekEnding) return;
  if (typeof targetDays !== 'number' || !Number.isInteger(targetDays) || targetDays < 1 || targetDays > 7) return;
  if (!Array.isArray(completedDays) || completedDays.length > 7 || new Set(completedDays).size !== completedDays.length ||
      completedDays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) return;
  return { mode: 'days', weekEnding, targetDays, completedDays: [...completedDays].sort((a, b) => a - b) };
}
