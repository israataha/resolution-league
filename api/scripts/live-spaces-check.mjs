// Live check of src/records against a REAL PDS with Spaces (e.g. pds.crate.social).
// Run:  npx tsx scripts/live-spaces-check.mjs      (from api/; tsx resolves the TypeScript imports)
//
// What it does: signs two accounts in with OAuth (loopback client, PAR + PKCE + DPoP, the PDS's own
// sign-in and consent pages driven as form posts, like vlpds bench/spaces/lib/oauth.mjs), then
//   1. alice creates a memberspace league Space and a leagueInfo record, and adds bob as a member
//   2. both write membership, goal and check-in records into their own repos; bob uploads a photo
//   3. each reads the OTHER's records through the credential chain (getDelegationToken ->
//      authorizeSpaceSync -> signed credential reads), plus the photo, and the converters parse them
//   4. bob is removed, and his next credential is refused
//   5. cleanup: deletes the records and the Space (set KEEP=1 to skip)
//
// Environment variables (all read from the environment only; nothing is written to disk or logged):
//   PDS_URL         required  e.g. https://pds.crate.social
//   ALICE_HANDLE    required  the league creator / Space authority
//   ALICE_PASSWORD  required
//   BOB_HANDLE      required  the second member (must be on a PDS that supports Spaces)
//   BOB_PASSWORD    required
//   ALICE_DID, BOB_DID   optional: skip handle resolution (otherwise resolved via PDS_URL)
//   PLC_URL         optional: PLC directory for DID resolution (default https://plc.directory)
//   RESOLVE_DIDS    optional: set to 1 to resolve both accounts' hosts from their DID documents
//                   instead of assuming they live at PDS_URL (tests the resolver, needs a public PLC)
//   SPACE_SCHEME    optional: credential Authorization scheme. Default tries `Atproto-Space-Credential`
//                   (current reference) and falls back to `Atproto-Space` (older vlpds docs).
//   KEEP            optional: set to 1 to leave the Space and records in place
//
// Exit code is 0 only if every step passed. Passwords and tokens are never printed.

import { Buffer } from 'node:buffer';
import {
  addMember, COLLECTIONS, checkinFromRecord, checkinToRecord, createHostResolver, createLeagueSpace, createRecord, createSpaceReader, deleteRecord, deleteSpace, getRecord, goalToRecord,
  LEAGUE_SCOPE, leagueToRecord, listAllRecords, listRecords, membershipToRecord, NotAuthorizedError, parseCheckin, parseGoal, parseLeague, putRecord, RepoNotFoundError, removeMember,
  SpaceRecordsError, UnauthorizedError, uploadBlob, blobCid, parseRecordUri,
} from '../src/records/index';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const need = (k) => {
  // Node test harness; Expo static environment substitution does not apply.
  // eslint-disable-next-line expo/no-dynamic-env-var
  const v = process.env[k];
  if (!v) {
    console.error(`Missing environment variable ${k}. See the header of scripts/live-spaces-check.mjs.`);
    process.exit(2);
  }
  return v;
};
const PDS = need('PDS_URL').replace(/\/+$/, '');
const ACCOUNTS = {
  alice: { handle: need('ALICE_HANDLE'), password: need('ALICE_PASSWORD'), did: process.env.ALICE_DID },
  bob: { handle: need('BOB_HANDLE'), password: need('BOB_PASSWORD'), did: process.env.BOB_DID },
};

// ---------- OAuth (copied from vlpds bench/spaces/lib/oauth.mjs, on plain fetch) ----------

const b64u = (b) => Buffer.from(b).toString('base64url');
const REDIRECT = 'http://127.0.0.1/cb';

class DpopKey {
  constructor() {
    this.key = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const { kty, crv, x, y } = this.key.publicKey.export({ format: 'jwk' });
    this.jwk = { kty, crv, x, y };
    this.nonce = undefined;
  }
  proof(htm, htu, ath) {
    const header = { typ: 'dpop+jwt', alg: 'ES256', jwk: this.jwk };
    const payload = { jti: b64u(randomBytes(12)), htm, htu, iat: Math.floor(Date.now() / 1000), ...(this.nonce ? { nonce: this.nonce } : {}), ...(ath ? { ath } : {}) };
    const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
    return `${input}.${b64u(sign('sha256', Buffer.from(input), { key: this.key.privateKey, dsaEncoding: 'ieee-p1363' }))}`;
  }
  absorb(res) {
    const n = res.headers.get('dpop-nonce');
    if (n) this.nonce = n;
  }
}

const hfetch = (url, init = {}) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000), ...init });

async function asPost(key, path, form) {
  const htu = `${PDS}${path}`;
  for (let i = 0; i < 3; i++) {
    const res = await hfetch(htu, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', dpop: key.proof('POST', htu) }, body: new URLSearchParams(form) });
    key.absorb(res);
    const j = await res.json().catch(() => ({}));
    if (j.error === 'use_dpop_nonce') continue;
    return { status: res.status, body: j };
  }
  throw new Error(`${path}: no DPoP nonce accepted`);
}

const hidden = (html, name) => {
  const m = new RegExp(`name="${name}" value="([^"]*)"`).exec(html);
  return m ? m[1].replace(/&amp;/g, '&') : undefined;
};

class Browser {
  cookies = new Map();
  async go(url, init = {}) {
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await hfetch(url, { ...init, headers: { ...(init.headers ?? {}), ...(cookie ? { cookie } : {}) } });
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [pair] = sc.split(';');
      const i = pair.indexOf('=');
      this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return { status: res.status, headers: res.headers, html: await res.text() };
  }
  post(path, pairs) {
    return this.go(`${PDS}${path}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(pairs) });
  }
}

async function resolveDid(handle) {
  const res = await hfetch(`${PDS}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.did) throw new Error(`could not resolve ${handle} on ${PDS} (set the *_DID variable)`);
  return body.did;
}

async function oauthLogin({ handle, password, did }, scope) {
  did ??= await resolveDid(handle);
  const key = new DpopKey();
  const clientId = `http://localhost?scope=${encodeURIComponent(scope)}&redirect_uri=${encodeURIComponent(REDIRECT)}`;
  const verifier = b64u(randomBytes(32));
  const challenge = b64u(createHash('sha256').update(verifier).digest());
  const state = b64u(randomBytes(8));
  const par = await asPost(key, '/oauth/par', {
    client_id: clientId, response_type: 'code', redirect_uri: REDIRECT, scope, state, code_challenge: challenge, code_challenge_method: 'S256', login_hint: handle,
  });
  if (par.status !== 201) throw new Error(`PAR ${par.status} ${JSON.stringify(par.body)}`);
  const ru = par.body.request_uri;
  const b = new Browser();
  let page = await b.go(`${PDS}/oauth/authorize?client_id=${encodeURIComponent(clientId)}&request_uri=${encodeURIComponent(ru)}`);
  if (page.status !== 200) throw new Error(`authorize page ${page.status}: ${page.html.slice(0, 300)}`);
  if (page.html.includes('Choose an account')) page = await b.post('/oauth/authorize/select', { request_uri: ru, csrf: hidden(page.html, 'csrf'), did: '' });
  if (page.html.includes('name="password"')) {
    page = await b.post('/oauth/authorize/sign-in', { request_uri: ru, csrf: hidden(page.html, 'csrf'), identifier: handle, password, action: 'sign-in' });
  }
  if (!page.html.includes('Authorize access')) throw new Error(`expected the consent page, got ${page.status}: ${page.html.replace(/\s+/g, ' ').slice(0, 400)}`);
  const consent = await b.post('/oauth/authorize/consent', { request_uri: ru, csrf: hidden(page.html, 'csrf'), did, action: 'allow' });
  const loc = consent.headers.get('location');
  if (consent.status !== 303 || !loc) throw new Error(`consent ${consent.status}: ${consent.html.replace(/\s+/g, ' ').slice(0, 300)}`);
  const q = new URL(loc.replace('#', '?')).searchParams;
  if (q.get('error')) throw new Error(`consent error ${q.get('error')} ${q.get('error_description')}`);
  const tok = await asPost(key, '/oauth/token', { grant_type: 'authorization_code', client_id: clientId, code: q.get('code'), redirect_uri: REDIRECT, code_verifier: verifier });
  if (tok.status !== 200) throw new Error(`token ${tok.status} ${JSON.stringify(tok.body)}`);
  return new OAuthSession(key, clientId, tok.body, did);
}

/** An authenticated PDS connection with the shape src/records expects: `{ fetch(path, init) }`. */
class OAuthSession {
  constructor(key, clientId, tok, did) {
    this.key = key;
    this.clientId = clientId;
    this.did = did;
    this.set(tok);
    this.fetch = this.fetch.bind(this);
  }
  set(tok) {
    this.access = tok.access_token;
    this.refreshToken = tok.refresh_token;
    this.scope = tok.scope;
    this.expiresAt = Date.now() + (tok.expires_in ?? 300) * 1000;
  }
  async refresh() {
    const r = await asPost(this.key, '/oauth/token', { grant_type: 'refresh_token', client_id: this.clientId, refresh_token: this.refreshToken });
    if (r.status !== 200) throw new Error(`refresh ${r.status} ${JSON.stringify(r.body)}`);
    this.set(r.body);
  }
  async fetch(path, init = {}) {
    if (Date.now() > this.expiresAt - 30_000) await this.refresh();
    const url = new URL(path, PDS);
    const htu = url.origin + url.pathname;
    const method = (init.method ?? 'GET').toUpperCase();
    for (let i = 0; i < 2; i++) {
      const ath = b64u(createHash('sha256').update(this.access).digest());
      const headers = new Headers(init.headers);
      headers.set('authorization', `DPoP ${this.access}`);
      headers.set('dpop', this.key.proof(method, htu, ath));
      const res = await hfetch(url, { ...init, method, headers });
      this.key.absorb(res);
      if (i === 0 && res.status === 401 && /use_dpop_nonce/.test(res.headers.get('www-authenticate') ?? '')) continue;
      return res;
    }
  }
}

// ---------- the checks ----------

let failed = 0;
const results = [];
async function step(name, fn) {
  try {
    const out = await fn();
    results.push(['ok', name]);
    console.log(`  ok    ${name}`);
    return out;
  } catch (err) {
    failed++;
    results.push(['FAIL', name]);
    const code = err instanceof SpaceRecordsError ? ` [${err.code} ${err.status}]` : '';
    console.log(`  FAIL  ${name}${code}: ${err instanceof Error ? err.message : err}`);
    return undefined;
  }
}
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const expectError = async (p, type) => {
  try {
    await p;
  } catch (err) {
    if (err instanceof type) return err;
    throw err;
  }
  throw new Error(`expected ${type.name}, but the call succeeded`);
};

console.log(`Signing in alice and bob on ${PDS} ...`);
const sessions = {};
for (const [who, acct] of Object.entries(ACCOUNTS)) {
  try {
    sessions[who] = await oauthLogin(acct, `atproto ${LEAGUE_SCOPE}`);
    console.log(`  ${who}: signed in as ${sessions[who].did}; granted scope: ${sessions[who].scope}`);
  } catch (err) {
    console.error(`  ${who}: sign-in failed: ${err.message}`);
    process.exit(1);
  }
}
const { alice, bob } = sessions;

// Both accounts are normally on PDS_URL; RESOLVE_DIDS=1 resolves their hosts from DID documents instead.
const resolver = createHostResolver({ plcUrl: process.env.PLC_URL });
const resolveHost = async (did, kind) => (process.env.RESOLVE_DIDS !== '1' && (did === alice.did || did === bob.did) ? PDS : resolver(did, kind));

let scheme = process.env.SPACE_SCHEME;
const readerFor = (session) => createSpaceReader({ readerDid: session.did, pds: session, resolveHost, ...(scheme ? { scheme } : {}) });
let aliceReads = readerFor(alice);
let bobReads = readerFor(bob);

let space;
const written = []; // for cleanup: { session, space, collection, rkey }
const write = async (session, collection, record, rkey) => {
  const target = { space, repo: session.did, collection, record, ...(rkey ? { rkey } : {}) };
  const res = rkey ? await putRecord(session, { ...target, rkey }) : await createRecord(session, target);
  written.push({ session, collection, rkey: parseRecordUri(res.uri).rkey });
  return res;
};

console.log('\nSpace and members');
await step('alice creates a memberspace league Space', async () => {
  ({ space } = await createLeagueSpace(alice, alice.did));
  console.log(`        ${space}`);
});
if (!space) {
  console.log('\nNo Space, cannot continue.');
  process.exit(1);
}
await step('alice writes the leagueInfo record', async () => {
  await write(alice, COLLECTIONS.league, leagueToRecord({ name: 'Live check', description: 'Created by live-spaces-check', duration: 'month', startsAt: new Date().toISOString(), mode: 'ownGoals', visibility: 'inviteOnly' }), 'self');
});
await step('alice adds bob as a member (read + write)', () => addMember(alice, space, bob.did));

console.log('\nWrites into each member\'s own repo');
await step('alice writes membership, goal and check-in', async () => {
  await write(alice, COLLECTIONS.membership, membershipToRecord({ role: 'admin' }), 'self');
  const goal = await write(alice, COLLECTIONS.goal, goalToRecord({ period: 'weekly', text: 'Alice: write 3 pages', private: false, leagueId: 'x' }, { space }));
  await write(alice, COLLECTIONS.checkin, checkinToRecord({ goalId: 'g', mood: 'onTrack', text: 'Alice checked in', links: ['https://example.com/alice'] }, { goal: { uri: goal.uri, text: 'Alice: write 3 pages' }, space, round: 1 }), 'alice1');
});
let photo;
await step('bob uploads a proof photo (com.atproto.repo.uploadBlob)', async () => {
  // 1x1 transparent PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  photo = await uploadBlob(bob, png, 'image/png');
  expect(blobCid(photo), 'no CID in the blob ref');
});
await step('bob writes membership, goal and a check-in with the photo', async () => {
  await write(bob, COLLECTIONS.membership, membershipToRecord({ invitedBy: alice.did }), 'self');
  const goal = await write(bob, COLLECTIONS.goal, goalToRecord({ period: 'weekly', text: 'Bob: run twice', private: false, leagueId: 'x' }, { space }));
  await write(bob, COLLECTIONS.checkin, checkinToRecord({ goalId: 'g', mood: 'mixed', text: 'Bob checked in' }, { goal: { uri: goal.uri, text: 'Bob: run twice' }, space, round: 1, images: photo ? [photo] : [] }), 'bob1');
});
await step('each reads their own repo straight from their PDS', async () => {
  expect((await getRecord(alice, { space, repo: alice.did, collection: COLLECTIONS.checkin, rkey: 'alice1' })).value.text === 'Alice checked in', 'alice own');
  expect((await listRecords(bob, { space, repo: bob.did, collection: COLLECTIONS.checkin })).records.length === 1, 'bob own');
});

console.log('\nReading each other through the credential chain');
await step('a direct call to your own PDS cannot see another member (RepoNotFound)', () =>
  expectError(listRecords(bob, { space, repo: alice.did, collection: COLLECTIONS.checkin }), RepoNotFoundError));

// First cross read: if the PDS refuses the scheme, try the other one and remember which worked.
const crossRead = () => aliceReads.readSpaceRecords(space, bob.did, { collection: COLLECTIONS.checkin });
let bobCheckins = await step('alice reads bob\'s check-ins (delegation token -> authorizeSpaceSync -> signed read)', async () => {
  try {
    return await crossRead();
  } catch (err) {
    if (scheme || !(err instanceof UnauthorizedError)) throw err;
    console.log('        401 with Atproto-Space-Credential; retrying with the older `Atproto-Space` scheme');
    scheme = 'Atproto-Space';
    aliceReads = readerFor(alice);
    bobReads = readerFor(bob);
    return crossRead();
  }
});
console.log(`        credential scheme in use: ${scheme ?? 'Atproto-Space-Credential'}`);
await step('alice sees bob\'s check-in and the converters parse it', async () => {
  const rec = bobCheckins.records.find((r) => r.rkey === 'bob1');
  expect(rec?.value, 'bob1 not in the list');
  const parsed = parseCheckin(rec.value);
  expect(parsed, 'parseCheckin rejected the record');
  const out = checkinFromRecord({ uri: `${space}/${bob.did}/${COLLECTIONS.checkin}/bob1`, cid: rec.cid, value: parsed }, { author: { did: bob.did, handle: ACCOUNTS.bob.handle }, viewerDid: alice.did, imageUrl: (b) => blobCid(b) });
  expect(out.text === 'Bob checked in' && out.isMine === false && out.images.length === 1, 'converted check-in is wrong');
});
await step('bob reads alice\'s check-in, goal and leagueInfo', async () => {
  const checkins = await bobReads.readAllSpaceRecords(space, alice.did, COLLECTIONS.checkin);
  expect(checkins.some((r) => r.value?.text === 'Alice checked in'), 'alice check-in missing');
  const goals = await bobReads.readAllSpaceRecords(space, alice.did, COLLECTIONS.goal);
  expect(goals.length === 1 && parseGoal(goals[0].value), 'alice goal missing or malformed');
  const info = await bobReads.readSpaceRecord(space, alice.did, COLLECTIONS.league, 'self');
  expect(parseLeague(info.value)?.name === 'Live check', 'leagueInfo missing or malformed');
});
await step('bob lists all of alice\'s records (every collection)', async () => {
  const all = await bobReads.readSpaceRecords(space, alice.did);
  expect(all.records.length >= 4, `expected membership, leagueInfo, goal, check-in; got ${all.records.length}`);
});
await step('alice downloads bob\'s proof photo through the chain (space.getBlob)', async () => {
  const got = await aliceReads.readSpaceBlob(space, bob.did, blobCid(photo));
  expect(got.bytes.length === photo.size, `size ${got.bytes.length} != ${photo.size}`);
  expect(got.contentType.startsWith('image/'), `content type ${got.contentType}`);
  expect((await aliceReads.listSpaceBlobs(space, bob.did)).includes(blobCid(photo)), 'listBlobs does not name the photo');
});
await step('bob cannot write into alice\'s repo (refused)', () =>
  expectError(createRecord(bob, { space, repo: alice.did, collection: COLLECTIONS.checkin, record: { text: 'nope' } }), SpaceRecordsError));
await step('listAllRecords pages through a collection', async () => {
  const all = await listAllRecords((cursor) => listRecords(bob, { space, repo: bob.did, collection: COLLECTIONS.checkin, limit: 1, cursor }));
  expect(all.length === 1, `got ${all.length}`);
});

console.log('\nRemoving a member');
await step('alice removes bob; a fresh credential for bob is refused', async () => {
  await removeMember(alice, space, bob.did);
  const fresh = readerFor(bob);
  const err = await expectError(fresh.readSpaceRecords(space, alice.did, { collection: COLLECTIONS.checkin }), SpaceRecordsError);
  console.log(`        refused with ${err.constructor.name} (${err.code})`);
  expect(err instanceof NotAuthorizedError || err.code === 'SpaceNotFound', `unexpected error type ${err.code}`);
});

if (process.env.KEEP === '1') {
  console.log(`\nKEEP=1: leaving ${space} in place.`);
} else {
  console.log('\nCleanup');
  await step('delete the records both accounts wrote', async () => {
    for (const w of written.reverse()) await deleteRecord(w.session, { space, repo: w.session.did, collection: w.collection, rkey: w.rkey }).catch(() => {});
  });
  await step('alice deletes the Space', () => deleteSpace(alice, space));
}

console.log(`\n${results.length - failed}/${results.length} steps passed`);
process.exit(failed ? 1 : 0);
