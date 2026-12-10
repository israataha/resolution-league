import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nodeDb } from '../src/db/node-sqlite';
import { handle } from './server/flow';
import { client, metadata, origin } from './server/client';
import { JoseKey } from '@atproto/jwk-jose';
const sqlite = nodeDb();
sqlite.raw.exec(readFileSync(import.meta.dirname + '/schema.sql', 'utf8'));
const db = sqlite as unknown as D1Database;
const did = 'did:plc:abcdefghijklmnopqrstuvwx';
const exchanges = new Map<string,string>();
const provider: typeof client = (_db, browser) => ({
  async authorize(handle) {
    assert.equal(handle, 'sample.test');
    const state = crypto.randomUUID();
    exchanges.set(state, browser);
    return new URL('https://provider.test/authorize?state=' + state);
  },
  async verify(params) {
    const state = params.get('state')!;
    assert.equal(exchanges.get(state), browser);
    exchanges.delete(state);
    assert.equal(params.get('code'), 'accepted');
    return did;
  },
});
const start = (consent = 'join', site = origin) => handle(new Request(origin + '/waitlist/start', {
  method: 'POST', headers: { origin: site }, body: new URLSearchParams({ handle: '@Sample.test', consent }),
}), db, provider);
const callback = (query: string, cookie: string, factory = provider) => handle(new Request(origin + '/waitlist/callback?' + query, {
  headers: { cookie },
}), db, factory);
const count = () => sqlite.raw.prepare('SELECT count(*) AS n FROM waitlist').get()!.n;
assert.equal((await start('')).status, 400);
assert.equal((await start('join', 'https://other.test')).status, 403);
assert.deepEqual((await (await handle(new Request(metadata.client_id), db)).json()), metadata);
assert.equal(metadata.scope, 'atproto');
assert.equal(client(db, 'browser') instanceof Object, true);
for (let i = 0; i < 2; i++) {
  const started = await start();
  assert.equal(started.status, 303);
  const cookie = started.headers.get('set-cookie')!.split(';')[0];
  const state = new URL(started.headers.get('location')!).searchParams.get('state');
  const query = 'code=accepted&state=' + state;
  assert.equal((await callback(query, '')).status, 400);
  assert.equal((await callback(query, '__Host-waitlist=' + 'x'.repeat(43))).status, 400);
  assert.equal((await callback(query, cookie)).status, 200);
  assert.equal((await callback(query, cookie)).status, 400);
  assert.equal(count(), 1);
}
const browser = 's'.repeat(43);
const proof = await JoseKey.generate(['ES256']);
const payload = JSON.stringify({ iss: 'https://provider.test', appState: did, jwk: proof.privateJwk });
sqlite.raw.prepare('INSERT INTO pending_login VALUES (?, ?, ?, ?)').run('cancel',browser,payload,Date.now()+60000);
const denied = 'state=cancel&error=access_denied';
await callback(denied,'__Host-waitlist='+'x'.repeat(43),client);
assert.ok(sqlite.raw.prepare('SELECT state FROM pending_login').get());
const canceled = await callback(denied,'__Host-waitlist='+browser,client);
assert.equal(canceled.status,400);
assert.match(await canceled.text(),/canceled/);
assert.equal(sqlite.raw.prepare('SELECT state FROM pending_login').get(), undefined);
assert.equal(count(),1);
console.log('Waitlist consent, OAuth metadata, callback cookie, duplicate signup, replay and SDK cancellation passed.');
