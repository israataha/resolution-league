import type { PdsSession } from '../auth/spaces';
import type { SpaceRefString, StoredRecord } from './types';
import { xrpc, type Send } from './xrpc';

/**
 * Record calls in a Space, as the signed-in person, against their own PDS
 * (com.atproto.space.{createRecord,putRecord,getRecord,listRecords,deleteRecord,applyWrites}).
 * `repo` is the DID whose repo holds the record: for writes, always the caller's own.
 * To read ANOTHER member's repo use `createSpaceReader` (credential.ts): their records are
 * not on your PDS.
 */

export interface RecordTarget {
  space: SpaceRefString;
  repo: string;
  collection: string;
}

// The lexicons are not published yet, so the PDS cannot validate; drop `validate: false` once they are.
const VALIDATE = false;

const withType = (collection: string, record: object) => ({ $type: collection, ...record });

export function createRecord(
  pds: PdsSession,
  t: RecordTarget & { record: object; rkey?: string },
): Promise<{ uri: string; cid: string }> {
  return xrpc(pds.fetch, 'com.atproto.space.createRecord', {
    body: { space: t.space, repo: t.repo, collection: t.collection, ...(t.rkey ? { rkey: t.rkey } : {}), validate: VALIDATE, record: withType(t.collection, t.record) },
  });
}

/** Create or replace. */
export function putRecord(pds: PdsSession, t: RecordTarget & { rkey: string; record: object }): Promise<{ uri: string; cid: string }> {
  return xrpc(pds.fetch, 'com.atproto.space.putRecord', {
    body: { space: t.space, repo: t.repo, collection: t.collection, rkey: t.rkey, validate: VALIDATE, record: withType(t.collection, t.record) },
  });
}

/** Throws RecordNotFoundError when missing. */
export function getRecord<T = Record<string, unknown>>(pds: PdsSession, t: RecordTarget & { rkey: string }): Promise<StoredRecord<T>> {
  return getRecordVia(pds.fetch, t);
}

export interface ListedRecord<T = Record<string, unknown>> {
  collection: string;
  rkey: string;
  cid: string;
  value?: T;
}
export interface RecordPage<T> {
  records: ListedRecord<T>[];
  cursor?: string;
}

export function listRecords<T = Record<string, unknown>>(
  pds: PdsSession,
  t: { space: SpaceRefString; repo: string; collection?: string; limit?: number; cursor?: string; excludeValues?: boolean },
): Promise<RecordPage<T>> {
  return listRecordsVia(pds.fetch, t);
}

/** Every record of a collection, across pages. */
export async function listAllRecords<T = Record<string, unknown>>(
  list: (cursor?: string) => Promise<RecordPage<T>>,
  maxPages = 50,
): Promise<ListedRecord<T>[]> {
  const out: ListedRecord<T>[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const page = await list(cursor);
    out.push(...page.records);
    if (!page.cursor || !page.records.length) break;
    cursor = page.cursor;
  }
  return out;
}

/** Deleting a record that is already gone succeeds. */
export async function deleteRecord(pds: PdsSession, t: RecordTarget & { rkey: string }): Promise<void> {
  await xrpc(pds.fetch, 'com.atproto.space.deleteRecord', { body: { space: t.space, repo: t.repo, collection: t.collection, rkey: t.rkey } });
}

export type Write =
  | { op: 'create'; collection: string; rkey?: string; value: object }
  | { op: 'update'; collection: string; rkey: string; value: object }
  | { op: 'delete'; collection: string; rkey: string };

/** Several writes to one repo in one commit. */
export async function applyWrites(pds: PdsSession, t: { space: SpaceRefString; repo: string; writes: Write[] }): Promise<unknown[]> {
  const writes = t.writes.map((w) => {
    if (w.op === 'delete') return { $type: 'com.atproto.space.applyWrites#delete', collection: w.collection, rkey: w.rkey };
    const base = { collection: w.collection, ...(w.op === 'update' || w.rkey ? { rkey: w.rkey } : {}), value: withType(w.collection, w.value) };
    return { $type: `com.atproto.space.applyWrites#${w.op}`, ...base };
  });
  const res = await xrpc<{ results?: unknown[] }>(pds.fetch, 'com.atproto.space.applyWrites', {
    body: { space: t.space, repo: t.repo, validate: VALIDATE, writes },
  });
  return res.results ?? [];
}

// The read calls are shared with the credential chain, which sends them to another member's PDS.
export function getRecordVia<T>(send: Send, t: RecordTarget & { rkey: string }, headers?: Record<string, string>): Promise<StoredRecord<T>> {
  return xrpc(send, 'com.atproto.space.getRecord', { params: { space: t.space, repo: t.repo, collection: t.collection, rkey: t.rkey }, headers });
}

export function listRecordsVia<T>(
  send: Send,
  t: { space: SpaceRefString; repo: string; collection?: string; limit?: number; cursor?: string; excludeValues?: boolean },
  headers?: Record<string, string>,
): Promise<RecordPage<T>> {
  return xrpc(send, 'com.atproto.space.listRecords', {
    params: { space: t.space, repo: t.repo, collection: t.collection, limit: t.limit, cursor: t.cursor, excludeValues: t.excludeValues },
    headers,
  });
}
