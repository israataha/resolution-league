// Checks the shared app wiring and the test harness that handler tests use. Run: npm run test:app
import assert from 'node:assert/strict';
import { getLeague } from '../src/db';
import { createTestApp } from '../src/testing/app';

const t = createTestApp();
assert.equal((await t.app.request('/leagues')).status, 401, 'real middleware: no token is 401');
const alice = await t.signIn('did:plc:alice', { handle: 'alice.test', displayName: 'Alice' });
assert.equal((await t.app.request('/leagues', { headers: alice.headers })).status, 200, 'real leagues route is wired');
assert.deepEqual(await (await t.app.request('/leagues', { headers: alice.headers })).json(), [], 'new accounts see no sample leagues');
assert.equal((await t.app.request('/missing', { headers: alice.headers })).status, 404);
const me = await (await t.app.request('/me', { headers: alice.headers })).json();
assert.deepEqual(me, { did: 'did:plc:alice', handle: 'alice.test', displayName: 'Alice' });
assert.equal(await getLeague(t.deps.db, 'nope'), null, 'the migrated test database is wired in');
assert.equal(t.deps.now(), t.clock.now);
t.clock.now += 1000;
assert.equal(t.deps.now(), t.clock.now, 'the test clock moves');
console.log('app wiring OK');
