import { SpaceRef } from '@atproto/syntax';
import type { PdsSession } from '../auth/spaces';
import { getSpaceBlob, listSpaceBlobs } from './blobs';
import { RecordNotFoundError, SpaceRecordsError, UnauthorizedError } from './errors';
import { getRecordVia, listRecordsVia, type ListedRecord, type RecordPage } from './records';
import { createSpaceSigHeaders, generateCredentialKey, type CredentialKey } from './sig';
import type { SpaceRefString, StoredRecord } from './types';
import { xrpc, type Send } from './xrpc';

/**
 * Reading ANOTHER member's records. They live in that member's repo, on that member's PDS, and your
 * own PDS answers RepoNotFound. The chain (all from the published lexicons):
 *
 *  1. com.atproto.space.getDelegationToken  at the READER's own PDS, as the reader (OAuth session).
 *  2. com.atproto.space.authorizeSpaceSync  at the authority's space host, unauthenticated: body
 *     {space, credentialKey: <fresh P-256 did:key>, delegationToken} -> {credential}.
 *  3. Reads (listRecords, getRecord, getBlob, listBlobs) at the repo owner's PDS with
 *     `Authorization: <scheme> <credential>`, `atproto-space-audience: <repo owner did>` and an RFC 9421
 *     signature by the credentialKey over those two headers (sig.ts).
 *
 * Record MACs (`Accept-Signature`) are not requested: results are trusted as far as the TLS connection
 * to the repo owner's PDS, as with any XRPC read. Credentials are cached in memory per Space until
 * shortly before they expire, and renewed once when a read is refused with 401.
 * Inputs are injected (the reader's PDS session, plain fetch, host resolution) so it can be tested.
 */

/** `pds` is the account's `#atproto_pds` service; `space_host` is `#atproto_space_host`, falling back to `pds`. */
export type HostKind = 'pds' | 'space_host';
export type ResolveHost = (did: string, kind: HostKind) => Promise<string>;

export interface SpaceReaderOptions {
  /** The reader's own DID. Their own repo is read straight from their PDS, with no credential. */
  readerDid: string;
  /** The reader's authenticated PDS session. */
  pds: PdsSession;
  /** Where a DID's PDS or space host lives (see resolve.ts). */
  resolveHost: ResolveHost;
  /** Unauthenticated fetch for other hosts. Default: global fetch with a 15 s timeout. */
  fetch?: typeof fetch;
  /** Authorization scheme for credential reads. The current reference sends `Atproto-Space-Credential`; older vlpds docs say `Atproto-Space`. */
  scheme?: string;
  now?: () => number;
  generateKey?: () => Promise<CredentialKey>;
}

interface Credential {
  token: string;
  key: CredentialKey;
  /** ms since epoch. */
  renewAt: number;
  headers: Map<string, Promise<Record<string, string>>>;
}

export interface ReadOptions {
  collection?: string;
  limit?: number;
  cursor?: string;
  excludeValues?: boolean;
}

export interface SpaceReader {
  /** One page of a member's records in a Space. */
  readSpaceRecords<T = Record<string, unknown>>(space: SpaceRefString, repoDid: string, opts?: ReadOptions): Promise<RecordPage<T>>;
  /** All of a member's records in one collection (follows cursors). */
  readAllSpaceRecords<T = Record<string, unknown>>(space: SpaceRefString, repoDid: string, collection: string): Promise<ListedRecord<T>[]>;
  readSpaceRecord<T = Record<string, unknown>>(space: SpaceRefString, repoDid: string, collection: string, rkey: string): Promise<StoredRecord<T>>;
  readSpaceBlob(space: SpaceRefString, repoDid: string, cid: string): Promise<{ bytes: Uint8Array; contentType: string }>;
  listSpaceBlobs(space: SpaceRefString, repoDid: string): Promise<string[]>;
  /** Drop the cached credential for a Space (e.g. after the person was removed from it). */
  forget(space: SpaceRefString): void;
}

/** Decodes a JWT payload without verifying it; only `exp` is read, to know when to renew. */
export function jwtPayload(token: string): { exp?: number; iat?: number } {
  try {
    const b64 = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
  } catch {
    return {};
  }
}

const RENEW_MARGIN_MS = 60_000;
const DEFAULT_LIFETIME_MS = 5 * 60_000;

export function createSpaceReader(o: SpaceReaderOptions): SpaceReader {
  const now = o.now ?? Date.now;
  const scheme = o.scheme ?? 'Atproto-Space-Credential';
  const plainFetch = o.fetch ?? ((input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(15_000) }));
  const generateKey = o.generateKey ?? generateCredentialKey;
  const creds = new Map<string, Promise<Credential>>();

  const sendTo = (host: string): Send => (path, init) => plainFetch(host.replace(/\/+$/, '') + path, init);

  async function mint(space: SpaceRefString): Promise<Credential> {
    const authority = SpaceRef.parse(space).spaceDid;
    // 1. Delegation token: single use and short lived, so one per credential.
    const { token: delegationToken } = await xrpc<{ token: string }>(o.pds.fetch, 'com.atproto.space.getDelegationToken', { params: { space } });
    const key = await generateKey();
    // 2. Exchange it at the authority's space host.
    const host = await o.resolveHost(authority, 'space_host');
    const { credential } = await xrpc<{ credential: string }>(sendTo(host), 'com.atproto.space.authorizeSpaceSync', {
      body: { space, credentialKey: key.did, delegationToken },
    });
    const { exp } = jwtPayload(credential);
    const expiresAt = exp ? exp * 1000 : now() + DEFAULT_LIFETIME_MS;
    return { token: credential, key, renewAt: expiresAt - RENEW_MARGIN_MS, headers: new Map() };
  }

  async function credential(space: SpaceRefString, renew = false): Promise<Credential> {
    const existing = creds.get(space);
    if (existing && !renew) {
      const cred = await existing;
      if (now() < cred.renewAt) return cred;
      // Someone else already replaced the stale one.
      if (creds.get(space) !== existing) return credential(space);
    }
    const fresh = mint(space);
    creds.set(space, fresh);
    // A failed mint is not kept.
    fresh.catch(() => creds.get(space) === fresh && creds.delete(space));
    return fresh;
  }

  function headersFor(cred: Credential, audience: string): Promise<Record<string, string>> {
    let h = cred.headers.get(audience);
    if (!h) {
      h = createSpaceSigHeaders({ authorization: `${scheme} ${cred.token}`, audience, key: cred.key });
      cred.headers.set(audience, h);
    }
    return h;
  }

  /** Runs `fn` at the repo owner's PDS with the credential, renewing it once if refused with 401. */
  async function viaCredential<T>(space: SpaceRefString, repoDid: string, fn: (send: Send, headers?: Record<string, string>) => Promise<T>): Promise<T> {
    // Your own repo is on your own PDS: no credential needed.
    if (repoDid === o.readerDid) return fn(o.pds.fetch);
    const host = await o.resolveHost(repoDid, 'pds');
    for (let attempt = 0; ; attempt++) {
      const cred = await credential(space, attempt > 0);
      try {
        return await fn(sendTo(host), await headersFor(cred, repoDid));
      } catch (err) {
        if (attempt === 0 && err instanceof UnauthorizedError) continue;
        throw err;
      }
    }
  }

  const reader: SpaceReader = {
    readSpaceRecords: (space, repo, opts = {}) => viaCredential(space, repo, (send, h) => listRecordsVia(send, { space, repo, ...opts }, h)),
    async readAllSpaceRecords(space, repo, collection) {
      const out: ListedRecord<any>[] = [];
      let cursor: string | undefined;
      do {
        const page: RecordPage<any> = await reader.readSpaceRecords(space, repo, { collection, cursor, limit: 100 });
        out.push(...page.records);
        cursor = page.records.length ? page.cursor : undefined;
      } while (cursor);
      return out;
    },
    async readSpaceRecord(space, repo, collection, rkey) {
      try {
        return await viaCredential(space, repo, (send, h) => getRecordVia(send, { space, repo, collection, rkey }, h));
      } catch (err) {
        // Some hosts (pds.crate.social, verified live) refuse a single-record read made with a credential
        // unless the request asks for a MAC (an ECDH key exchange). Listing needs none, and the MAC only adds
        // integrity beyond TLS, so scan the member's collection instead.
        if (!(err instanceof SpaceRecordsError && err.code === 'InvalidSpaceMac')) throw err;
        const hit = (await reader.readAllSpaceRecords(space, repo, collection)).find((r) => r.rkey === rkey);
        if (!hit) throw new RecordNotFoundError(`No record ${collection}/${rkey} in ${repo}`, 'RecordNotFound', 400);
        return { uri: `${space}/${repo}/${collection}/${rkey}`, cid: hit.cid, value: hit.value as any };
      }
    },
    readSpaceBlob: (space, repo, cid) => viaCredential(space, repo, (send, h) => getSpaceBlob(send, { space, repo, cid }, h)),
    async listSpaceBlobs(space, repo) {
      const out: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await viaCredential(space, repo, (send, h) => listSpaceBlobs(send, { space, repo, cursor }, h));
        out.push(...page.cids);
        cursor = page.cids.length ? page.cursor : undefined;
      } while (cursor);
      return out;
    },
    forget: (space) => void creds.delete(space),
  };
  return reader;
}
