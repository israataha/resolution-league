import { countGraphemes } from 'unicode-segmenter/grapheme';

export function validLeagueTarget(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const target = value.trim();
  return !!target && target.length <= 3000
    && new TextEncoder().encode(target).length <= 3000 && countGraphemes(target) <= 300;
}
