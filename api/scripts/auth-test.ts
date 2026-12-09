// Tests the sign-in flow with a fake atproto client. Run: npm run test:auth
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import type { AtprotoAuth } from '../src/auth/atproto';
import { authRoutes, requireSession, type AppSession } from '../src/auth/routes';
import { redirectAllowed } from '../src/auth/config';
import { expiringStore } from '../src/auth/store';
import mock from '../src/mock/app';
import { createPersonalSpaces, PERSONAL_SPACE_SCOPE, PERSONAL_SPACE_TYPE } from '../src/auth/spaces';

const origin = 'http://127.0.0.1:8787';
const flows = new Map<string, string>(); // atproto state id -> our state
let ensured: string[] = [];
const fake: AtprotoAuth = {
  clientMetadata: { client_id: 'x' },
  async authorize(actor, state) {
    if (actor === 'bad') throw new Error('Enter an AT Protocol handle or DID.');
    flows.set('s1', state);
    return new URL('https://pds.example/oauth/authorize?state=s1');
  },
  async peekState(p) {
    return flows.get(p.get('state') ?? '');
  },
  async callback(p) {
    if (p.get('code') !== 'good') throw new Error('bad code');
    return { did: 'did:plc:alice', state: flows.get('s1')! };
  },
  async restore() {
    throw new Error('not used: spaces are faked here');
  },
  async actor(did) {
    return { did, handle: 'alice.test', displayName: 'Alice' };
  },
};
const deps = {
  origin,
  atproto: fake,
  sessions: expiringStore<AppSession>(60_000),
  pending: expiringStore<{ redirectUri: string }>(60_000),
  spaces: { ensure: async (did: string) => void ensured.push(did) },
};
const app = new Hono();
app.use('*', requireSession(deps));
app.route('/', authRoutes(deps));
app.route('/', mock);

const json = { 'content-type': 'application/json' };
const post = (path: string, body: unknown, headers = json) => app.request(path, { method: 'POST', headers, body: JSON.stringify(body) });

// login validation
assert.equal((await post('/auth/login', { handle: 'a.test' })).status, 400, 'redirectUri required');
assert.equal((await post('/auth/login', { handle: 'a.test', redirectUri: 'https://evil.example/cb' })).status, 400, 'foreign redirect rejected');
assert.equal((await post('/auth/login', { handle: 'bad', redirectUri: 'resolutionleague://auth' })).status, 400, 'invalid handle');
assert.equal(redirectAllowed('resolutionleague://auth', 'https://api.example'), true);
assert.equal(redirectAllowed('exp://192.168.1.2:8081', 'https://api.example'), false, 'dev redirects off in production');
assert.equal(redirectAllowed('exp://192.168.1.2:8081', origin), true);

// protected routes
assert.equal((await app.request('/leagues')).status, 401, 'no token');
assert.equal((await app.request('/leagues', { headers: { authorization: 'Bearer nope' } })).status, 401, 'unknown token');
assert.equal((await app.request('/invites/runclub-sam')).status, 200, 'invite preview is public');

// full flow
const login = await post('/auth/login', { handle: '@alice.test', redirectUri: 'resolutionleague://auth' });
assert.equal(login.status, 200);
assert.ok(((await login.json()) as any).authorizeUrl.startsWith('https://pds.example/'));
const denied = await app.request('/auth/callback?state=s1&error=access_denied');
assert.equal(denied.headers.get('location'), 'resolutionleague://auth?error=access_denied', 'denial goes back to the app');
const replay = await app.request('/auth/callback?state=s1&code=good');
assert.equal(replay.status, 400, 'a sign-in can only be finished once');

await post('/auth/login', { handle: 'alice.test', redirectUri: 'resolutionleague://auth' });
const cb = await app.request('/auth/callback?state=s1&code=good');
assert.equal(cb.status, 302);
const loc = new URL(cb.headers.get('location')!);
assert.equal(loc.protocol + '//' + loc.host, 'resolutionleague://auth');
const token = loc.searchParams.get('token')!;
assert.ok(token.length >= 40);
assert.deepEqual(ensured, ['did:plc:alice'], 'private space ensured on sign-in');

const auth = { authorization: `Bearer ${token}` };
const me = await app.request('/me', { headers: auth });
assert.deepEqual(await me.json(), { did: 'did:plc:alice', handle: 'alice.test', displayName: 'Alice' });
assert.equal((await app.request('/leagues', { headers: auth })).status, 200, 'mock routes work behind a real session');

await post('/auth/login', { handle: 'alice.test', redirectUri: 'resolutionleague://auth' });
const failed = await app.request('/auth/callback?state=s1&code=wrong');
assert.equal(failed.headers.get('location'), 'resolutionleague://auth?error=login_failed');

assert.equal((await app.request('/auth/logout', { method: 'POST', headers: auth })).status, 204);
assert.equal((await app.request('/me', { headers: auth })).status, 401, 'token dead after logout');
console.log('auth flow OK');

// Personal Space creation against a fake PDS
type Call = { path: string; body?: any };
function fakePds(scope: string, state: { exists: boolean; raceOnCreate?: boolean; broken?: boolean }) {
  const calls: Call[] = [];
  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const spaces = createPersonalSpaces(async () => ({
    scope,
    async fetch(path, init) {
      calls.push({ path: path.split('?')[0], body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (state.broken) return res(500, { error: 'InternalServerError' });
      if (path.startsWith('/xrpc/com.atproto.space.getSpace')) {
        assert.ok(path.includes(encodeURIComponent(`at:space/did:plc:alice/${PERSONAL_SPACE_TYPE}/self`)), 'looks up the right space');
        return state.exists ? res(200, { space: 'x', policy: {} }) : res(400, { error: 'SpaceNotFound' });
      }
      return state.raceOnCreate ? res(400, { error: 'SpaceAlreadyExists' }) : res(200, { space: 'x' });
    },
  }));
  return { spaces, calls };
}
{
  const a = fakePds(`atproto ${PERSONAL_SPACE_SCOPE}`, { exists: false });
  await a.spaces.ensure('did:plc:alice');
  assert.equal(a.calls.length, 2);
  assert.deepEqual(a.calls[1], {
    path: '/xrpc/com.atproto.space.createSpace',
    body: { spaceType: PERSONAL_SPACE_TYPE, skey: 'self', policy: { $type: 'com.atproto.personalspace.policy' } },
  });
  const b = fakePds(`atproto ${PERSONAL_SPACE_SCOPE}`, { exists: true });
  await b.spaces.ensure('did:plc:alice');
  assert.equal(b.calls.length, 1, 'existing space is not created again');
  const c = fakePds(`atproto ${PERSONAL_SPACE_SCOPE}`, { exists: false, raceOnCreate: true });
  await c.spaces.ensure('did:plc:alice');
  const d = fakePds('atproto', { exists: false });
  await d.spaces.ensure('did:plc:alice');
  assert.equal(d.calls.length, 0, 'scope not granted: skip quietly');
  await assert.rejects(fakePds(`atproto ${PERSONAL_SPACE_SCOPE}`, { exists: false, broken: true }).spaces.ensure('did:plc:alice'));
  console.log('personal space OK');
}
