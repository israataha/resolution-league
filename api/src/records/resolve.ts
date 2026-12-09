import type { ResolveHost } from './credential';

/**
 * Default DID -> host resolution for the credential chain: did:plc via a PLC directory, did:web via
 * its well-known document. Results are cached for `ttlMs`. Pass your own `ResolveHost` to the reader
 * to swap this out (tests do).
 */
export function createHostResolver(opts: { fetch?: typeof fetch; plcUrl?: string; ttlMs?: number } = {}): ResolveHost {
  const doFetch = opts.fetch ?? ((u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(10_000) }));
  const plc = (opts.plcUrl ?? 'https://plc.directory').replace(/\/+$/, '');
  const ttl = opts.ttlMs ?? 5 * 60_000;
  const docs = new Map<string, { at: number; doc: Promise<DidDoc> }>();

  type DidDoc = { service?: { id: string; type?: string; serviceEndpoint?: unknown }[] };

  async function resolveDoc(did: string): Promise<DidDoc> {
    let url: string;
    if (did.startsWith('did:plc:')) url = `${plc}/${did}`;
    else if (did.startsWith('did:web:')) url = `https://${decodeURIComponent(did.slice('did:web:'.length).split(':')[0]!)}/.well-known/did.json`;
    else throw new Error(`cannot resolve ${did}`);
    const res = await doFetch(url);
    if (!res.ok) throw new Error(`resolving ${did} failed (${res.status})`);
    return (await res.json()) as DidDoc;
  }

  const endpoint = (doc: DidDoc, id: string) => {
    const s = doc.service?.find((x) => x.id === id || x.id === `#${id.replace(/^#/, '')}`);
    return typeof s?.serviceEndpoint === 'string' ? s.serviceEndpoint : undefined;
  };

  return async (did, kind) => {
    const hit = docs.get(did);
    let doc = hit && Date.now() - hit.at < ttl ? hit.doc : undefined;
    if (!doc) {
      doc = resolveDoc(did);
      docs.set(did, { at: Date.now(), doc });
      doc.catch(() => docs.delete(did));
    }
    const d = await doc;
    const url = (kind === 'space_host' ? endpoint(d, '#atproto_space_host') : undefined) ?? endpoint(d, '#atproto_pds');
    if (!url) throw new Error(`${did} has no PDS in its DID document`);
    return url;
  };
}
