import type { Ballot } from '../contract';

export const POINTS = { first: 3, second: 2, third: 1 } as const;

export interface ResultRow {
  checkinId: string;
  authorDid: string;
  points: number;
  /** Equal points share a place (1, 2, 2, 4). */
  place: number;
}

/**
 * Scores one round. Rows are ordered best first; ties in points are ordered by
 * earlier check-in, then id, so the display order is stable. Ballot picks that
 * are not check-ins of this round are ignored.
 */
export function scoreRound(
  checkins: { id: string; author: string; createdAt: number }[],
  ballots: Ballot[],
): ResultRow[] {
  const points = new Map<string, number>();
  const add = (id: string, p: number) => points.set(id, (points.get(id) ?? 0) + p);
  for (const b of ballots) {
    add(b.first, POINTS.first);
    add(b.second, POINTS.second);
    add(b.third, POINTS.third);
  }
  const sorted = checkins
    .map((c) => ({ c, points: points.get(c.id) ?? 0 }))
    .sort((a, b) => b.points - a.points || a.c.createdAt - b.c.createdAt || (a.c.id < b.c.id ? -1 : 1));
  const rows: ResultRow[] = [];
  sorted.forEach((s, i) => {
    const tied = i > 0 && rows[i - 1].points === s.points;
    rows.push({ checkinId: s.c.id, authorDid: s.c.author, points: s.points, place: tied ? rows[i - 1].place : i + 1 });
  });
  return rows;
}

/** The displayed winner: the top row, only if it scored. (A tie shows the earlier check-in.) */
export function roundWinner(results: ResultRow[]): ResultRow | undefined {
  return results[0] && results[0].points > 0 ? results[0] : undefined;
}

/** Everyone tied for first place, only if they scored. Display order follows the results order. */
export function roundWinners(results: ResultRow[]): ResultRow[] {
  return results.filter((r) => r.place === 1 && r.points > 0);
}
