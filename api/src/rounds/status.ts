import type { RoundStatus } from '../contract';

/** Status at instant `now` (epoch ms). Each boundary belongs to the later phase. */
export function roundStatus(
  t: { startsAt: number; checkinDueAt: number; votingClosesAt: number },
  now: number,
): RoundStatus {
  if (now < t.startsAt) return 'upcoming';
  if (now < t.checkinDueAt) return 'checkin';
  if (now < t.votingClosesAt) return 'voting';
  return 'closed';
}

/** The newest round that has started, or 1 when none has. `rounds` is ordered by n. */
export function currentRoundN(rounds: { n: number; status: RoundStatus }[]): number {
  const started = rounds.filter((r) => r.status !== 'upcoming');
  return started.length ? started[started.length - 1].n : 1;
}
