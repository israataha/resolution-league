import { isValidTid } from '@atproto/syntax';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import type * as C from '../src/contract';
import { requireSession } from '../src/auth/routes';
import type { AppEnv } from '../src/app';
import * as D from '../src/db';
import * as S from '../src/records';
import { awardsRoutes } from '../src/routes/awards';
import { errorResponse, personalSpace } from '../src/routes/common';
import { createTestApp } from '../src/testing/app';
import { fakePds } from '../src/testing/pds';

const pds = fakePds();
let refuseRecipientCopy = false;
let loseAwardResponse: 'none' | 'league' | 'copy' = 'none';
const t = createTestApp({ atproto: { restore: async did => {
  const session = await pds.restore(did);
  return { async fetch(path, init) {
    if (refuseRecipientCopy && did === 'did:plc:bob' && path.includes('createRecord')) return Response.json({ error: 'NotAuthorized' }, { status: 403 });
    const response = await session.fetch(path, init);
    if (path.includes('createRecord') && ((loseAwardResponse === 'league' && did === 'did:plc:alice') || (loseAwardResponse === 'copy' && did === 'did:plc:bob'))) throw new Error('injected lost PDS write response');
    return response;
  } };
} }, spaceReader: pds.spaceReader });
const app = new Hono<AppEnv>();
app.onError(errorResponse);
app.use('*', requireSession(t.deps));
app.route('/', awardsRoutes(t.deps));
const dids = ['alice', 'bob', 'cara', 'outsider'].map(n => `did:plc:${n}`);
const auth = await Promise.all(dids.map(d => t.signIn(d)));
const request = (path: string, user = 0, body?: unknown) => app.request(path, { method: body === undefined ? 'GET' : 'POST', headers: auth[user].headers,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const space = S.spaceRef(dids[0], 'league');
await D.insertLeague(t.deps.db, { id: 'league', uri: space, name: 'Shared league', duration: 'month', mode: 'ownGoals', visibility: 'inviteOnly',
  startsAt: '2027-01-04T00:00:00.000Z', adminDid: dids[0], membershipUri: 'm1' });
for (const did of dids.slice(1, 3)) await D.joinLeague(t.deps.db, { leagueId: 'league', did, membershipUri: `member-${did}` });
await D.insertLeague(t.deps.db, { id: 'secret', uri: S.spaceRef(dids[1], 'secret'), name: 'Secret league', duration: 'month', mode: 'ownGoals', visibility: 'inviteOnly',
  startsAt: '2027-01-04T00:00:00.000Z', adminDid: dids[1], membershipUri: 'm2' });
const award = { subjectDid: dids[1], title: '😀'.repeat(40), description: '😀'.repeat(300) };
assert.equal((await app.request('/profiles/did:plc:bob')).status, 401);
assert.equal((await request('/leagues/league/awards', 1, award)).status, 403);
assert.equal((await request('/leagues/league/awards', 3, award)).status, 403);
assert.equal((await request('/leagues/league/awards', 0, { ...award, subjectDid: dids[3] })).status, 400);
for (const body of [{}, { ...award, title: '' }, { ...award, title: 123 }, { ...award, description: false }]) assert.equal((await request('/leagues/league/awards', 0, body)).status, 400);
const cluster = 'a' + '\u0301'.repeat(5);
for (const fields of [
  { title: 'a'.repeat(41) }, { title: cluster.repeat(37) },
  { description: 'a'.repeat(301) }, { description: cluster.repeat(273) },
]) {
  assert.equal((await request('/leagues/league/awards', 0, { ...award, ...fields })).status, 400);
}
for (const legacyName of ['a'.repeat(81), cluster.repeat(73)]) {
  await t.deps.db.prepare('UPDATE leagues SET name = ? WHERE id = ?').bind(legacyName, 'league').run();
  assert.equal((await request('/leagues/league/awards', 0, award)).status, 409);
}
await t.deps.db.prepare('UPDATE leagues SET name = ? WHERE id = ?').bind('😀'.repeat(80), 'league').run();
assert.deepEqual(pds.calls.slice(), [], 'invalid awards never contact the PDS');
assert.equal(pds.records.size, 0, 'rejected requests have no PDS side effects');
const res = await request('/leagues/league/awards', 0, award);
assert.equal(res.status, 201, await res.clone().text());
const created = await res.json() as C.Award;
assert.equal(created.subject.did, dids[1]);
assert.equal(created.league.id, 'league');
assert.equal(created.title, award.title);
assert.ok(pds.records.has(created.uri));
assert.ok(pds.records.has(S.recordUri(personalSpace(dids[1]), dids[1], S.COLLECTIONS.award, S.rkeyOf(created.uri))), 'award copied to recipient private Space');
assert.equal((await D.listAwardsFor(t.deps.db, dids[1])).length, 1);
await D.putAward(t.deps.db, { id: 'secret-award', uri: 'secret-award-uri', leagueId: 'secret', subjectDid: dids[1], title: 'Secret award' });
const own = await (await request('/profiles/did:plc:bob', 1)).json() as C.ProfileResponse;
assert.equal(own.leagues.length, 2);
assert.equal(own.awards.length, 2);
const shared = await (await request('/profiles/did:plc:bob')).json() as C.ProfileResponse;
assert.deepEqual(shared.leagues.map((l: any) => l.id), ['league']);
assert.deepEqual(shared.awards.map((a: any) => a.id), [created.id]);
const outsider = await (await request('/profiles/did:plc:bob', 3)).json() as C.ProfileResponse;
assert.deepEqual(outsider.leagues, []);
assert.deepEqual(outsider.awards, []);
refuseRecipientCopy = true;
const failed = await request('/leagues/league/awards', 0, award);
assert.equal(failed.status, 403);
assert.equal(pds.records.size, 2, 'failed private copy rolls back league award');
assert.equal((await D.listAwardsFor(t.deps.db, dids[1])).length, 2, 'failed award never indexed');
t.clock.now = Date.parse('2027-02-01T00:00:00Z');
const finalVoting = await (await request('/profiles/did:plc:bob', 1)).json() as C.ProfileResponse;
assert.ok(finalVoting.leagues.every((l: any) => l.status === 'active'), 'final voting keeps profile league active beyond end week');
t.clock.now = Date.parse('2027-02-04T00:00:00Z');
const finished = await (await request('/profiles/did:plc:bob', 1)).json() as C.ProfileResponse;
assert.ok(finished.leagues.every((l: any) => l.status === 'finished' && l.finalRank === 1));
console.log('award authorization, private copy, failure rollback and profile privacy OK');


// A committed insert with a lost response must not delete either Space record.
refuseRecipientCopy = false;
const originalDb = t.deps.db;
let dbFailure: 'none' | 'before' | 'after' | 'unknown' = 'none';
let dbUnavailable = false;
function injectStatement(statement: D.DbStatement, sql: string): D.DbStatement {
  return {
    bind: (...values) => injectStatement(statement.bind(...values), sql),
    all: async <T>() => statement.all<T>(),
    first: async <T>() => {
      if (dbUnavailable && sql.includes('awards_index')) throw new Error('injected unavailable index verification');
      return statement.first<T>();
    },
    run: async () => {
      if (sql.startsWith('INSERT INTO awards_index') && dbFailure === 'before') throw new Error('injected rejected award insert');
      const result = await statement.run();
      if (sql.startsWith('INSERT INTO awards_index') && (dbFailure === 'after' || dbFailure === 'unknown')) {
        dbUnavailable = dbFailure === 'unknown';
        throw new Error('injected lost award insert response');
      }
      return result;
    },
  };
}
t.deps.db = { prepare: sql => injectStatement(originalDb.prepare(sql), sql), batch: statements => originalDb.batch(statements) };
const originalConsoleError = console.error;
console.error = () => {}; // Expected errors below are asserted and never reach a live PDS.
try {
  const baseline = pds.records.size;
  for (const lost of ['league', 'copy'] as const) {
    loseAwardResponse = lost;
    const before = pds.calls.length;
    assert.equal((await request('/leagues/league/awards', 0, award)).status, 500);
    assert.equal(pds.records.size, baseline, `${lost}: lost PDS write response leaves no orphan award`);
    assert.equal(pds.calls.slice(before).filter(c => c.method.endsWith('deleteRecord')).length, lost === 'league' ? 1 : 2);
  }
  loseAwardResponse = 'none';
  dbFailure = 'before';
  assert.equal((await request('/leagues/league/awards', 0, award)).status, 500);
  assert.equal(pds.records.size, baseline, 'confirmed uncommitted insert compensates both Space records');

  dbFailure = 'after';
  const beforeCommitLost = pds.calls.length;
  const recovered = await request('/leagues/league/awards', 0, award);
  assert.equal(recovered.status, 201, 'committed insert lost response recovers success');
  const recoveredAward = await recovered.json() as C.Award;
  assert.ok(await D.getAward(originalDb, recoveredAward.id));
  assert.equal(pds.records.size, baseline + 2, 'committed award retains league and private records');
  assert.equal(pds.calls.slice(beforeCommitLost).filter(c => c.method.endsWith('deleteRecord')).length, 0);

  dbFailure = 'unknown';
  const beforeUnknown = pds.calls.length;
  assert.equal((await request('/leagues/league/awards', 0, award)).status, 500);
  assert.equal(pds.records.size, baseline + 4, 'unavailable verification never destroys potentially committed records');
  assert.equal(pds.calls.slice(beforeUnknown).filter(c => c.method.endsWith('deleteRecord')).length, 0);
  assert.equal((await D.listAwardsFor(originalDb, dids[1])).length, 4, 'underlying committed index remains valid');
} finally { console.error = originalConsoleError; }
console.log('award lost-response recovery OK: PDS failures compensated, committed/unknown D1 state preserved');

for (const record of pds.records.values()) { if (record.value.$type === S.COLLECTIONS.award) assert.ok(isValidTid(S.rkeyOf(record.uri))); }
