// Tests src/records against a fake PDS network: Space and member calls, record and blob calls,
// error mapping, converters, and the credential chain's request sequence. Run: npm run test:records
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { Lexicons, jsonStringToLex } from '@atproto/lexicon';
import { PERSONAL_COLLECTIONS, PERSONAL_SPACE_KEY, PERSONAL_SPACE_TYPE, type PdsSession } from '../src/auth/spaces';
import {
  addMember, addMembers, applyWrites, awardFromRecord, awardToRecord, BlobNotFoundError, blobCid, checkinFromRecord, checkinToRecord, COLLECTIONS, createHostResolver, createLeagueSpace,
  createRecord, createSpaceReader, createSpaceSigHeaders, deleteRecord, deleteSpace, endGoal, generateCredentialKey, getRecord, getSpace, getSpaceBlob, goalFromRecord, goalToRecord,
  InvalidDelegationTokenError, LEAGUE_SCOPE, LEAGUE_SPACE_TYPE, leagueFromRecord, leagueToRecord, listAllRecords, listMembers, listRecords, listSpaces, memberPolicy,
  NotAuthorizedError, parseAward, parseCheckin, parseGoal, parseLeague, parseMembership, parseRecordUri, membershipToRecord, PolicyMismatchError, putRecord, RecordAlreadyExistsError,
  RecordNotFoundError, removeMember, removeMembers, RepoNotFoundError, ScopeMissingError, signatureBase, SpaceAlreadyExistsError, SpaceNotFoundError, SpaceRecordsError, spaceRef,
  UnauthorizedError, uploadBlob, type BlobRef, type ResolveHost,
} from '../src/records';

// ---------- a fake network of PDSes ----------

const DIDS = { alice: 'did:plc:alice', bob: 'did:plc:bob', carol: 'did:plc:carol', dave: 'did:plc:dave' } as const;
const HOST: Record<string, string> = { [DIDS.alice]: 'https://pds.alice', [DIDS.bob]: 'https://pds.bob', [DIDS.carol]: 'https://pds.carol', [DIDS.dave]: 'https://pds.bob' };
const b64u = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** did:key (P-256) -> verifying key, the inverse of what src/records/sig.ts does. */
async function importDidKey(did: string): Promise<CryptoKey> {
  let n = 0n;
  for (const c of did.slice('did:key:z'.length)) n = n * 58n + BigInt(B58.indexOf(c));
  let hex = n.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  const bytes = Buffer.from(hex, 'hex');
  assert.deepEqual([...bytes.subarray(0, 2)], [0x80, 0x24], 'p256-pub multicodec');
  const compressed = bytes.subarray(2);
  assert.equal(compressed.length, 33);
  // decompress with the curve equation y^2 = x^3 - 3x + b
  const p = 2n ** 256n - 2n ** 224n + 2n ** 192n + 2n ** 96n - 1n;
  const b = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
  const x = BigInt('0x' + compressed.subarray(1).toString('hex'));
  const pow = (base: bigint, e: bigint) => {
    let r = 1n;
    base %= p;
    for (; e > 0n; e >>= 1n, base = (base * base) % p) if (e & 1n) r = (r * base) % p;
    return r;
  };
  let y = pow((x * x * x - 3n * x + b) % p, (p + 1n) / 4n);
  if (Number(y & 1n) !== compressed[0]! - 2) y = p - y;
  const hexN = (v: bigint) => v.toString(16).padStart(64, '0');
  const raw = Buffer.from('04' + hexN(x) + hexN(y), 'hex');
  return crypto.subtle.importKey('raw', raw, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
}

interface Credential { space: string; did: string; kid: string; exp: number }
class World {
  clock = 1_800_000_000_000; // ms
  spaces = new Map<string, { authority: string; policy: any; members: Map<string, { read: boolean; write: boolean }> }>();
  records = new Map<string, any>(); // `${space}|${repo}|${collection}|${rkey}` -> {cid, value}
  blobs = new Map<string, { repo: string; bytes: Uint8Array; mime: string }>();
  blobUses = new Map<string, Set<string>>(); // space|repo -> cids referenced
  delegations = new Map<string, { space: string; did: string; used: boolean }>();
  credentials = new Map<string, Credential>();
  /** Every request, as `host path`; credentialed reads are tagged `[cred]`. */
  log: string[] = [];
  last: { body?: any; headers: Headers; path: string } | undefined;
  n = 0;
  /** Like pds.crate.social: a credential read of ONE record is refused unless it asks for a MAC. */
  requireMacOnGetRecord = false;
  /** Failures to inject: next request whose "host nsid" matches answers with this. */
  inject = new Map<string, { status: number; error: string }>();
  noScope = new Set<string>();

  session(did: string): PdsSession & { fetchedPaths: string[] } {
    const self = this;
    const fetchedPaths: string[] = [];
    return {
      fetchedPaths,
      async fetch(path, init) {
        fetchedPaths.push(path);
        return self.handle(HOST[did]!, { oauth: did }, path, init);
      },
    };
  }

  /** Plain fetch with full URLs, as the credential chain uses for other hosts. */
  plainFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    return this.handle(url.origin, {}, url.pathname + url.search, init);
  };

  private json(status: number, body: unknown) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }
  private err(status: number, error: string, message = error) {
    return this.json(status, { error, message });
  }
  private canWrite(space: string, did: string) {
    const s = this.spaces.get(space)!;
    return s.authority === did || !!s.members.get(did)?.write;
  }
  private canRead(space: string, did: string) {
    const s = this.spaces.get(space)!;
    return s.authority === did || !!s.members.get(did)?.read;
  }

  async handle(host: string, caller: { oauth?: string }, path: string, init?: RequestInit): Promise<Response> {
    const url = new URL(path, host);
    const nsid = url.pathname.replace('/xrpc/', '');
    const headers = new Headers(init?.headers);
    const params = Object.fromEntries(url.searchParams);
    const rawBody = init?.body;
    const isJson = headers.get('content-type') === 'application/json';
    const body = isJson && typeof rawBody === 'string' ? JSON.parse(rawBody) : undefined;
    let cred = '';
    const authz = headers.get('authorization');
    if (authz) cred = ' [cred]';
    this.log.push(`${host.replace('https://', '')} ${nsid}${cred}`);
    this.last = { body, headers, path };

    const injected = this.inject.get(`${host.replace('https://', '')} ${nsid}`);
    if (injected) {
      this.inject.delete(`${host.replace('https://', '')} ${nsid}`);
      return this.err(injected.status, injected.error);
    }
    if (caller.oauth && this.noScope.has(caller.oauth) && nsid.startsWith('com.atproto.space') ) return this.err(403, 'ScopeMissingError');
    const me = caller.oauth;
    const space = (body?.space ?? params.space) as string | undefined;

    switch (nsid) {
      case 'com.atproto.space.createSpace': {
        const ref = spaceRef(me!, body.skey ?? 'gen' + ++this.n, body.spaceType);
        if (this.spaces.has(ref)) return this.err(400, 'SpaceAlreadyExists');
        this.spaces.set(ref, { authority: me!, policy: body.policy, members: new Map() });
        return this.json(200, { space: ref });
      }
      case 'com.atproto.space.getSpace': {
        const s = this.spaces.get(space!);
        if (!s) return this.err(400, 'SpaceNotFound');
        if (s.authority !== me) return this.err(403, 'NotAuthorized');
        return this.json(200, { space, policy: s.policy });
      }
      case 'com.atproto.space.listSpaces':
        return this.json(200, { spaces: [...this.spaces].filter(([, s]) => s.authority === me).map(([space]) => ({ space })) });
      case 'com.atproto.space.deleteSpace': {
        const s = this.spaces.get(space!);
        if (!s) return this.err(400, 'SpaceNotFound');
        if (s.authority !== me) return this.err(403, 'NotAuthorized');
        this.spaces.delete(space!);
        return this.json(200, {});
      }
      case 'com.atproto.memberspace.putMembers':
      case 'com.atproto.memberspace.removeMembers':
      case 'com.atproto.memberspace.listMembers': {
        const s = this.spaces.get(space!);
        if (!s) return this.err(400, 'SpaceNotFound');
        if (s.authority !== me) return this.err(403, 'NotAuthorized');
        if (s.policy.$type !== 'com.atproto.memberspace.policy') return this.err(400, 'PolicyMismatch');
        if (nsid.endsWith('putMembers')) {
          assert.ok(body.members.length <= 100, 'putMembers batches at most 100');
          for (const m of body.members) s.members.set(m.did, { read: m.read, write: m.write });
          return this.json(200, {});
        }
        if (nsid.endsWith('removeMembers')) {
          assert.ok(body.dids.length <= 100);
          for (const d of body.dids) s.members.delete(d);
          return this.json(200, {});
        }
        const all = [...s.members].map(([did, a]) => ({ did, ...a }));
        const from = Number(params.cursor ?? 0);
        const page = all.slice(from, from + 2);
        return this.json(200, { members: page, ...(from + 2 < all.length ? { cursor: String(from + 2) } : {}) });
      }
      case 'com.atproto.space.createRecord':
      case 'com.atproto.space.putRecord':
      case 'com.atproto.space.deleteRecord':
      case 'com.atproto.space.applyWrites': {
        if (!this.spaces.has(space!)) return this.err(400, 'SpaceNotFound');
        if (body.repo !== me || !this.canWrite(space!, me!)) return this.err(403, 'NotAuthorized');
        const key = (c: string, r: string) => `${space}|${me}|${c}|${r}`;
        if (nsid.endsWith('applyWrites')) {
          for (const w of body.writes) {
            if (w.$type.endsWith('#delete')) this.records.delete(key(w.collection, w.rkey));
            else this.records.set(key(w.collection, w.rkey ?? 'tid' + ++this.n), { cid: 'bafy' + ++this.n, value: w.value });
          }
          return this.json(200, { results: body.writes.map(() => ({})) });
        }
        if (nsid.endsWith('deleteRecord')) {
          this.records.delete(key(body.collection, body.rkey));
          return this.json(200, {});
        }
        const rkey = body.rkey ?? 'tid' + ++this.n;
        if (nsid.endsWith('createRecord') && this.records.has(key(body.collection, rkey))) return this.err(400, 'RecordAlreadyExists');
        this.records.set(key(body.collection, rkey), { cid: 'bafy' + ++this.n, value: body.record });
        const refs = this.blobUses.get(`${space}|${me}`) ?? new Set();
        for (const img of body.record.images ?? []) refs.add(img.ref.$link);
        this.blobUses.set(`${space}|${me}`, refs);
        return this.json(200, { uri: `${space}/${me}/${body.collection}/${rkey}`, cid: this.records.get(key(body.collection, rkey)).cid, validationStatus: 'unknown' });
      }
      case 'com.atproto.repo.uploadBlob': {
        const cid = 'bafkblob' + ++this.n;
        this.blobs.set(cid, { repo: me!, bytes: new Uint8Array(rawBody as ArrayBuffer), mime: headers.get('content-type')! });
        return this.json(200, { blob: { $type: 'blob', ref: { $link: cid }, mimeType: headers.get('content-type'), size: (rawBody as Uint8Array).byteLength } });
      }
      case 'com.atproto.space.getDelegationToken': {
        if (!this.spaces.has(space!)) return this.err(400, 'SpaceNotFound');
        if (!this.canRead(space!, me!)) return this.err(403, 'NotAuthorized');
        const token = 'del' + ++this.n;
        this.delegations.set(token, { space: space!, did: me!, used: false });
        return this.json(200, { token });
      }
      case 'com.atproto.space.authorizeSpaceSync': {
        assert.equal(headers.get('authorization'), null, 'authorizeSpaceSync is unauthenticated');
        const s = this.spaces.get(body.space);
        if (!s) return this.err(400, 'SpaceNotFound');
        if (s.authority !== undefined && host !== HOST[s.authority]) return this.err(400, 'SpaceNotFound', 'wrong host');
        const d = this.delegations.get(body.delegationToken);
        if (!d || d.space !== body.space) return this.err(400, 'InvalidDelegationToken');
        if (d.used) return this.err(400, 'InvalidDelegationToken', 'replayed');
        d.used = true;
        if (!this.canRead(body.space, d.did)) return this.err(400, 'AccountNotAuthorized');
        assert.ok(String(body.credentialKey).startsWith('did:key:zDn'), 'P-256 did:key');
        const exp = Math.floor(this.clock / 1000) + 600;
        const token = `${b64u({ typ: 'atproto-space-credential+jwt', alg: 'ES256K' })}.${b64u({ iat: exp - 600, exp, cnf: { kid: body.credentialKey }, space: body.space })}.sig${++this.n}`;
        this.credentials.set(token, { space: body.space, did: d.did, kid: body.credentialKey, exp });
        return this.json(200, { credential: token });
      }
      case 'com.atproto.space.getRecord':
      case 'com.atproto.space.listRecords':
      case 'com.atproto.space.getBlob':
      case 'com.atproto.space.listBlobs': {
        const repo = params.repo!;
        if (!this.spaces.has(space!)) return this.err(400, 'SpaceNotFound');
        if (HOST[repo] !== host) return this.err(400, 'RepoNotFound');
        if (me) {
          if (repo !== me) return this.err(400, 'RepoNotFound', 'not your repo');
        } else {
          const fail = await this.checkCredential(headers, repo, space!);
          if (fail) return fail;
        }
        if (nsid.endsWith('getRecord')) {
          if (!me && this.requireMacOnGetRecord) return this.err(400, 'InvalidSpaceMac', 'A MAC must be requested with tag "atproto-space-record"');
          const r = this.records.get(`${space}|${repo}|${params.collection}|${params.rkey}`);
          if (!r) return this.err(400, 'RecordNotFound');
          return this.json(200, { uri: `${space}/${repo}/${params.collection}/${params.rkey}`, cid: r.cid, value: r.value });
        }
        if (nsid.endsWith('listRecords')) {
          const all = [...this.records]
            .filter(([k]) => k.startsWith(`${space}|${repo}|${params.collection ?? ''}`))
            .map(([k, v]) => ({ collection: k.split('|')[2], rkey: k.split('|')[3], cid: v.cid, value: v.value }));
          const from = Number(params.cursor ?? 0);
          const limit = Number(params.limit ?? 50);
          const page = all.slice(from, from + limit);
          return this.json(200, { records: page, ...(from + limit < all.length ? { cursor: String(from + limit) } : {}) });
        }
        const used = this.blobUses.get(`${space}|${repo}`) ?? new Set();
        if (nsid.endsWith('listBlobs')) return this.json(200, { cids: [...used] });
        const blob = this.blobs.get(params.cid!);
        if (!blob || !used.has(params.cid!)) return this.err(400, 'BlobNotFound');
        return new Response(blob.bytes as BodyInit, { status: 200, headers: { 'content-type': blob.mime } });
      }
    }
    return this.err(404, 'MethodNotImplemented', nsid);
  }

  /** What a PDS checks on a credential read: scheme, JWT, key binding, expiry, audience and the RFC 9421 signature. */
  private async checkCredential(headers: Headers, repo: string, space: string): Promise<Response | undefined> {
    const authz = headers.get('authorization') ?? '';
    const [scheme, token] = authz.split(' ');
    if (scheme !== 'Atproto-Space-Credential') return this.err(401, 'AuthMissing', `bad scheme ${scheme}`);
    const cred = this.credentials.get(token!);
    if (!cred) return this.err(401, 'InvalidToken');
    if (cred.exp * 1000 <= this.clock) return this.err(401, 'ExpiredToken');
    if (cred.space !== space) return this.err(403, 'NotAuthorized', 'credential is for another space');
    if (headers.get('atproto-space-audience') !== repo) return this.err(401, 'InvalidToken', 'audience');
    const input = headers.get('signature-input');
    assert.equal(input, 'sig=("authorization" "atproto-space-audience");tag="atproto-space-credential"');
    const sig = /^sig=:([A-Za-z0-9+/=]+):$/.exec(headers.get('signature') ?? '');
    if (!sig) return this.err(401, 'InvalidToken', 'signature');
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      await importDidKey(cred.kid),
      Buffer.from(sig[1]!, 'base64'),
      new TextEncoder().encode(signatureBase(authz, repo)),
    );
    return ok ? undefined : this.err(401, 'InvalidToken', 'bad signature');
  }
}

const lastBody = (): any => world.last!.body;
const hostResolver: ResolveHost = async (did) => HOST[did]!;
const rejects = async (p: Promise<unknown>, type: new (...a: any[]) => Error, code?: string) => {
  await assert.rejects(p, (e: any) => e instanceof type && e instanceof SpaceRecordsError && (!code || e.code === code), `expected ${type.name}`);
};

// ---------- sig ----------
{
  const key = await generateCredentialKey();
  assert.match(key.did, /^did:key:zDn[1-9A-HJ-NP-Za-km-z]+$/, 'P-256 did:key');
  assert.equal(signatureBase('Atproto-Space-Credential abc', 'did:plc:bob'), '"authorization": Atproto-Space-Credential abc\n"atproto-space-audience": did:plc:bob\n"@signature-params": ("authorization" "atproto-space-audience");tag="atproto-space-credential"');
  const h = await createSpaceSigHeaders({ authorization: 'Atproto-Space-Credential abc', audience: 'did:plc:bob', key });
  assert.equal(h['signature-input'], 'sig=("authorization" "atproto-space-audience");tag="atproto-space-credential"');
  const sig = /^sig=:(.+):$/.exec(h.signature!)![1]!;
  assert.equal(Buffer.from(sig, 'base64').length, 64);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await importDidKey(key.did), Buffer.from(sig, 'base64'), new TextEncoder().encode(signatureBase('Atproto-Space-Credential abc', 'did:plc:bob'))));
  console.log('signatures OK');
}

// ---------- spaces and members ----------
const world = new World();
const alice = world.session(DIDS.alice);
const bob = world.session(DIDS.bob);
const carol = world.session(DIDS.carol);
let space: string;
{
  const made = await createLeagueSpace(alice, DIDS.alice);
  space = made.space;
  assert.equal(made.id, space.split('/').pop());
  assert.match(made.id, /^[a-z2-7]{12}$/, 'generated key');
  assert.ok(space.startsWith(`at:space/${DIDS.alice}/${LEAGUE_SPACE_TYPE}/`));
  assert.deepEqual(world.spaces.get(space)!.policy, { $type: 'com.atproto.memberspace.policy', publicRead: false, publicWrite: false, publishPolicy: false, publishMembers: false });
  const keyed = await createLeagueSpace(alice, DIDS.alice, { skey: 'fixed1', policy: { allowedApps: ['https://app.example/client.json'] } });
  assert.equal(keyed.space, `at:space/${DIDS.alice}/${LEAGUE_SPACE_TYPE}/fixed1`);
  assert.deepEqual(world.last!.body, { spaceType: LEAGUE_SPACE_TYPE, skey: 'fixed1', policy: memberPolicy({ allowedApps: ['https://app.example/client.json'] }) });
  await rejects(createLeagueSpace(alice, DIDS.alice, { skey: 'fixed1' }), SpaceAlreadyExistsError, 'SpaceAlreadyExists');
  assert.equal((await getSpace(alice, space)).policy.$type, 'com.atproto.memberspace.policy');
  await rejects(getSpace(bob, space), NotAuthorizedError, 'NotAuthorized');
  await rejects(getSpace(alice, spaceRef(DIDS.alice, 'missing')), SpaceNotFoundError);
  assert.deepEqual((await listSpaces(alice)).sort(), [keyed.space, space].sort());

  // members
  await addMember(alice, space, DIDS.bob);
  assert.deepEqual(world.last!.body, { space, members: [{ did: DIDS.bob, read: true, write: true }] });
  await addMembers(alice, space, [{ did: DIDS.carol, read: true, write: false }]);
  assert.deepEqual(await listMembers(alice, space), [
    { did: DIDS.bob, read: true, write: true },
    { did: DIDS.carol, read: true, write: false },
  ]);
  await rejects(addMember(bob, space, DIDS.dave), NotAuthorizedError);
  const before = world.log.length;
  await addMembers(alice, space, Array.from({ length: 150 }, (_, i) => ({ did: `did:plc:m${i}`, read: true, write: true })));
  assert.equal(world.log.length - before, 2, '150 members are two putMembers calls');
  assert.equal((await listMembers(alice, space)).length, 152, 'listMembers follows cursors');
  await removeMembers(alice, space, Array.from({ length: 150 }, (_, i) => `did:plc:m${i}`));
  await removeMember(alice, space, DIDS.carol);
  assert.deepEqual((await listMembers(alice, space)).map((m) => m.did), [DIDS.bob]);
  const personal = await alice.fetch('/xrpc/com.atproto.space.createSpace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spaceType: 'com.resolutionleague.personal', skey: 'self', policy: { $type: 'com.atproto.personalspace.policy' } }) });
  const personalRef = ((await personal.json()) as any).space as string;
  await rejects(addMember(alice, personalRef, DIDS.bob), PolicyMismatchError, 'PolicyMismatch');
  await deleteSpace(alice, keyed.space);
  await rejects(getSpace(alice, keyed.space), SpaceNotFoundError);
  await rejects(deleteSpace(alice, keyed.space), SpaceNotFoundError);
  console.log('spaces and members OK');
}

// ---------- records ----------
{
  const t = { space, repo: DIDS.alice, collection: COLLECTIONS.league };
  const put = await putRecord(alice, { ...t, rkey: 'self', record: { name: 'Reading' } });
  assert.equal(put.uri, `${space}/${DIDS.alice}/${COLLECTIONS.league}/self`);
  assert.deepEqual(world.last!.body, { space, repo: DIDS.alice, collection: COLLECTIONS.league, rkey: 'self', validate: false, record: { $type: COLLECTIONS.league, name: 'Reading' } });
  assert.equal((await getRecord<any>(alice, { ...t, rkey: 'self' })).value.name, 'Reading');
  await putRecord(alice, { ...t, rkey: 'self', record: { name: 'Reading 2' } });
  assert.equal((await getRecord<any>(alice, { ...t, rkey: 'self' })).value.name, 'Reading 2', 'putRecord replaces');
  await rejects(getRecord(alice, { ...t, rkey: 'nope' }), RecordNotFoundError, 'RecordNotFound');

  const c = { space, repo: DIDS.bob, collection: COLLECTIONS.checkin };
  const created = await createRecord(bob, { ...c, record: { text: 'one' } });
  assert.match(created.uri, new RegExp(`^${space}/${DIDS.bob}/${COLLECTIONS.checkin}/tid\\d+$`));
  assert.equal(world.last!.body.validate, false);
  assert.equal(world.last!.body.rkey, undefined, 'no rkey: the PDS makes a TID');
  await createRecord(bob, { ...c, rkey: 'x', record: { text: 'two' } });
  await rejects(createRecord(bob, { ...c, rkey: 'x', record: { text: 'again' } }), RecordAlreadyExistsError, 'RecordAlreadyExists');
  await rejects(createRecord(bob, { ...c, repo: DIDS.alice, record: { text: 'not mine' } }), NotAuthorizedError);
  await rejects(createRecord(bob, { ...c, space: spaceRef(DIDS.alice, 'ghost'), record: { text: 'x' } }), SpaceNotFoundError);
  await rejects(createRecord(carol, { ...c, repo: DIDS.carol, record: { text: 'read-only member' } }), NotAuthorizedError);

  const page1 = await listRecords<any>(bob, { ...c, limit: 1 });
  assert.equal(page1.records.length, 1);
  assert.ok(page1.cursor);
  const all = await listAllRecords((cursor) => listRecords<any>(bob, { ...c, limit: 1, cursor }));
  assert.deepEqual(all.map((r) => r.value!.text), ['one', 'two']);

  await applyWrites(bob, { space, repo: DIDS.bob, writes: [{ op: 'create', collection: COLLECTIONS.goal, rkey: 'g1', value: { text: 'goal' } }, { op: 'update', collection: COLLECTIONS.goal, rkey: 'g1', value: { text: 'goal 2' } }, { op: 'delete', collection: COLLECTIONS.checkin, rkey: 'x' }] });
  assert.deepEqual(lastBody().writes.map((w: any) => w.$type), ['com.atproto.space.applyWrites#create', 'com.atproto.space.applyWrites#update', 'com.atproto.space.applyWrites#delete']);
  assert.equal(lastBody().writes[0].value.$type, COLLECTIONS.goal);
  assert.equal((await getRecord<any>(bob, { space, repo: DIDS.bob, collection: COLLECTIONS.goal, rkey: 'g1' })).value.text, 'goal 2');
  await deleteRecord(bob, { ...c, rkey: 'x' });
  await rejects(getRecord(bob, { ...c, rkey: 'x' }), RecordNotFoundError);
  await deleteRecord(bob, { ...c, rkey: 'x' }); // already gone: fine
  console.log('records OK');
}

// ---------- blobs ----------
let photo: BlobRef;
{
  photo = await uploadBlob(bob, new Uint8Array([1, 2, 3, 4]), 'image/png');
  assert.equal(world.log.at(-1), 'pds.bob com.atproto.repo.uploadBlob');
  assert.equal(world.last!.headers.get('content-type'), 'image/png');
  assert.equal(photo.size, 4);
  assert.equal(blobCid(photo), photo.ref.$link);
  const ref = { space, repo: DIDS.bob, cid: blobCid(photo) };
  await rejects(getSpaceBlob(bob.fetch, ref), BlobNotFoundError, 'BlobNotFound');
  await createRecord(bob, { space, repo: DIDS.bob, collection: COLLECTIONS.checkin, rkey: 'withphoto', record: { text: 'proof', images: [photo] } });
  const got = await getSpaceBlob(bob.fetch, ref);
  assert.deepEqual([...got.bytes], [1, 2, 3, 4]);
  assert.equal(got.contentType, 'image/png');
  console.log('blobs OK');
}

// ---------- error mapping ----------
{
  const cases: [number, string, new (...a: any[]) => Error][] = [
    [403, 'ScopeMissingError', ScopeMissingError],
    [403, 'InsufficientScope', ScopeMissingError],
    [400, 'SpaceNotFound', SpaceNotFoundError],
    [400, 'SpaceAlreadyExists', SpaceAlreadyExistsError],
    [400, 'RecordNotFound', RecordNotFoundError],
    [400, 'RepoNotFound', RepoNotFoundError],
    [403, 'NotAuthorized', NotAuthorizedError],
    [400, 'AccountNotAuthorized', NotAuthorizedError],
    [400, 'AppNotAuthorized', NotAuthorizedError],
    [400, 'InvalidDelegationToken', InvalidDelegationTokenError],
    [401, 'ExpiredToken', UnauthorizedError],
    [401, 'SomethingElse', UnauthorizedError],
    [500, 'InternalServerError', SpaceRecordsError],
  ];
  for (const [status, error, type] of cases) {
    world.inject.set('pds.alice com.atproto.space.getSpace', { status, error });
    await assert.rejects(getSpace(alice, space), (e: any) => { const x = e as { code?: string; status?: number }; return e instanceof type && x.code === error && x.status === status; }, error);
  }
  world.noScope.add(DIDS.alice);
  await rejects(createLeagueSpace(alice, DIDS.alice), ScopeMissingError);
  world.noScope.delete(DIDS.alice);
  const bare = await createLeagueSpace({ fetch: async () => new Response('gateway timeout', { status: 504 }) }, DIDS.alice).catch((e) => e);
  assert.ok(bare instanceof SpaceRecordsError && bare.code === 'HttpError' && bare.status === 504, 'non-JSON failure');
  assert.ok(new ScopeMissingError('x', 'x', 1) instanceof SpaceRecordsError);
  console.log('error mapping OK');
}

// ---------- credential chain ----------
{
  const mkReader = (did: string, extra: Partial<Parameters<typeof createSpaceReader>[0]> = {}) =>
    createSpaceReader({ readerDid: did, pds: world.session(did), resolveHost: hostResolver, fetch: world.plainFetch, now: () => world.clock, ...extra });
  const cLog = (from: number) => world.log.slice(from);

  // carol was removed above; give her read back, and give bob and carol a check-in each
  await addMember(alice, space, DIDS.carol, { write: true });
  await createRecord(carol, { space, repo: DIDS.carol, collection: COLLECTIONS.checkin, rkey: 'c1', record: { text: 'carol says hi' } });
  await createRecord(alice, { space, repo: DIDS.alice, collection: COLLECTIONS.checkin, rkey: 'a1', record: { text: 'alice says hi' } });

  // a direct call to your own PDS cannot see another member's repo
  await rejects(listRecords(bob, { space, repo: DIDS.alice, collection: COLLECTIONS.checkin }), RepoNotFoundError);

  // bob reads alice and carol: one delegation token, one exchange, credentialed reads at each owner's PDS
  const bobReads = mkReader(DIDS.bob);
  let mark = world.log.length;
  const fromAlice = await bobReads.readSpaceRecords<any>(space, DIDS.alice, { collection: COLLECTIONS.checkin });
  assert.deepEqual(fromAlice.records.map((r) => r.value!.text), ['alice says hi']);
  assert.deepEqual(cLog(mark), [
    'pds.bob com.atproto.space.getDelegationToken', // reader's own PDS, as the reader
    'pds.alice com.atproto.space.authorizeSpaceSync', // authority's host, unauthenticated
    'pds.alice com.atproto.space.listRecords [cred]', // repo owner's PDS, with the credential
  ]);
  mark = world.log.length;
  const one = await bobReads.readSpaceRecord<any>(space, DIDS.carol, COLLECTIONS.checkin, 'c1');
  assert.equal(one.value.text, 'carol says hi');
  assert.deepEqual(cLog(mark), ['pds.carol com.atproto.space.getRecord [cred]'], 'credential is reused for every member host');
  assert.equal((await bobReads.readAllSpaceRecords<any>(space, DIDS.carol, COLLECTIONS.checkin)).length, 1);

  // a host that wants a MAC for single-record reads: fall back to listing the collection
  world.requireMacOnGetRecord = true;
  mark = world.log.length;
  assert.equal((await bobReads.readSpaceRecord<any>(space, DIDS.carol, COLLECTIONS.checkin, 'c1')).value.text, 'carol says hi');
  assert.deepEqual(cLog(mark), ['pds.carol com.atproto.space.getRecord [cred]', 'pds.carol com.atproto.space.listRecords [cred]']);
  await rejects(bobReads.readSpaceRecord(space, DIDS.carol, COLLECTIONS.checkin, 'nope'), RecordNotFoundError);
  world.requireMacOnGetRecord = false;

  // the signed request: scheme, audience and the credentialKey's signature
  const lastHeaders = world.last!.headers;
  assert.equal(lastHeaders.get('atproto-space-audience'), DIDS.carol);
  assert.ok(lastHeaders.get('authorization')!.startsWith('Atproto-Space-Credential '));

  // a blob through the chain
  const photoCids = await bobReads.listSpaceBlobs(space, DIDS.bob); // own repo: no credential
  assert.deepEqual(photoCids, [blobCid(photo)]);

  // reading your own repo never mints a credential
  mark = world.log.length;
  assert.equal((await bobReads.readSpaceRecords(space, DIDS.bob, { collection: COLLECTIONS.checkin })).records.length, 2);
  assert.ok(cLog(mark).every((l) => !l.includes('getDelegationToken') && !l.includes('authorizeSpaceSync') && !l.includes('[cred]')));

  // alice (the authority) reads bob's repo, including a photo
  const aliceReads = mkReader(DIDS.alice);
  const bobPhoto = await aliceReads.readSpaceBlob(space, DIDS.bob, blobCid(photo));
  assert.deepEqual([...bobPhoto.bytes], [1, 2, 3, 4]);
  assert.deepEqual(await aliceReads.listSpaceBlobs(space, DIDS.bob), [blobCid(photo)]);

  // delegation tokens are single use: the fake rejects a replay, so every mint must ask for a new one
  const delegations = world.log.filter((l) => l.includes('getDelegationToken')).length;
  const auths = world.log.filter((l) => l.includes('authorizeSpaceSync')).length;
  assert.equal(delegations, auths);

  // expiry: after the credential's lifetime the chain runs again
  world.clock += 11 * 60_000;
  mark = world.log.length;
  await bobReads.readSpaceRecords(space, DIDS.alice);
  assert.deepEqual(cLog(mark).slice(0, 2), ['pds.bob com.atproto.space.getDelegationToken', 'pds.alice com.atproto.space.authorizeSpaceSync'], 'renewed before use');

  // a 401 mid-life (revoked, clock skew) renews once and retries
  const skewed = mkReader(DIDS.bob);
  await skewed.readSpaceRecords(space, DIDS.alice);
  world.inject.set('pds.alice com.atproto.space.listRecords', { status: 401, error: 'ExpiredToken' });
  mark = world.log.length;
  await skewed.readSpaceRecords(space, DIDS.alice);
  assert.deepEqual(cLog(mark), [
    'pds.alice com.atproto.space.listRecords [cred]',
    'pds.bob com.atproto.space.getDelegationToken',
    'pds.alice com.atproto.space.authorizeSpaceSync',
    'pds.alice com.atproto.space.listRecords [cred]',
  ]);
  // two refusals in a row: the second is surfaced, not retried forever
  const always = mkReader(DIDS.bob, {
    fetch: async (input, init) => {
      const res = await world.plainFetch(input, init);
      return String(input).includes('listRecords') ? new Response(JSON.stringify({ error: 'InvalidToken' }), { status: 401 }) : res;
    },
  });
  await rejects(always.readSpaceRecords(space, DIDS.alice), UnauthorizedError);
  world.inject.clear();

  // not a member: the chain stops at the delegation token with a typed error and nothing is cached
  const stranger = mkReader(DIDS.dave);
  const exchanges = () => world.log.filter((l) => l.includes('authorizeSpaceSync')).length;
  const exchangesBefore = exchanges();
  await rejects(stranger.readSpaceRecords(space, DIDS.alice), NotAuthorizedError, 'NotAuthorized');
  assert.equal(exchanges(), exchangesBefore, 'no exchange without a delegation token');
  // removed member: forget() drops the cached credential, then the chain fails
  await removeMember(alice, space, DIDS.carol);
  const carolReads = mkReader(DIDS.carol);
  carolReads.forget(space);
  await rejects(carolReads.readSpaceRecords(space, DIDS.alice), NotAuthorizedError);

  // a replayed delegation token is refused by the host and surfaces typed
  const tok = ((await (await bob.fetch(`/xrpc/com.atproto.space.getDelegationToken?space=${encodeURIComponent(space)}`)).json()) as any).token as string;
  const send = (body: unknown) => world.plainFetch('https://pds.alice/xrpc/com.atproto.space.authorizeSpaceSync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const k = await generateCredentialKey();
  assert.equal((await send({ space, credentialKey: k.did, delegationToken: tok })).status, 200);
  assert.equal((await send({ space, credentialKey: k.did, delegationToken: tok })).status, 400);

  // the scheme is configurable (older hosts use plain `Atproto-Space`): the fake only accepts the new one
  await rejects(mkReader(DIDS.bob, { scheme: 'Atproto-Space' }).readSpaceRecords(space, DIDS.alice), UnauthorizedError);

  // concurrent first reads share one mint
  const shared = mkReader(DIDS.bob);
  mark = world.log.length;
  await Promise.all([shared.readSpaceRecords(space, DIDS.alice), shared.readSpaceRecords(space, DIDS.alice), shared.readSpaceRecords(space, DIDS.alice)]);
  assert.equal(cLog(mark).filter((l) => l.includes('authorizeSpaceSync')).length, 1);
  console.log('credential chain OK');
}

// ---------- host resolution ----------
{
  const urls: string[] = [];
  const resolve = createHostResolver({
    plcUrl: 'https://plc.test/',
    fetch: async (u) => {
      urls.push(String(u));
      const docs: Record<string, unknown> = {
        'https://plc.test/did:plc:one': { service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.one' }] },
        'https://plc.test/did:plc:two': { service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.two' }, { id: '#atproto_space_host', serviceEndpoint: 'https://space.two' }] },
        'https://example.com/.well-known/did.json': { service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.web' }] },
      };
      const doc = docs[String(u)];
      return doc ? new Response(JSON.stringify(doc)) : new Response('{}', { status: 404 });
    },
  });
  assert.equal(await resolve('did:plc:one', 'pds'), 'https://pds.one');
  assert.equal(await resolve('did:plc:one', 'space_host'), 'https://pds.one', 'space host falls back to the PDS');
  assert.equal(await resolve('did:plc:two', 'space_host'), 'https://space.two');
  assert.equal(await resolve('did:plc:two', 'pds'), 'https://pds.two');
  assert.equal(await resolve('did:web:example.com', 'pds'), 'https://pds.web');
  assert.equal(urls.filter((u) => u.endsWith('did:plc:one')).length, 1, 'cached');
  await assert.rejects(resolve('did:plc:missing', 'pds'));
  await assert.rejects(resolve('did:key:zabc', 'pds'));
  console.log('host resolution OK');
}

// ---------- converters ----------
{
  const actor = (did: string) => ({ did, handle: `${did.slice(8)}.test` });
  const now = new Date('2027-01-05T12:00:00Z');
  const league = leagueToRecord({ name: 'Reading', description: 'Read more', icon: 'book', duration: 'quarter', startsAt: '2027-01-04T00:00:00Z', mode: 'theme', themeId: 'reading', visibility: 'open' }, now);
  assert.deepEqual(parseLeague(JSON.parse(JSON.stringify(league))), league);
  const base = leagueFromRecord(space, DIDS.alice, league, actor(DIDS.alice));
  assert.equal(base.id, space.split('/').pop());
  assert.equal(base.uri, `${space}/${DIDS.alice}/${COLLECTIONS.league}/self`);
  assert.equal(base.endsAt, '2027-04-05T00:00:00.000Z', '13 weeks after the start');
  const annual = { ...league, duration: 'annual' as const };
  assert.equal(leagueFromRecord(space, DIDS.alice, annual, actor(DIDS.alice)).sharedGoal, 'Read 12 books this year');
  for (const sharedGoal of ['My custom target', 'Read 4 books this quarter']) {
    assert.equal(leagueFromRecord(space, DIDS.alice, { ...annual, sharedGoal }, actor(DIDS.alice)).sharedGoal, sharedGoal);
  }
  assert.equal(base.themeId, 'reading');
  assert.equal(parseLeague({ ...league, duration: 'decade' }), undefined);
  assert.equal(parseLeague('nope'), undefined);
  assert.equal(parseMembership(membershipToRecord({ invitedBy: DIDS.bob }, now))!.invitedBy, DIDS.bob);
  assert.equal(parseMembership({ role: 'boss' }), undefined);

  const weekly = goalToRecord({ period: 'weekly', text: 'Read 50 pages', category: 'reading', leagueId: 'x', private: false }, { space, supersedes: `${space}/${DIDS.bob}/${COLLECTIONS.goal}/old1`, parent: `${space}/${DIDS.bob}/${COLLECTIONS.goal}/q1` }, now);
  assert.equal(weekly.league, space);
  assert.deepEqual(parseGoal(weekly), weekly);
  const goal = goalFromRecord({ uri: `${space}/${DIDS.bob}/${COLLECTIONS.goal}/g9`, cid: 'c', value: weekly }, { league: { id: base.id, name: 'Reading' }, parent: { id: 'q1', period: 'quarterly', text: 'Read 4 books' }, now });
  assert.equal(goal.id, 'g9');
  assert.equal(goal.supersedes, 'old1');
  assert.equal(goal.isCurrent, true);
  assert.equal(goal.parent!.id, 'q1');
  const ended = goalFromRecord({ uri: goal.uri!, cid: 'c', value: endGoal(weekly, new Date('2027-01-06T00:00:00Z')) }, { now: new Date('2027-01-07T00:00:00Z') });
  assert.equal(ended.isCurrent, false);
  const priv = goalToRecord({ period: 'monthly', text: 'Run', private: true, leagueId: 'x' }, { space }, now);
  assert.equal(priv.league, undefined, 'private goals carry no league');
  assert.equal(goalFromRecord({ uri: 'at:space/a/b/c/d/e/f', cid: 'c', value: priv }, { league: { id: 'x', name: 'x' } }).league, undefined);
  assert.equal(parseGoal({ ...weekly, private: 'yes' }), undefined);

  const rec = checkinToRecord({ goalId: 'g9', mood: 'onTrack', text: 'Did it', links: ['https://example.com'] }, { goal: { uri: goal.uri!, text: weekly.text }, space, round: 3, images: [photo] }, now);
  assert.equal(rec.period, 'weekly');
  assert.equal(rec.round, 3);
  assert.deepEqual(parseCheckin(JSON.parse(JSON.stringify(rec))), rec);
  const checkin = checkinFromRecord({ uri: `${space}/${DIDS.bob}/${COLLECTIONS.checkin}/k1`, cid: 'c', value: rec }, { author: actor(DIDS.bob), viewerDid: DIDS.bob, imageUrl: (b, did) => `https://api.test/blobs/${did}/${blobCid(b)}` });
  assert.equal(checkin.isMine, true);
  assert.equal(checkin.leagueId, base.id);
  assert.equal(checkin.goal.id, 'g9');
  assert.deepEqual(checkin.images, [`https://api.test/blobs/${DIDS.bob}/${blobCid(photo)}`]);
  const monthly = checkinToRecord({ period: 'monthly', goalId: 'g', text: 'Month' }, { goal: { uri: goal.uri!, text: 't' }, space, round: 2 }, now);
  assert.equal(monthly.league, undefined, 'private check-ins have no league or round');
  assert.equal(monthly.round, undefined);
  assert.equal(parseCheckin({ ...rec, images: [{ nope: 1 }] }), undefined);
  assert.equal(parseCheckin({ ...rec, mood: 'great' }), undefined);

  const award = awardToRecord({ subjectDid: DIDS.bob, title: 'Most consistent', description: 'Every week' }, { space, leagueName: 'Reading' }, now);
  assert.deepEqual(parseAward(award), award);
  const a = awardFromRecord({ uri: `${space}/${DIDS.alice}/${COLLECTIONS.award}/w1`, cid: 'c', value: award }, { subject: actor(DIDS.bob), league: { id: base.id, name: 'Reading' } });
  assert.equal(a.title, 'Most consistent');
  assert.equal(a.subject.did, DIDS.bob);
  assert.equal(parseAward({ ...award, subject: 5 }), undefined);

  assert.deepEqual(parseRecordUri(`${space}/${DIDS.bob}/${COLLECTIONS.checkin}/k1`), { space, repo: DIDS.bob, collection: COLLECTIONS.checkin, rkey: 'k1' });
  assert.equal(parseRecordUri('at://did:plc:x/app.bsky.feed.post/1'), undefined);
  assert.ok(LEAGUE_SCOPE.includes('manage=create') && LEAGUE_SCOPE.includes('authority=*') && LEAGUE_SCOPE.includes('blob:image/*'));
  const lexicons = new Lexicons();
  for (const id of [LEAGUE_SPACE_TYPE, PERSONAL_SPACE_TYPE, ...Object.values(COLLECTIONS)]) {
    const file = new URL(`../lexicons/${id.replaceAll('.', '/')}.json`, import.meta.url);
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(doc.id, id);
    lexicons.add(doc);
  }
  for (const [id, key, collections] of [
    [LEAGUE_SPACE_TYPE, 'any', Object.values(COLLECTIONS)],
    [PERSONAL_SPACE_TYPE, `literal:${PERSONAL_SPACE_KEY}`, PERSONAL_COLLECTIONS],
  ] as const) {
    const def = lexicons.getDefOrThrow(id, ['space']);
    assert.equal(def.key, key);
    assert.deepEqual([...def.collections].sort(), [...collections].sort());
  }
  // The fake PDS allocates synthetic blob IDs. Use a syntactically valid CID on the wire.
  const image = { ...photo, ref: { $link: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku' } };
  for (const record of [league, membershipToRecord({ invitedBy: DIDS.bob }, now), endGoal(weekly, now),
    priv, { ...rec, images: [image] }, monthly, award]) {
    const def = lexicons.getDefOrThrow(record.$type, ['record']);
    const singleton = record.$type === COLLECTIONS.league || record.$type === COLLECTIONS.membership;
    assert.equal(def.key, singleton ? 'literal:self' : 'tid');
    for (const field of Object.keys(record)) {
      assert.ok(field === '$type' || Object.hasOwn(def.record.properties, field), `${record.$type}.${field}`);
    }
    lexicons.assertValidRecord(record.$type, jsonStringToLex(JSON.stringify(record)));
  }
  console.log('converters OK');
}

console.log('records OK');
