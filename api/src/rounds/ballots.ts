import type { Ballot, RoundStatus } from '../contract';

export type BallotError = { code: 'invalid_request' | 'round_closed' | 'conflict'; message: string };
export type BallotResult = ({ ok: true } & Ballot) | ({ ok: false } & BallotError);

const fail = (code: BallotError['code'], message: string): BallotResult => ({ ok: false, code, message });

/**
 * Validates a vote. `code` maps to HTTP: invalid_request -> 400, round_closed
 * and conflict -> 409. `checkins` are this round's check-ins only.
 */
export function validateBallot(input: {
  body: unknown;
  voter: string;
  status: RoundStatus;
  checkins: { id: string; author: string }[];
  alreadyVoted: boolean;
}): BallotResult {
  if (input.status !== 'voting') return fail('round_closed', `Round is not in voting (${input.status})`);
  if (input.alreadyVoted) return fail('conflict', 'Already voted this round');

  const b = input.body as Partial<Ballot> | null | undefined;
  const picks = [b?.first, b?.second, b?.third];
  const bad = fail('invalid_request', 'Pick three different check-ins from this round, none your own');
  if (!picks.every((p) => typeof p === 'string')) return bad;
  const ids = picks as string[];
  if (new Set(ids).size !== 3) return bad;
  const allowed = input.checkins.filter((c) => c.author !== input.voter);
  if (!ids.every((id) => allowed.some((c) => c.id === id))) return bad;
  return { ok: true, first: ids[0], second: ids[1], third: ids[2] };
}
