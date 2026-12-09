// In-memory PDS transport for handler tests. Never contacts a real account.
import type { PdsSession } from '../auth/spaces';
import type { SpaceReader } from '../records';
import { BlobNotFoundError, RecordNotFoundError, recordUri, spaceRef, type StoredRecord } from '../records';

export function fakePds() {
  const records = new Map<string, StoredRecord<any>>();
  const blobs = new Map<string, { bytes: Uint8Array; contentType: string }>();
  const calls: { did: string; method: string; body: any }[] = [];
  let serial = 0;
  const restore = async (did: string): Promise<PdsSession> => ({
    async fetch(path, init) {
      const u = new URL(path, 'https://test.invalid');
      const method = u.pathname.split('/').pop()!;
      if (method === 'com.atproto.repo.uploadBlob') {
        const cid = `blob-${++serial}`;
        const bytes = new Uint8Array(await new Response(init?.body).arrayBuffer());
        blobs.set(cid, { bytes, contentType: new Headers(init?.headers).get('content-type') ?? 'image/png' });
        return Response.json({ blob: { $type: 'blob', ref: { $link: cid }, mimeType: blobs.get(cid)!.contentType, size: bytes.length } });
      }
      const b = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(u.searchParams);
      calls.push({ did, method, body: b });
      if (method.endsWith('.createSpace')) return Response.json({ space: spaceRef(did, b.skey, b.spaceType) });
      if (method.endsWith('.getSpace')) return Response.json({ space: b.space });
      if (method.endsWith('.putMembers') || method.endsWith('.removeMembers') || method.endsWith('.deleteSpace')) return Response.json({});
      const store = (collection: string, rkey: string, value: any, create = false) => {
        const uri = recordUri(b.space, b.repo, collection, rkey);
        if (create && records.has(uri)) return Response.json({ error: 'RecordAlreadyExists' }, { status: 400 });
        records.set(uri, { uri, cid: `cid-${++serial}`, value });
        return Response.json(records.get(uri));
      };
      if (method.endsWith('.createRecord')) return store(b.collection, b.rkey ?? `key-${++serial}`, b.record, true);
      if (method.endsWith('.putRecord')) return store(b.collection, b.rkey, b.record);
      if (method.endsWith('.getRecord')) {
        const record = records.get(recordUri(b.space, b.repo, b.collection, b.rkey));
        return record ? Response.json(record) : Response.json({ error: 'RecordNotFound' }, { status: 400 });
      }
      if (method.endsWith('.deleteRecord')) { records.delete(recordUri(b.space, b.repo, b.collection, b.rkey)); return Response.json({}); }
      if (method.endsWith('.applyWrites')) {
        for (const w of b.writes) {
          if (w.$type.endsWith('#delete')) records.delete(recordUri(b.space, b.repo, w.collection, w.rkey));
          else store(w.collection, w.rkey ?? `key-${++serial}`, w.value);
        }
        return Response.json({ results: [] });
      }
      throw new Error(`Unhandled fake PDS call ${method}`);
    },
  });
  const spaceReader = async (_did: string): Promise<SpaceReader> => ({
    async readSpaceRecord(space, repo, collection, rkey) {
      const hit = records.get(recordUri(space, repo, collection, rkey));
      if (!hit) throw new RecordNotFoundError('missing', 'RecordNotFound', 400);
      return hit;
    },
    async readSpaceRecords(space, repo, opts = {}) {
      const prefix = `${space}/${repo}/`;
      return { records: [...records.values()].filter(r => r.uri.startsWith(prefix) && (!opts.collection || r.uri.startsWith(`${prefix}${opts.collection}/`))).map(r => ({ collection: r.uri.split('/').at(-2)!, rkey: r.uri.split('/').at(-1)!, cid: r.cid, value: r.value })) };
    },
    async readAllSpaceRecords<T>(space: string, repo: string, collection: string) { return (await (await spaceReader(_did)).readSpaceRecords<T>(space, repo, { collection })).records; },
    async readSpaceBlob(_space, _repo, cid) { const hit = blobs.get(cid); if (!hit) throw new BlobNotFoundError('missing', 'BlobNotFound', 400); return hit; },
    async listSpaceBlobs() { return [...blobs.keys()]; },
    forget() {},
  });
  return { restore, spaceReader, records, blobs, calls };
}
