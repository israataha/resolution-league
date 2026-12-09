// Ballots: one per voter per round, hidden until the round closes. Never an atproto record.

import type * as C from '../contract';
import { toBallot, type BallotRow } from './rows';
import { all, first, mapDbError, run, type Db } from './types';

/** Throws DbConflictError if this voter already voted in this round (or the ids are not three distinct ones). */
export async function castBallot(db: Db, o: { leagueId: string; round: number; voterDid: string; ballot: C.Ballot; now?: string }): Promise<void> {
  const { first: a, second: b, third: c } = o.ballot;
  if (new Set([a, b, c]).size !== 3) throw new RangeError('A ballot needs three different check-ins.');
  try {
    await run(
      db,
      `INSERT INTO ballots (league_id, round, voter_did, first, second, third, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      o.leagueId, o.round, o.voterDid, a, b, c, o.now ?? new Date().toISOString(),
    );
  } catch (e) {
    mapDbError(e, 'You already voted in this round.', 'League not found.');
  }
}

export const countBallots = async (db: Db, leagueId: string, round: number) =>
  (await first<{ n: number }>(db, `SELECT COUNT(*) AS n FROM ballots WHERE league_id = ? AND round = ?`, leagueId, round))!.n;

export async function getMyBallot(db: Db, leagueId: string, round: number, voterDid: string): Promise<C.Ballot | null> {
  const r = await first<BallotRow>(db, `SELECT * FROM ballots WHERE league_id = ? AND round = ? AND voter_did = ?`, leagueId, round, voterDid);
  return r ? toBallot(r) : null;
}

/** Everyone's ballots for scoring. Call only once the round has closed. */
export const listBallots = (db: Db, leagueId: string, round: number) =>
  all<BallotRow>(db, `SELECT * FROM ballots WHERE league_id = ? AND round = ? ORDER BY created_at, voter_did`, leagueId, round);

/** Which rounds of a league this voter has already voted in (for the Home CTA). */
export async function votedRounds(db: Db, leagueId: string, voterDid: string): Promise<number[]> {
  return (await all<{ round: number }>(db, `SELECT round FROM ballots WHERE league_id = ? AND voter_did = ? ORDER BY round`, leagueId, voterDid)).map((r) => r.round);
}
