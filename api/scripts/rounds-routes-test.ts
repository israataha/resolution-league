import assert from 'node:assert/strict';
import { Hono } from 'hono';
import type * as C from '../src/contract';
import { requireSession } from '../src/auth/routes';
import type { AppEnv } from '../src/app';
import * as D from '../src/db';
import { roundsRoutes } from '../src/routes/rounds';
import { errorResponse } from '../src/routes/common';
import { createTestApp } from '../src/testing/app';

const t = createTestApp({ now: Date.parse('2027-01-11T12:00:00Z') });
const app = new Hono<AppEnv>();
app.onError(errorResponse);
app.use('*', requireSession(t.deps));
app.route('/', roundsRoutes(t.deps));
const users = ['alice', 'bob', 'cara', 'dan', 'outsider'].map(n => `did:plc:${n}`);
const auth = await Promise.all(users.map(did => t.signIn(did)));
const request = (path: string, user = 0, body?: unknown) => app.request(path, {
  method: body === undefined ? 'GET' : 'POST', headers: auth[user].headers,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
await D.insertLeague(t.deps.db, { id: 'league', uri: 'at:space/did:plc:alice/com.resolutionleague.league/league', name: 'League', duration: 'month',
  mode: 'ownGoals', visibility: 'inviteOnly', startsAt: '2027-01-04T00:00:00.000Z', adminDid: users[0], membershipUri: 'member-alice' });
for (const did of users.slice(1, 4)) await D.joinLeague(t.deps.db, { leagueId: 'league', did, membershipUri: `member-${did}` });
for (const [i, did] of users.slice(0, 4).entries()) {
  await D.upsertActor(t.deps.db, { did, handle: `person${i}.test` });
  await D.setGoal(t.deps.db, { id: `g${i}`, uri: `goal-${i}`, ownerDid: did, leagueId: 'league', period: 'weekly', text: 'Goal' });
  await D.putCheckin(t.deps.db, { id: `c${i}`, uri: `checkin-${i}`, authorDid: did, leagueId: 'league', period: 'weekly', round: 1,
    goalId: `g${i}`, text: 'Checked in', createdAt: `2027-01-05T0${i}:00:00.000Z` });
}
assert.equal((await app.request('/leagues/league/rounds')).status, 401);
for (const path of ['/leagues/league/rounds', '/leagues/league/rounds/1', '/leagues/league/standings']) assert.equal((await request(path, 4)).status, 403);
for (const n of ['0', '-1', '5', '1.5', '01', 'foo']) assert.equal((await request(`/leagues/league/rounds/${n}`)).status, 404);
const detail = await (await request('/leagues/league/rounds/1')).json() as C.RoundDetail;
assert.equal(detail.status, 'voting');
assert.equal(detail.checkins.length, 4);
assert.equal('results' in detail, false);
assert.equal('myVote' in detail, false);
for (const ballot of [null, {}, { first: 'c1', second: 'c1', third: 'c2' }, { first: 'c0', second: 'c1', third: 'c2' }, { first: 'outside', second: 'c1', third: 'c2' }]) {
  const res = await app.request('/leagues/league/rounds/1/vote', { method: 'POST', headers: auth[0].headers, body: JSON.stringify(ballot) });
  assert.equal(res.status, 400, JSON.stringify(ballot));
}
const picks = { first: 'c1', second: 'c2', third: 'c3' };
assert.equal((await request('/leagues/league/rounds/1/vote', 0, picks)).status, 204);
assert.equal((await request('/leagues/league/rounds/1/vote', 0, picks)).status, 409);
const own = await (await request('/leagues/league/rounds/1')).json() as C.RoundDetail;
assert.deepEqual(own.myVote, picks);
assert.equal(own.ballotCount, 1);
assert.equal('results' in own, false);
const others = await (await request('/leagues/league/rounds/1', 1)).json() as C.RoundDetail;
assert.equal('myVote' in others, false);
assert.equal('results' in others, false);
assert.equal(JSON.stringify(others).includes('voter'), false);
const before = await (await request('/leagues/league/standings')).json() as C.StandingsResponse;
assert.equal(before.throughRound, 0);
assert.equal(before.standings.length, 4);
assert.ok(before.standings.every((r: any) => r.points === 0));
t.clock.now = Date.parse('2027-01-13T21:00:00Z');
const closed = await (await request('/leagues/league/rounds/1')).json() as C.RoundDetail;
assert.equal(closed.status, 'closed');
assert.ok(closed.results);
assert.deepEqual(closed.results.map((r: any) => [r.checkinId, r.points]), [['c1', 3], ['c2', 2], ['c3', 1], ['c0', 0]]);
assert.equal((await request('/leagues/league/rounds/1/vote', 1, { first: 'c0', second: 'c2', third: 'c3' })).status, 409);
const summaries = await (await request('/leagues/league/rounds')).json() as C.RoundSummary[];
assert.equal(summaries[0].winner?.did, users[1]);
assert.deepEqual(summaries[0].winners?.map((a: any) => a.did), [users[1]]);
assert.equal('winner' in summaries[1], false);
const score = await (await request('/leagues/league/standings')).json() as C.StandingsResponse;
assert.equal(score.throughRound, 1);
assert.equal(score.standings[0].actor.did, users[1]);
assert.equal(score.standings[0].points, 3);
assert.equal(score.standings[0].roundWins, 1);
// A second legitimate ballot creates a four-way tie; all co-winners must survive the API mapping.
t.clock.now = Date.parse('2027-01-11T12:00:00Z');
assert.equal((await request('/leagues/league/rounds/1/vote', 1, { first: 'c0', second: 'c3', third: 'c2' })).status, 204);
t.clock.now = Date.parse('2027-01-13T21:00:00Z');
const tied = await (await request('/leagues/league/rounds')).json() as C.RoundSummary[];
assert.equal(tied[0].winner?.did, users[0], 'ties display the earliest check-in first');
assert.equal(tied[0].winners?.length, 4);
const tiedStandings = await (await request('/leagues/league/standings')).json() as C.StandingsResponse;
assert.ok(tiedStandings.standings.every(row => row.rank === 1 && row.roundWins === 1 && row.points === 3));
console.log('round route authorization, ballot secrecy, validation and closed scoring OK');
