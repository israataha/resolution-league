import assert from 'node:assert/strict';
import { fakePds } from '../src/testing/pds';
import { configuredGroupHost, memberGroups, searchPublicGroups } from '../src/group-directory';
import { createTestApp } from '../src/testing/app';

const host = configuredGroupHost('https://host.test', 'did:web:host.test')!;
const did = 'did:web:member.test';
let proofs = 0;
const pds = { async fetch(path: string) {
  const query = new URL(path, 'https://pds.test').searchParams;
  assert.equal(query.get('aud'), host.audience);
  assert.equal(query.get('lxm'), 'org.atgrp.internal.getActorGroups');
  return Response.json({ token: 'fixture-' + ++proofs });
}};
const app = createTestApp();
app.deps.listMemberGroups = actor => memberGroups(host, actor, pds, async (input, init) => {
  const url = new URL(String(input));
  assert.equal(url.origin, host.origin);
  assert.equal(url.searchParams.get('actor'), did);
  assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-' + proofs);
  const group = { did: 'did:web:readers.test', handle: 'readers.test' };
  return Response.json({ groups: [group], cursor: url.searchParams.has('cursor') ? undefined : 'more' });
});
assert.equal((await app.app.request('/me/groups')).status, 401);
const {headers} = await app.signIn(did);
const result = await app.app.request('/me/groups?actor=did:web:other.test', {headers});
assert.equal(result.headers.get('cache-control'), 'private, no-store');
assert.deepEqual(await result.json(), { configured: true, groups: [{did:'did:web:readers.test',handle:'readers.test',name:'readers.test'}] });
assert.equal(proofs, 2);
app.deps.listMemberGroups = async () => { throw new Error('host offline'); };
assert.equal((await app.app.request('/me/groups', {headers})).status, 503);
delete app.deps.listMemberGroups;
assert.deepEqual(await (await app.app.request('/me/groups', {headers})).json(), {configured:false, groups:[]});
console.log('Group directory authentication, pagination, isolation, outage and disabled configuration passed.');

const readers = { did: 'did:web:readers.test', handle: 'readers.test' };
const profile = { ...readers, displayName: 'Readers Club', avatar: 'https://cdn.bsky.app/img/avatar/plain/readers' };
const expectedGroup = { ...profile, url: 'https://host.test/g/readers.test' };
app.deps.searchGroups = q => searchPublicGroups(host, q, async input => {
  const url = new URL(String(input));
  if (url.pathname.endsWith('listRepos')) {
    assert.ok(['6', '100'].includes(url.searchParams.get('limit') ?? ''));
    return Response.json({ repos: [
      { did: readers.did, active: true },
      { did, active: true },
      { did: 'did:web:inactive.test', active: false },
    ] });
  }
  assert.notEqual(url.searchParams.get('group'), 'did:web:inactive.test');
  if (url.pathname.endsWith('getProfiles')) return Response.json({ profiles: [profile] });
  if (url.pathname.endsWith('searchActors')) return Response.json({ actors: [{ did }] });
  if (url.searchParams.get('group') === readers.did) return Response.json({ group: readers });
  return Response.json({ error: 'GroupNotFound' }, { status: 400 });
});
assert.deepEqual(await (await app.app.request('/groups/search?q=read', { headers })).json(),
  [expectedGroup]);
assert.deepEqual(await (await app.app.request('/groups/search', { headers })).json(),
  [expectedGroup]);
assert.equal((await app.app.request('/groups/search?q=r', { headers })).status, 400);
app.deps.searchGroups = q => searchPublicGroups(host, q, async () => new Response(null, { status: 503 }));
assert.equal((await app.app.request('/groups/search?q=read', { headers })).status, 503);

assert.equal((await app.app.request('/groups/search?q=read')).status, 401);

const expiryApp = createTestApp();
let hostCalls = 0;
expiryApp.deps.listMemberGroups = async actor => {
  assert.equal(actor, did);
  hostCalls++;
  return [];
};

const originalNow = Date.now;
const now = originalNow();
const expired = await expiryApp.signIn(did);
try {
  Date.now = () => now + 60 * 60_000;
  assert.equal((await expiryApp.app.request('/me/groups', { headers: expired.headers })).status, 401);
} finally {
  Date.now = originalNow;
}
assert.equal(hostCalls, 0);

const reconnected = await expiryApp.signIn(did);
assert.equal((await expiryApp.app.request('/me/groups', { headers: reconnected.headers })).status, 200);
assert.equal((await expiryApp.app.request('/auth/logout', { method: 'POST', headers: reconnected.headers })).status, 204);
assert.equal((await expiryApp.app.request('/me/groups', { headers: reconnected.headers })).status, 401);
assert.equal(hostCalls, 1);
console.log('Group access ends at session expiry and logout and resumes with fresh sign-in.');

const groupPds = fakePds();
const groupApp = createTestApp({ atproto: { restore: groupPds.restore } });
const creator = await groupApp.signIn('did:plc:regular');
const visitor = await groupApp.signIn(did);
groupApp.deps.getPublicGroup = async id => id === readers.did ? expectedGroup : undefined;
const groupPath = '/groups/' + encodeURIComponent(readers.did);
const createLeague = (overrides: object = {}, identity = creator) => groupApp.app.request('/leagues', {
  method: 'POST', headers: identity.headers, body: JSON.stringify({
    name: 'Group readers', description: '', duration: 'month', startsAt: '2027-01-11T00:00:00.000Z',
    mode: 'ownGoals', visibility: 'open', groupDid: readers.did, ...overrides,
  }),
});
assert.equal((await groupApp.app.request(groupPath)).status, 401);
assert.equal((await groupApp.app.request('/groups/not-a-did', { headers: visitor.headers })).status, 400);
assert.equal((await groupApp.app.request('/groups/did:web:unknown.test', { headers: visitor.headers })).status, 404);
assert.deepEqual(await (await groupApp.app.request(groupPath, { headers: visitor.headers })).json(),
  { group: expectedGroup, upcomingLeagues: [] });
groupApp.deps.listMemberGroups = async () => [];
assert.equal((await createLeague()).status, 403, 'creator must belong to the group');
assert.equal((await createLeague({}, visitor)).status, 403, 'all creators need membership to associate a group');
assert.equal((await createLeague({ visibility: 'inviteOnly' })).status, 400, 'private leagues cannot be listed');
assert.equal(groupPds.calls.length, 0, 'refused associations do not create a Space');
groupApp.deps.listMemberGroups = async () => [{ ...readers, name: 'Readers Club' }];
const published = await createLeague();
assert.equal(published.status, 201, await published.clone().text());
const { id: groupLeagueId } = await published.json() as { id: string };
assert.equal((await createLeague({ name: 'Unassociated league', groupDid: undefined })).status, 201);
assert.equal((await createLeague({ name: 'Already started', startsAt: '2027-01-04T00:00:00.000Z' })).status, 201);
for (const identity of [creator, visitor]) {
  const response = await groupApp.app.request(groupPath, { headers: identity.headers });
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const detail = await response.json() as { upcomingLeagues: { id: string; joined: boolean }[] };
  assert.deepEqual(detail.upcomingLeagues.map(({ id, joined }) => ({ id, joined })),
    [{ id: groupLeagueId, joined: identity === creator }], 'only future associated leagues are shown');
}
console.log('Group detail, public league association, visibility and membership passed.');

const upcomingPath = '/me/groups/upcoming-leagues';
groupApp.deps.listMemberGroups = async actor => actor === did ? [{ ...readers, name: "Readers Club" }] : [];
assert.equal((await groupApp.app.request(upcomingPath)).status, 401);
const upcoming = await groupApp.app.request(upcomingPath, { headers: visitor.headers });
assert.equal(upcoming.headers.get('cache-control'), 'private, no-store');
const upcomingBody = await upcoming.json() as { groups: { leagues: { id: string }[] }[] };
assert.deepEqual(upcomingBody.groups.flatMap(group => group.leagues.map(league => league.id)), [groupLeagueId]);
