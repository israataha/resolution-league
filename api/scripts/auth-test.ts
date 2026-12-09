// Tests the sign-in flow with a fake atproto client. Run: npm run test:auth
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import type { AtprotoAuth } from '../src/auth/atproto';
import { authRoutes, requireSession, type AppSession } from '../src/auth/routes';
import { authRedirectUris, redirectAllowed } from '../src/auth/config';
import { expiringStore } from '../src/auth/store';
import mock from '../src/mock/app';
import { createPersonalSpaces, PERSONAL_SPACE_TYPE } from '../src/auth/spaces';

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
assert.equal(redirectAllowed('https://app.resolutionleague.com/auth', 'https://api.resolutionleague.com'), true);
assert.equal(redirectAllowed('https://app.resolutionleague.com/auth/', 'https://api.resolutionleague.com'), false);
assert.equal(redirectAllowed('https://app.resolutionleague.com/auth', 'https://api-staging.resolutionleague.com'), false);
assert.equal(redirectAllowed('resolutionleague://auth', 'https://api.example'), true);
assert.equal(redirectAllowed('exp://192.168.1.2:8081', 'https://api.example'), false, 'dev redirects off in production');
assert.equal(redirectAllowed('exp://192.168.1.2:8081', origin), true);

// A deployed API permits exact configured Expo/web demo callbacks, never neighboring URLs.
const deployedOrigin = 'https://api.resolutionleague.com';
const demoCallbacks = authRedirectUris(' http://localhost:8081/auth, exp://192.168.1.2:8081/--/auth ,http://localhost:8081/auth');
assert.deepEqual(demoCallbacks, ['http://localhost:8081/auth', 'exp://192.168.1.2:8081/--/auth']);
assert.deepEqual(authRedirectUris(), []);
for (const uri of demoCallbacks) {
  assert.equal(redirectAllowed(uri, deployedOrigin), false);
  assert.equal(redirectAllowed(uri, deployedOrigin, demoCallbacks), true);
}
for (const uri of [
  'http://localhost:8081/auth/extra', 'http://localhost:8081/auth?next=https://evil.example',
  'http://localhost:8081/auth#fragment', 'http://localhost:8081/auth#',
  'http://localhost:8081/other', 'http://localhost:8082/auth', 'http://localhost.evil.example:8081/auth',
  'http://localhost:8081@evil.example/auth', 'http://evil@localhost:8081/auth',
  'http://localhost:8081/auth.evil', 'http://127.0.0.1:8081/auth',
  'exp://192.168.1.2:8081/--/auth/extra', 'exp://192.168.1.3:8081/--/auth',
  'exp://192.168.1.2:8081/--/auth?other=1', 'exp://evil@192.168.1.2:8081/--/auth',
  'http://local\thost:8081/auth', ' http://localhost:8081/auth',
]) assert.equal(redirectAllowed(uri, deployedOrigin, demoCallbacks), false, uri);
for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'https://user:pass@example.com/auth', 'https://example.com/auth#fragment', 'http://evil.example/auth']) {
  assert.throws(() => authRedirectUris(bad), /AUTH_REDIRECT_URIS/);
  assert.equal(redirectAllowed(bad, deployedOrigin, [bad]), false, 'unsafe extra schemes remain blocked even with injected dependency arrays');
}
const demoApp = new Hono();
const demoDeps = { ...deps, origin: deployedOrigin, redirectUris: demoCallbacks };
demoApp.route('/', authRoutes(demoDeps));
const demoPost = (body: unknown) => demoApp.request('/auth/login', { method: 'POST', headers: json, body: JSON.stringify(body) });
for (const uri of demoCallbacks) {
  assert.equal((await demoPost({ handle: 'alice.test', redirectUri: uri })).status, 200);
  const callback = await demoApp.request('/auth/callback?state=s1&code=good');
  assert.equal(callback.status, 302);
  const destination = new URL(callback.headers.get('location')!);
  assert.ok(destination.searchParams.get('token'));
  destination.search = '';
  assert.equal(destination.href, new URL(uri).href);
}
for (const redirectUri of ['http://localhost:8081/auth/extra', 'http://localhost:8081/auth#', 'exp://192.168.1.3:8081/--/auth']) {
  assert.equal((await demoPost({ handle: 'alice.test', redirectUri })).status, 400);
}
for (const body of [{ handle: 123, redirectUri: demoCallbacks[0] }, { handle: 'a.test', redirectUri: 123 }, { handle: '   ', redirectUri: demoCallbacks[0] }]) {
  assert.equal((await demoPost(body)).status, 400, 'malformed inputs are validation errors');
}
await demoPost({ handle: 'alice.test', redirectUri: demoCallbacks[0] });
demoDeps.redirectUris = [];
assert.equal((await demoApp.request('/auth/callback?state=s1&code=good')).status, 400, 'callback removed from allowlist before completion is refused');
ensured = []; // reset before the original native flow assertions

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
function fakePds(state: { exists: boolean; raceOnCreate?: boolean; broken?: boolean; noScope?: boolean }) {
  const calls: Call[] = [];
  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const spaces = createPersonalSpaces(async () => ({
    async fetch(path, init) {
      calls.push({ path: path.split('?')[0], body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (state.noScope) return res(403, { error: 'ScopeMissingError' });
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
  const a = fakePds({ exists: false });
  await a.spaces.ensure('did:plc:alice');
  assert.equal(a.calls.length, 2);
  assert.deepEqual(a.calls[1], {
    path: '/xrpc/com.atproto.space.createSpace',
    body: { spaceType: PERSONAL_SPACE_TYPE, skey: 'self', policy: { $type: 'com.atproto.personalspace.policy' } },
  });
  const b = fakePds({ exists: true });
  await b.spaces.ensure('did:plc:alice');
  assert.equal(b.calls.length, 1, 'existing space is not created again');
  const c = fakePds({ exists: false, raceOnCreate: true });
  await c.spaces.ensure('did:plc:alice');
  const d = fakePds({ exists: false, noScope: true });
  await d.spaces.ensure('did:plc:alice');
  assert.equal(d.calls.length, 1, 'scope not granted: one lookup, then skip quietly without creating');
  await assert.rejects(fakePds({ exists: false, broken: true }).spaces.ensure('did:plc:alice'));
  console.log('personal space OK');
}
