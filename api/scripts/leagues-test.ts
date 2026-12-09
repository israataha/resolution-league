import { OFFICIAL_LEAGUE_CREATOR_DID } from '../src/league-policy';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { requireSession } from '../src/auth/routes';
import type { AppEnv } from '../src/app';
import type * as C from '../src/contract';
import * as D from '../src/db';
import { leaguesRoutes } from '../src/routes/leagues';
import { errorResponse } from '../src/routes/common';
import { fakePds } from '../src/testing/pds';
import { createTestApp } from '../src/testing/app';

const pds = fakePds();
const t = createTestApp({ atproto: { restore: pds.restore }, spaceReader: pds.spaceReader });
const app = new Hono<AppEnv>();
app.onError(errorResponse);
app.use('*', requireSession(t.deps));
app.route('/', leaguesRoutes(t.deps));
const alice = await t.signIn(OFFICIAL_LEAGUE_CREATOR_DID);
const bob = await t.signIn('did:plc:bob');
const eve = await t.signIn('did:plc:eve');
const call = (method: string, path: string, who = alice, body?: unknown) => app.request(path, { method, headers: who.headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const json = async <T>(response: Response): Promise<T> => await response.json() as T;
const request = { name: 'Demo League', description: '', duration: 'month', startsAt: '2027-01-04T00:00:00.000Z', mode: 'ownGoals', visibility: 'open' };
assert.equal((await app.request('/leagues')).status, 401);
assert.equal((await call('POST', '/leagues', alice, { ...request, name: 23 })).status, 400);
const cluster = 'a' + '\u0301'.repeat(5);
for (const fields of [
  { name: 'a'.repeat(81) }, { name: cluster.repeat(73) },
  { description: 'a'.repeat(601) }, { description: cluster.repeat(546) },
  { icon: 'é'.repeat(33) }, { themeId: 'é'.repeat(33), mode: 'theme' },
]) {
  assert.equal((await call('POST', '/leagues', alice, { ...request, ...fields })).status, 400);
}
const denied = await call('POST', '/leagues', bob, { ...request, adminDid: OFFICIAL_LEAGUE_CREATOR_DID });
assert.equal(denied.status, 403);
assert.equal((await denied.json() as C.ApiError).error, 'forbidden');
assert.equal(pds.calls.length, 0, 'invalid requests never reach PDS');
assert.equal((await call('POST', '/leagues', alice, { ...request, startsAt: '2027-01-04' })).status, 400);
assert.equal((await call('POST', '/leagues', alice, { ...request, mode: 'theme' })).status, 400);
const made = await call('POST', '/leagues', alice, { ...request, name: '😀'.repeat(80), description: '😀'.repeat(600), icon: 'é'.repeat(32) });
assert.equal(made.status, 201, await made.clone().text());
const { id, inviteUrl } = await json<C.CreateLeagueResponse>(made);
const code = inviteUrl.split('/').at(-1)!;
assert.equal((await D.getLeague(t.deps.db, id))?.member_count, 1);
assert.ok(pds.calls.some(c => c.method.endsWith('applyWrites') && c.did === OFFICIAL_LEAGUE_CREATOR_DID));
assert.equal((await json<C.ListMyLeaguesResponse>(await call('GET', '/leagues'))).length, 1);
assert.equal((await json<C.ListOpenLeaguesResponse>(await call('GET', '/leagues/open', bob)))[0].id, id);
assert.deepEqual(await (await call('GET', '/leagues/open')).json(), [], 'existing members excluded');
assert.equal((await call('GET', '/leagues/open?duration=nope')).status, 400);
assert.equal((await call('GET', `/leagues/${id}`, bob)).status, 403);
assert.equal((await call('POST', `/leagues/${id}/invites`, bob)).status, 403);
const preview = await app.request(`/invites/${code}`);
assert.equal(preview.status, 200, 'invite preview works before sign-in');
assert.equal((await json<C.InvitePreview>(preview)).league.memberCount, 1);
assert.equal((await call('POST', `/leagues/${id}/join`, bob)).status, 200);
assert.equal((await call('POST', `/leagues/${id}/join`, bob)).status, 409);
assert.equal((await D.getLeague(t.deps.db, id))?.member_count, 2);
assert.ok(pds.calls.some(c => c.method.endsWith('putMembers') && c.did === OFFICIAL_LEAGUE_CREATOR_DID && c.body.members.some((m: { did: string }) => m.did === 'did:plc:bob')), 'join runs member policy update as authority');
assert.ok(pds.calls.some(c => c.method.endsWith('putRecord') && c.did === 'did:plc:bob'), 'join writes membership in joining member repo');
const detail = await json<C.LeagueDetail>(await call('GET', `/leagues/${id}`, bob));
assert.equal(detail.icon, 'é'.repeat(32));
assert.equal(detail.isAdmin, false);
assert.equal(detail.members.length, 2);
assert.equal(detail.members.find((m: { actor: { did: string } }) => m.actor.did === OFFICIAL_LEAGUE_CREATOR_DID)!.role, 'admin');
assert.equal(detail.round.status, 'checkin');
assert.equal(detail.me.cta, 'checkin');
const times = { checkinDueAt: '2027-01-08T12:00:00.000Z', votingClosesAt: '2027-01-10T12:00:00.000Z' };
assert.equal((await call('PUT', `/leagues/${id}/rounds/1/schedule`, bob, times)).status, 403);
assert.equal((await call('PUT', `/leagues/${id}/rounds/0/schedule`, alice, times)).status, 404);
assert.equal((await call('PUT', `/leagues/${id}/rounds/1/schedule`, alice, { ...times, checkinDueAt: 'nonsense' })).status, 400);
const scheduled = await call('PUT', `/leagues/${id}/rounds/1/schedule`, alice, times);
assert.equal(scheduled.status, 200);
assert.equal((await json<C.RoundInfo>(scheduled)).customSchedule, true);
assert.equal((await call('POST', `/invites/${code}/join`, eve)).status, 200);
assert.equal((await D.getInvite(t.deps.db, code))?.invite.use_count, 1);

const privateMade = await json<C.CreateLeagueResponse>(await call('POST', '/leagues', eve, {
  ...request, name: 'Lunch break reading', description: 'Read a chapter at lunch.', mode: 'theme', themeId: 'reading', icon: 'reading', visibility: 'inviteOnly',
}));
assert.equal(new URL(privateMade.inviteUrl).pathname.split('/')[1], 'i');
const privateDetail = await json<C.LeagueDetail>(await call('GET', `/leagues/${privateMade.id}`, eve));
assert.equal(privateDetail.theme?.id, 'reading');
assert.equal(privateDetail.description, 'Read a chapter at lunch.');
assert.equal(privateDetail.icon, 'reading');
assert.ok(privateDetail.isAdmin);
assert.equal((await json<C.InvitePreview>(await app.request('/invites/' + privateMade.inviteUrl.split('/').pop()))).league.icon, 'reading');
assert.equal((await call('POST', `/leagues/${privateMade.id}/join`, bob)).status, 403);
assert.equal((await json<C.ListOpenLeaguesResponse>(await call('GET', '/leagues/open', bob))).length, 0, 'invite-only league absent from open discovery');
const privateCode = privateMade.inviteUrl.split('/').at(-1);
assert.equal((await call('POST', `/invites/${privateCode}/join`, bob)).status, 200);
// Simulate a league created before open creation was restricted.
await D.run(t.deps.db, "UPDATE leagues SET visibility = 'open' WHERE id = ?", privateMade.id);
const outsider = await t.signIn('did:plc:outsider');
const discoverable = await json<C.ListOpenLeaguesResponse>(await call('GET', '/leagues/open', outsider));
assert.ok(discoverable.some(l => l.id === id));
assert.ok(discoverable.every(l => l.id !== privateMade.id));
const callsBeforeJoin = pds.calls.length;
assert.equal((await call('POST', `/leagues/${privateMade.id}/join`, outsider)).status, 403);
assert.equal(pds.calls.length, callsBeforeJoin);
assert.equal((await call('GET', `/leagues/${privateMade.id}`, bob)).status, 200);
assert.equal((await call('POST', `/invites/${privateCode}/join`, outsider)).status, 200);
const expired = await D.createInvite(t.deps.db, { leagueId: privateMade.id, createdBy: 'did:plc:eve', expiresAt: '2027-01-01T00:00:00.000Z' });
assert.equal((await app.request(`/invites/${expired.code}`)).status, 404);
assert.equal((await call('POST', `/invites/${expired.code}/join`, eve)).status, 404);
assert.equal((await call('POST', '/leagues', alice, { ...request, mode: 'theme', themeId: 'reading' })).status, 201);
t.clock.now = Date.parse('2027-01-09T12:00:00.000Z');
assert.equal((await call('PUT', `/leagues/${id}/rounds/1/schedule`, alice, { ...times, checkinDueAt: '2027-01-07T12:00:00.000Z' })).status, 409, 'cannot change closed check-in window');
t.clock.now = Date.parse('2027-01-12T12:00:00.000Z');
assert.equal((await call('PUT', `/leagues/${id}/rounds/1/schedule`, alice, times)).status, 409);
t.clock.now = Date.parse('2027-03-01T00:00:00.000Z');
assert.equal((await call('POST', `/leagues/${id}/join`, await t.signIn('did:plc:late'))).status, 409);
assert.equal((await app.request(`/invites/${code}`)).status, 404);
console.log('league routes OK: create, discovery, membership, invites, detail, and schedules');

// Failure injection uses the same handlers and in-memory PDS; no live state.
const recoveryPds = fakePds();
let failure: 'none' | 'membership-record' | 'grant-response' | 'league-records' | 'db-batch' | 'db-committed' | 'invite' = 'none';
const recovery = createTestApp({ atproto: { restore: async did => {
  const session = await recoveryPds.restore(did);
  return { fetch: async (path, init) => {
    if (failure === 'membership-record' && path.endsWith('com.atproto.space.putRecord')) throw new Error('injected membership write failure');
    const response = await session.fetch(path, init);
    if (failure === 'grant-response' && path.endsWith('com.atproto.memberspace.putMembers')) throw new Error('injected lost grant response');
    if (failure === 'league-records' && path.endsWith('com.atproto.space.applyWrites')) throw new Error('injected lost league write response');
    return response;
  } };
} } });
const originalDb = recovery.deps.db;
recovery.deps.db = {
  prepare: sql => {
    if (failure === 'invite' && sql.startsWith('INSERT INTO invites')) throw new Error('injected invite failure');
    return originalDb.prepare(sql);
  },
  batch: async statements => {
    if (failure === 'db-batch') throw new Error('injected transaction failure');
    const result = await originalDb.batch(statements);
    if (failure === 'db-committed') throw new Error('injected lost transaction response');
    return result;
  },
};
const recoveryApp = new Hono<AppEnv>();
recoveryApp.onError(errorResponse);
recoveryApp.use('*', requireSession(recovery.deps));
recoveryApp.route('/', leaguesRoutes(recovery.deps));
const owner = await recovery.signIn(OFFICIAL_LEAGUE_CREATOR_DID), newcomer = await recovery.signIn('did:plc:newcomer');
const recoveryCall = (method: string, path: string, who = owner, body?: unknown) => recoveryApp.request(path, { method, headers: who.headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const recoveryCreated = await json<C.CreateLeagueResponse>(await recoveryCall('POST', '/leagues', owner, request));
const recoveryLeague = (await D.getLeague(originalDb, recoveryCreated.id))!;
const savedConsoleError = console.error;
console.error = () => {}; // Expected injected errors are asserted below.
try {
  for (const mode of ['membership-record', 'grant-response', 'db-batch'] as const) {
    failure = mode;
    const before = recoveryPds.calls.length;
    assert.equal((await recoveryCall('POST', `/leagues/${recoveryCreated.id}/join`, newcomer)).status, 500);
    assert.equal(await D.getMember(originalDb, recoveryCreated.id, 'did:plc:newcomer'), null);
    const operations = recoveryPds.calls.slice(before);
    assert.ok(operations.some(c => c.method.endsWith('putMembers')), `${mode}: grant attempted`);
    assert.ok(operations.some(c => c.method.endsWith('removeMembers') && c.body.dids.includes('did:plc:newcomer')), `${mode}: orphan grant revoked`);
    assert.equal(recoveryPds.records.has(`${recoveryLeague.uri}/did:plc:newcomer/com.resolutionleague.membership/self`), false, `${mode}: no orphan membership record`);
    assert.equal(await D.first(originalDb, 'SELECT key FROM mutation_locks WHERE key = ?', JSON.stringify(['join', recoveryCreated.id, 'did:plc:newcomer'])), null, `${mode}: mutation lease released`);
  }
  failure = 'db-committed';
  const beforeCommitted = recoveryPds.calls.length;
  assert.equal((await recoveryCall('POST', `/leagues/${recoveryCreated.id}/join`, newcomer)).status, 500);
  assert.ok(await D.getMember(originalDb, recoveryCreated.id, 'did:plc:newcomer'), 'lost response retains committed authoritative member');
  assert.equal(recoveryPds.calls.slice(beforeCommitted).some(c => c.method.endsWith('removeMembers')), false, 'never revoke an indexed member');
  assert.equal(recoveryPds.records.has(`${recoveryLeague.uri}/did:plc:newcomer/com.resolutionleague.membership/self`), true);
  failure = 'none';
  const beforeDuplicate = recoveryPds.calls.length;
  assert.equal((await recoveryCall('POST', `/leagues/${recoveryCreated.id}/join`, newcomer)).status, 409);
  assert.equal(recoveryPds.calls.length, beforeDuplicate, 'duplicate join cannot affect existing PDS membership');

  for (const mode of ['league-records', 'db-batch'] as const) {
    failure = mode;
    const before = recoveryPds.calls.length;
    assert.equal((await recoveryCall('POST', '/leagues', owner, request)).status, 500);
    const operations = recoveryPds.calls.slice(before);
    const createdSpace = operations.find(c => c.method.endsWith('createSpace'));
    const deletedSpace = operations.find(c => c.method.endsWith('deleteSpace'));
    assert.ok(createdSpace && deletedSpace, `${mode}: orphan Space deleted`);
    assert.equal(deletedSpace.body.space, `at:space/${OFFICIAL_LEAGUE_CREATOR_DID}/com.resolutionleague.league/${createdSpace.body.skey}`);
  }
  for (const mode of ['db-committed', 'invite'] as const) {
    failure = mode;
    const before = recoveryPds.calls.length;
    const leagueCount = (await D.listLeaguesForMember(originalDb, OFFICIAL_LEAGUE_CREATOR_DID)).length;
    assert.equal((await recoveryCall('POST', '/leagues', owner, request)).status, 500);
    assert.equal((await D.listLeaguesForMember(originalDb, OFFICIAL_LEAGUE_CREATOR_DID)).length, leagueCount + 1, `${mode}: indexed league survives`);
    assert.equal(recoveryPds.calls.slice(before).some(c => c.method.endsWith('deleteSpace')), false, `${mode}: committed league Space retained`);
  }
} finally { console.error = savedConsoleError; }
console.log('league failure recovery OK: orphan grants/Spaces removed, committed memberships/leagues retained');

// A second isolate/device cannot race compensation against an in-flight join.
failure = 'none';
const concurrent = await recovery.signIn('did:plc:concurrent');
let releaseGrant!: () => void, signalGrant!: () => void;
const grantHeld = new Promise<void>(resolve => { releaseGrant = resolve; });
const grantStarted = new Promise<void>(resolve => { signalGrant = resolve; });
const priorRestore = recovery.deps.atproto.restore;
recovery.deps.atproto.restore = async did => {
  const session = await priorRestore(did);
  return { fetch: async (path, init) => {
    const response = await session.fetch(path, init);
    if (path.endsWith('com.atproto.memberspace.putMembers')) { signalGrant(); await grantHeld; }
    return response;
  } };
};
const beforeConcurrent = recoveryPds.calls.length;
const firstJoin = recoveryCall('POST', `/leagues/${recoveryCreated.id}/join`, concurrent);
await grantStarted;
try {
  assert.equal((await recoveryCall('POST', `/leagues/${recoveryCreated.id}/join`, concurrent)).status, 409, 'overlapping join fails before PDS mutation');
} finally { releaseGrant(); }
assert.equal((await firstJoin).status, 200);
const concurrentOperations = recoveryPds.calls.slice(beforeConcurrent);
assert.equal(concurrentOperations.filter(c => c.method.endsWith('putMembers')).length, 1);
assert.equal(concurrentOperations.filter(c => c.method.endsWith('removeMembers')).length, 0);
assert.ok(await D.getMember(originalDb, recoveryCreated.id, 'did:plc:concurrent'));
console.log('concurrent joins OK: one grant and one authoritative member');

// Use a disposable league and a missing response from its PDS. All unrelated leagues survive.
t.clock.now = Date.parse('2027-01-05T12:00:00Z');
const disposable = await json<C.CreateLeagueResponse>(await call('POST', '/leagues', alice, request));
const path = '/leagues/' + disposable.id;
const invite = '/invites/' + disposable.inviteUrl.split('/').at(-1);
assert.equal((await call('POST', path + '/join', bob)).status, 200);
assert.equal((await app.request(path, { method: 'DELETE' })).status, 401);
assert.equal((await call('DELETE', path, bob)).status, 403);
assert.equal((await call('GET', path)).status, 200);
await D.run(t.deps.db, "INSERT INTO goals_index (id, uri, owner_did, league_id, period, text, starts_at, created_at) VALUES ('del-goal','goal-uri','owner',?,'weekly','a','now','now'),('keep-private','private-uri','owner',NULL,'monthly','a','now','now')", disposable.id);
await D.run(t.deps.db, "INSERT INTO checkins_index (id, uri, author_did, league_id, period, round, goal_id, text, created_at) VALUES ('del-entry','entry-uri','owner',?,'weekly',1,'del-goal','a','now'),('keep-entry','private-entry','owner',NULL,'monthly',NULL,'keep-private','a','now')", disposable.id);
await D.run(t.deps.db, "INSERT INTO awards_index (id, uri, league_id, subject_did, title, awarded_at) VALUES ('del-award','award-uri',?,'owner','a','now')", disposable.id);
assert.equal((await call('DELETE', path, eve)).status, 403);
const restoreDeletion = t.deps.atproto.restore;
t.deps.atproto.restore = async did => {
  const session = await restoreDeletion(did);
  return { fetch: (url, init) => url.endsWith('.deleteSpace')
    ? Promise.resolve(Response.json({ error: 'TemporarilyUnavailable' }, { status: 503 }))
    : session.fetch(url, init) };
};
assert.equal((await call('DELETE', path)).status, 500);
assert.equal((await call('GET', path)).status, 200, 'Admin can retry from the league after a failed Space deletion.');
assert.equal((await D.first<{ completed: number }>(t.deps.db, 'SELECT completed FROM league_deletions WHERE league_id = ?', disposable.id))?.completed, 0);
t.deps.atproto.restore = restoreDeletion;
assert.equal((await call('DELETE', path)).status, 204);
assert.equal((await call('GET', path)).status, 404);
assert.equal((await app.request(invite)).status, 404);
assert.equal((await call('GET', '/leagues/open', eve)).status, 200);
assert.ok(!(await json<C.ListMyLeaguesResponse>(await call('GET', '/leagues', bob))).some(l => l.id === disposable.id));
assert.equal((await call('DELETE', path, bob)).status, 404);

assert.equal((await call('DELETE', path)).status, 204);
assert.equal((await call('DELETE', '/leagues/nonexistent')).status, 404);
assert.ok(pds.calls.some(c => c.method.endsWith('.deleteSpace') && c.did === OFFICIAL_LEAGUE_CREATOR_DID && c.body.space.endsWith('/' + disposable.id)));
await assert.rejects(D.run(t.deps.db, 'INSERT INTO awards_index (id, uri, league_id, subject_did, title, awarded_at) VALUES (?,?,?,?,?,?)', 'late', 'at://late', disposable.id, 'did:plc:bob', 'Late award', '2027-01-01'), /FOREIGN KEY/);
console.log('admin deletion, PDS retry, access revocation, concurrent index guard and idempotency OK');

for (const table of ['goals_index','checkins_index','awards_index','invites','league_members','ballots','round_schedules']) {
  assert.equal((await D.first<{ n: number }>(t.deps.db, `SELECT count(*) AS n FROM ${table} WHERE league_id = ?`, disposable.id))?.n, 0);
}
assert.ok(await D.first(t.deps.db, "SELECT id FROM goals_index WHERE id='keep-private'"));
assert.ok(await D.first(t.deps.db, "SELECT id FROM checkins_index WHERE id='keep-entry'"));
assert.ok(await D.getLeague(t.deps.db, id));

// Change the authority's existing record in place, then compare the public invite and member view.
const renamed = await json<C.CreateLeagueResponse>(await call('POST', '/leagues', alice, request));
const renamePath = '/leagues/' + renamed.id;
assert.equal((await call('POST', renamePath + '/join', bob)).status, 200);
assert.equal((await call('PATCH', renamePath, bob, { name: 'No' })).status, 403);
assert.equal((await app.request(renamePath, { method: 'PATCH' })).status, 401);
for (const body of [{ name: '  ' }, { name: 'x'.repeat(81) }, { name: 'Valid', visibility: 'open' }]) {
  assert.equal((await call('PATCH', renamePath, alice, body)).status, 400);
}
const leagueRecord = [...pds.records.values()].find(r => r.uri.includes('/' + renamed.id + '/') && r.value.$type === 'com.resolutionleague.leagueInfo')!;
assert.ok(leagueRecord);
const original = { ...leagueRecord.value };
let uncertain = true;
let startedRename!: () => void, resumeRename!: () => void;
const waiting = new Promise<void>(resolve => { startedRename = resolve; });
const resume = new Promise<void>(resolve => { resumeRename = resolve; });
t.deps.atproto.restore = async did => {
  const session = await restoreDeletion(did);
  return { fetch: async (url, init) => {
    const result = await session.fetch(url, init);
    if (uncertain && url.endsWith('.putRecord')) {
      uncertain = false; startedRename(); await resume;
      throw new Error('lost acknowledgment');
    }
    return result;
  } };
};
const rename = call('PATCH', renamePath, alice, { name: '  Updated League  ' });
await waiting;
assert.equal((await call('DELETE', renamePath)).status, 409);
assert.equal((await call('PATCH', renamePath, alice, { name: 'Overlap' })).status, 409);
resumeRename();
assert.equal((await rename).status, 204);
t.deps.atproto.restore = restoreDeletion;
assert.equal((await call('PATCH', renamePath, alice, { name: 'Updated League' })).status, 204);
assert.deepEqual(pds.records.get(leagueRecord.uri)?.value, { ...original, name: 'Updated League' });
assert.equal((await json<C.LeagueDetail>(await call('GET', renamePath, bob))).name, 'Updated League');
assert.equal((await json<C.InvitePreview>(await app.request('/invites/' + renamed.inviteUrl.split('/').at(-1)))).league.name, 'Updated League');
console.log('admin rename OK: validated name, same record and invite, concurrent deletion blocked, lost response recovered');

const themed = await json<C.CreateLeagueResponse>(await call('POST', '/leagues', alice, {
  ...request, mode: 'theme', themeId: 'reading', duration: 'annual', sharedGoal: '  Read six biographies  ',
}));
const themedPath = '/leagues/' + themed.id;
const themedInvite = '/invites/' + themed.inviteUrl.split('/').at(-1);
assert.equal((await call('POST', themedPath + '/join', bob)).status, 200);
const readMember = async () => json<C.LeagueDetail>(await call('GET', themedPath, bob));
assert.equal((await readMember()).sharedGoal, 'Read six biographies');
assert.equal((await call('PATCH', themedPath, bob, { sharedGoal: 'No' })).status, 403);
for (const body of [{}, { sharedGoal: '   ' }, { sharedGoal: 'X'.repeat(301) }]) {
  assert.equal((await call('PATCH', themedPath, alice, body)).status, 400);
}
const independentGoal = (await readMember()).me;
assert.equal((await call('PATCH', themedPath, alice, { name: 'New name', sharedGoal: 'Read three mysteries' })).status, 204);
assert.equal((await readMember()).theme?.sharedGoal, 'Read three mysteries');
assert.deepEqual((await readMember()).me, independentGoal);
assert.equal((await json<C.InvitePreview>(await app.request(themedInvite))).league.sharedGoal, 'Read three mysteries');
const authority = [...pds.records.values()].find(r => r.uri.includes('/' + themed.id + '/') && r.value.$type === 'com.resolutionleague.leagueInfo');
assert.equal(authority?.value.sharedGoal, 'Read three mysteries');
assert.equal(authority?.value.name, 'New name');
const readingDefault = await json<C.CreateLeagueResponse>(await call('POST','/leagues',alice,{ ...request, mode: 'theme', themeId: 'reading', duration:'annual' }));
assert.equal((await json<C.LeagueDetail>(await call('GET','/leagues/'+readingDefault.id))).sharedGoal,'Read 12 books this year');
assert.equal((await call('PATCH', renamePath, alice, { sharedGoal: 'Unexpected' })).status, 400);
console.log('themed shared targets: creation, admin edits, member and invite readback, canonical record, annual default OK');


for (const themeId of ['cooking', 'outdoors', 'art', 'language', 'connection']) {
  const created = await call('POST', '/leagues', alice, { ...request, mode: 'theme', themeId });
  assert.equal(created.status, 201);
  const { id } = await json<C.CreateLeagueResponse>(created);
  const detail = await json<C.LeagueDetail>(await call('GET', `/leagues/${id}`, alice));
  assert.equal(detail.theme?.id, themeId);
  assert.ok(detail.sharedGoal?.length);
}

const scheduleStart = Date.parse('2028-01-03T00:00:00Z'), dayMs = 86400000;
const dates = (n: number) => Array.from({ length: n }, (_, i) => ({
  checkinDueAt: new Date(scheduleStart + (7*i+5)*dayMs).toISOString(),
  votingClosesAt: new Date(scheduleStart + (7*i+8)*dayMs).toISOString(),
}));
const scheduleLeague = { ...request, startsAt: new Date(scheduleStart).toISOString() };
for (const [duration, count] of Object.entries({month:4,quarter:13,annual:52})) {
  const roundSchedules = dates(count);
  const made = await call('POST','/leagues',alice,{...scheduleLeague,duration,roundSchedules});
  assert.equal(made.status,201);
  const rows = await D.listSchedules(t.deps.db,(await json<C.CreateLeagueResponse>(made)).id);
  assert.deepEqual(rows.map(r=>({checkinDueAt:r.checkin_due_at,votingClosesAt:r.voting_closes_at})),roundSchedules);
}
const noOverride = await json<C.CreateLeagueResponse>(await call('POST','/leagues',alice,scheduleLeague));
assert.deepEqual(await D.listSchedules(t.deps.db,noOverride.id),[]);
const invalidDates = dates(4);
for (const roundSchedules of [null, [], dates(3), dates(5), [...invalidDates.slice(0,3), {checkinDueAt:'2028-02-30T00:00:00Z',votingClosesAt:'not a date'}],
  [{...invalidDates[0], votingClosesAt:invalidDates[0].checkinDueAt},...invalidDates.slice(1)],
  [invalidDates[1],...invalidDates.slice(1)]]) {
  const callsBefore: number = pds.calls.length;
  assert.equal((await call('POST','/leagues',alice,{...scheduleLeague,roundSchedules})).status,400);
  assert.equal(pds.calls.length,callsBefore);
}
console.log('creation schedules: 4/13/52 stored, default omission and invalid/partial inputs verified');
