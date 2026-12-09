import type { ResultRow } from './results';

export interface StandingRow {
  did: string;
  points: number;
  rank: number;
  roundWins: number;
}

/**
 * Standings over closed rounds only (the caller passes just those). Everyone in
 * `members` is listed, even with 0 points. Ranks are 1,2,2,4. A round win goes to
 * every author at place 1 with points > 0, so tied winners each get one.
 */
export function computeStandings(
  members: string[],
  closedRounds: { n: number; results: ResultRow[] }[],
): { throughRound: number; rows: StandingRow[] } {
  const points = new Map<string, number>(members.map((m) => [m, 0]));
  const wins = new Map<string, number>();
  for (const round of closedRounds) {
    for (const r of round.results) {
      points.set(r.authorDid, (points.get(r.authorDid) ?? 0) + r.points);
      if (r.place === 1 && r.points > 0) wins.set(r.authorDid, (wins.get(r.authorDid) ?? 0) + 1);
    }
  }
  const rows: StandingRow[] = [...points.entries()]
    .map(([did, pts]) => ({ did, points: pts, rank: 0, roundWins: wins.get(did) ?? 0 }))
    .sort((a, b) => b.points - a.points || b.roundWins - a.roundWins);
  rows.forEach((r, i) => (r.rank = i > 0 && rows[i - 1].points === r.points ? rows[i - 1].rank : i + 1));
  return { throughRound: Math.max(0, ...closedRounds.map((r) => r.n)), rows };
}
