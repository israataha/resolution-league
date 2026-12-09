import { Hono } from 'hono';
import type { AppDeps, AppEnv } from '../app';
import type * as C from '../contract';
import * as D from '../db';
import * as R from '../rounds';
import * as S from '../records';
import { PERSONAL_SPACE_KEY, PERSONAL_SPACE_TYPE } from '../auth/spaces';
import { roundData } from '../db/round-data';

export class RouteError extends Error {
  constructor(readonly status: 400 | 401 | 403 | 404 | 409, readonly code: C.ApiError['error'], message: string) { super(message); }
}
export function fail(status: RouteError['status'], code: C.ApiError['error'], message: string): never {
  throw new RouteError(status, code, message);
}
export function routeApp() { return new Hono<AppEnv>(); }
export function errorResponse(e: Error): Response {
  if (e instanceof RouteError) return Response.json({ error: e.code, message: e.message }, { status: e.status });
  if (e instanceof D.DbConflictError || e instanceof S.RecordAlreadyExistsError) return Response.json({ error: 'conflict', message: 'That item already exists.' }, { status: 409 });
  if (e instanceof D.DbNotFoundError || e instanceof S.RecordNotFoundError || e instanceof S.BlobNotFoundError) return Response.json({ error: 'not_found', message: 'Not found.' }, { status: 404 });
  if (e instanceof S.ScopeMissingError || e instanceof S.UnauthorizedError) return Response.json({ error: 'unauthorized', message: 'Sign in again to grant Space access.' }, { status: 401 });
  if (e instanceof S.NotAuthorizedError) return Response.json({ error: 'forbidden', message: 'Space access refused.' }, { status: 403 });
  console.error('API request failed', e);
  return Response.json({ error: 'server_error', message: 'Could not complete the request.' }, { status: 500 });
}
export const iso = (deps: AppDeps) => new Date(deps.now()).toISOString();
export const personalSpace = (did: string) => S.spaceRef(did, PERSONAL_SPACE_KEY, PERSONAL_SPACE_TYPE);
export function text(v: unknown, field: string, max = 5000): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail(400, 'invalid_request', `${field} must be nonempty text (at most ${max} characters).`);
  return v.trim();
}
const encoder = new TextEncoder();
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function fitsRecordText(value: string, limit: { maxLength: number; maxGraphemes?: number }) {
  if (value.length > limit.maxLength || encoder.encode(value).length > limit.maxLength) return false;
  if (limit.maxGraphemes === undefined || value.length <= limit.maxGraphemes) return true;
  const segments = segmenter.segment(value)[Symbol.iterator]();
  for (let count = 0; count <= limit.maxGraphemes; count++) {
    if (segments.next().done) return true;
  }
  return false;
}

export function recordText(value: unknown, field: string, limit: { maxLength: number; maxGraphemes?: number }): string {
  if (typeof value !== 'string' || !value.trim()) fail(400, 'invalid_request', `${field} must be nonempty text.`);
  const normalized = value.trim();
  if (!fitsRecordText(normalized, limit)) fail(400, 'invalid_request', `${field} exceeds the length limit.`);
  return normalized;
}

export function optionalText(v: unknown, field: string, max = 5000): string | undefined {
  return v === undefined ? undefined : text(v, field, max);
}
export function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(400, 'invalid_request', 'Expected an object.');
  return v as Record<string, unknown>;
}
export function choice<T extends string>(v: unknown, choices: readonly T[], field: string): T {
  if (typeof v !== 'string' || !choices.includes(v as T)) fail(400, 'invalid_request', `Invalid ${field}.`);
  return v as T;
}
export async function league(deps: AppDeps, id: string) {
  const l = await D.getLeague(deps.db, id);
  if (!l) fail(404, 'not_found', 'League not found.');
  return l;
}
export async function memberLeague(deps: AppDeps, id: string, did: string) {
  const l = await league(deps, id);
  if (!await D.getMember(deps.db, id, did)) fail(403, 'forbidden', 'Join this league first.');
  return l;
}
export function admin(l: D.LeagueRow, did: string) {
  if (l.admin_did !== did) fail(403, 'forbidden', 'Only the league admin can do this.');
}
export function roundNumber(l: D.LeagueRow, value: string) {
  if (!/^[1-9][0-9]*$/.test(value) || !R.isValidRound(l.duration, Number(value))) fail(404, 'not_found', 'Round not found.');
  return Number(value);
}
export async function actor(deps: AppDeps, did: string): Promise<C.Actor> {
  const hit = await D.getActor(deps.db, did);
  if (hit && Date.parse(hit.fetchedAt) > deps.now() - 300_000) return hit.actor;
  const a = await deps.atproto.actor(did);
  await D.upsertActor(deps.db, a, iso(deps));
  return a;
}
/** Whole-league read screens use the cached profile or a DID fallback, never a
 * network request per member. Sign-in and writes refresh individual actors. */
export async function cachedActors(deps: AppDeps, dids: string[]): Promise<Map<string, C.Actor>> {
  const cached = await D.getActors(deps.db, dids);
  for (const did of dids) if (!cached.has(did)) cached.set(did, { did, handle: did });
  return cached;
}
export async function action(deps: AppDeps, l: D.LeagueRow, did: string) {
  const [rounds, voted, entries] = await Promise.all([
    D.listRoundInfos(deps.db, l, deps.now()), D.votedRounds(deps.db, l.id, did),
    D.all<{ round: number; author_did: string }>(deps.db, `SELECT round, author_did FROM checkins_index WHERE league_id = ? AND period = 'weekly'`, l.id),
  ]);
  const votedSet = new Set(voted);
  const authors = new Map<number, string[]>();
  for (const entry of entries) {
    const group = authors.get(entry.round) ?? [];
    group.push(entry.author_did);
    authors.set(entry.round, group);
  }
  const next = R.nextAction(rounds.map(r => ({ ...r, checkinAuthors: authors.get(r.n) ?? [], iVoted: votedSet.has(r.n) })), did);
  return { cta: next.cta, round: rounds.find(r => r.n === next.n)! };
}
export async function results(deps: AppDeps, l: D.LeagueRow, n: number, did: string) {
  const entries = await D.listRoundCheckins(deps.db, l.id, n, did);
  const ballots = await D.listBallots(deps.db, l.id, n);
  return R.scoreRound(entries.map(c => ({ id: c.id, author: c.author.did, createdAt: Date.parse(c.createdAt) })), ballots.map(D.toBallot));
}
export async function standings(deps: AppDeps, l: D.LeagueRow, _did: string): Promise<C.StandingsResponse> {
  const data = await roundData(deps.db, l, deps.now());
  const scored = data.rounds.filter(r => r.status === 'closed').map(r => ({ n: r.n, results: data.score(r) }));
  const s = R.computeStandings(await D.memberDids(deps.db, l.id), scored);
  const actors = await cachedActors(deps, s.rows.map(r => r.did));
  return { league: D.toLeagueRef(l), throughRound: s.throughRound, scoring: R.POINTS,
    standings: s.rows.map(r => ({ actor: actors.get(r.did)!, points: r.points, rank: r.rank, roundWins: r.roundWins })) };
}
export function recordTarget(uri: string) {
  const t = S.parseRecordUri(uri);
  if (!t) throw new Error('Invalid indexed record URI');
  return t;
}
export async function reader(deps: AppDeps, did: string) {
  if (deps.spaceReader) return deps.spaceReader(did);
  return S.createSpaceReader({ readerDid: did, pds: await deps.atproto.restore(did), resolveHost: S.createHostResolver(), now: deps.now });
}
export async function visibleGoal(deps: AppDeps, id: string, did: string) {
  const goal = await D.getGoal(deps.db, id);
  if (!goal) fail(404, 'not_found', 'Goal not found.');
  if (goal.league) await memberLeague(deps, goal.league.id, did);
  else if (goal.ownerDid !== did) fail(404, 'not_found', 'Goal not found.');
  return goal;
}
