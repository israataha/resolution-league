import type { Cta, RoundStatus } from '../contract';
import { currentRoundN } from './status';

export interface CtaRound {
  n: number;
  status: RoundStatus;
  /** Authors (dids) of this round's check-ins. */
  checkinAuthors: string[];
  /** Whether `me` has a ballot in this round. */
  iVoted: boolean;
}

/**
 * What `me` should do next, and which round it is about. Vote beats check-in.
 * `rounds` is ordered by n.
 */
export function nextAction(rounds: CtaRound[], me: string): { cta: Cta; n: number } {
  const toVote = rounds.find((r) => r.status === 'voting' && !r.iVoted && r.checkinAuthors.some((a) => a !== me));
  if (toVote) return { cta: 'vote', n: toVote.n };
  const n = currentRoundN(rounds);
  const cur = rounds.find((r) => r.n === n);
  if (cur?.status === 'checkin' && !cur.checkinAuthors.includes(me)) return { cta: 'checkin', n };
  return { cta: 'done', n };
}
