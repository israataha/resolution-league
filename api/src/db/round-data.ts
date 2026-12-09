// Read models for whole-league screens. Query count is independent of round count.
import type { RoundInfo } from '../contract';
import * as R from '../rounds';
import type { BallotRow, CheckinRow, LeagueRow } from './rows';
import { listRoundInfos } from './rounds';
import { all, placeholders, type Db } from './types';

type ScoringCheckin = Pick<CheckinRow, 'id' | 'round' | 'author_did' | 'created_at'>;
export function scoreEntries(entries: ScoringCheckin[], ballots: BallotRow[]) {
  return R.scoreRound(entries.map(c => ({ id: c.id, author: c.author_did, createdAt: Date.parse(c.created_at) })), ballots);
}
export async function roundData(db: Db, league: LeagueRow, now: number) {
  const rounds = await listRoundInfos(db, league, now);
  const closed = rounds.filter(r => r.status === 'closed').map(r => r.n);
  const [entries, ballots] = await Promise.all([
    all<ScoringCheckin>(db, `SELECT id, round, author_did, created_at FROM checkins_index WHERE league_id = ? AND period = 'weekly' ORDER BY created_at, id`, league.id),
    // Other people's ballots are only read for rounds that have already closed.
    closed.length ? all<BallotRow>(db, `SELECT * FROM ballots WHERE league_id = ? AND round IN (${placeholders(closed.length)})`, league.id, ...closed) : Promise.resolve([]),
  ]);
  const byRound = new Map<number, ScoringCheckin[]>();
  const ballotsByRound = new Map<number, BallotRow[]>();
  for (const c of entries) {
    if (c.round === null) continue;
    const group = byRound.get(c.round) ?? [];
    group.push(c);
    byRound.set(c.round, group);
  }
  for (const b of ballots) {
    const group = ballotsByRound.get(b.round) ?? [];
    group.push(b);
    ballotsByRound.set(b.round, group);
  }
  return { rounds, byRound, score: (r: RoundInfo) => r.status === 'closed' ? scoreEntries(byRound.get(r.n) ?? [], ballotsByRound.get(r.n) ?? []) : [] };
}
