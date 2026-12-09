// Regression: an annual league must fit D1's 50-query free-plan request budget.
import assert from 'node:assert/strict';
import type { Db, DbStatement } from '../src/db';
import * as D from '../src/db';
import type * as C from '../src/contract';
import { buildApp } from '../src/app';
import { createTestApp } from '../src/testing/app';

let profileFetches = 0;
const t = createTestApp({ now: Date.parse('2027-02-01T00:00:00.000Z'), atproto: { actor: async did => {
  profileFetches++;
  return { did, handle: `${did.split(':').pop()}.test` };
} } });
const admin = 'did:plc:alice';
const auth = await t.signIn(admin);
await D.insertLeague(t.deps.db, { id: 'annual', uri: 'at:space/did:plc:alice/com.resolutionleague.league/annual', name: 'Annual demo',
  duration: 'annual', mode: 'ownGoals', visibility: 'open', startsAt: '2026-01-01T00:00:00.000Z', adminDid: admin, membershipUri: 'admin-membership' });
const dids = [admin, ...Array.from({ length: 99 }, (_, i) => `did:plc:member${i}`)];
for (const did of dids.slice(1)) await D.joinLeague(t.deps.db, { leagueId: 'annual', did, membershipUri: `member-${did}` });
// Deliberately no cached actors: a large screen must tolerate missing cache data
// without 100 network requests and corresponding cache upserts.
for (let n = 1; n <= 52; n++) {
  for (let i = 0; i < 3; i++) await D.putCheckin(t.deps.db, { id: `round${n}-${i}`, uri: `checkin-${n}-${i}`,
    authorDid: dids[i + 1], period: 'weekly', leagueId: 'annual', round: n, goalId: 'goal', text: 'Progress', createdAt: `2026-01-01T00:00:0${i}.000Z` });
  await D.castBallot(t.deps.db, { leagueId: 'annual', round: n, voterDid: admin,
    ballot: { first: `round${n}-0`, second: `round${n}-1`, third: `round${n}-2` } });
}
const db = t.deps.db;
let queries = 0;
const originals = new WeakMap<DbStatement, DbStatement>();
function counted(statement: DbStatement): DbStatement {
  const wrapped: DbStatement = {
    bind: (...args) => counted(statement.bind(...args)),
    all: async <T>() => { queries++; return statement.all<T>(); },
    first: async <T>() => { queries++; return statement.first<T>(); },
    run: async () => { queries++; return statement.run(); },
  };
  originals.set(wrapped, statement);
  return wrapped;
}
const countedDb: Db = {
  prepare: sql => counted(db.prepare(sql)),
  batch: async statements => { queries += statements.length; return db.batch(statements.map(s => originals.get(s) ?? s)); },
};
const app = buildApp({ ...t.deps, db: countedDb });
async function request<T>(path: string): Promise<T> {
  queries = 0;
  profileFetches = 0;
  const response = await app.request(path, { headers: auth.headers });
  assert.equal(response.status, 200, await response.clone().text());
  assert.ok(queries < 50, `${path}: used ${queries} D1 queries`);
  assert.ok(profileFetches <= 1, `${path}: fetched ${profileFetches} profiles`);
  console.log(`${path}: ${queries} queries, ${profileFetches} profile requests`);
  return await response.json() as T;
}
const summaries = await request<C.ListRoundsResponse>('/leagues/annual/rounds');
assert.equal(summaries.length, 52);
assert.equal(summaries[51].winner?.did, dids[1]);
assert.ok(summaries.every(r => r.checkinCount === 3 && r.status === 'closed'));
const standings = await request<C.StandingsResponse>('/leagues/annual/standings');
assert.equal(standings.throughRound, 52);
assert.equal(standings.standings.length, 100);
assert.equal(standings.standings[0].points, 52 * 3);
assert.equal(standings.standings[0].roundWins, 52);
assert.equal(standings.standings[1].points, 52 * 2);
const round = await request<C.RoundDetail>('/leagues/annual/rounds/52');
assert.equal(round.results?.[0].points, 3);
const mine = await request<C.ListMyLeaguesResponse>('/leagues');
assert.equal(mine[0].round.n, 52);
assert.equal(mine[0].cta, 'done');
const detail = await request<C.LeagueDetail>('/leagues/annual');
assert.equal(detail.members.length, 100);
assert.equal(detail.members.find(m => m.actor.did === dids[1])?.submitted, true);
console.log('annual league query budget and large-member cache fallback OK');
