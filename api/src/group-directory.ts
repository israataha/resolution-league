import { isValidDid, isValidHandle } from '@atproto/syntax';
import type { PdsSession } from './auth/spaces';

const method = 'org.atgrp.internal.getActorGroups';

export interface GroupHost {
  origin: string;
  audience: string;
}

export function configuredGroupHost(origin?: string, audience?: string): GroupHost | undefined {
  if (!origin && !audience) return undefined;
  if (!origin || !audience || new URL(origin).origin !== origin || !origin.startsWith('https://') ||
      !/^did:[^#]+(#atproto_group|#atgrp)?$/.test(audience) || !isValidDid(audience.split('#')[0])) {
    throw new Error('Configure the verified Group Host HTTPS origin and service DID together.');
  }
  return { origin, audience };
}

export function discoveryScope(host: GroupHost) {
  return `rpc:${method}?${new URLSearchParams({ aud: host.audience })}`;
}

// The verified host is operator configuration. The caller's DID comes from the app session.
export async function memberGroups(host: GroupHost, did: string, pds: PdsSession, request = fetch) {
  const groups = new Map<string, { did: string; handle: string; name: string }>();
  const cursors = new Set<string>();
  let cursor = '';
  do {
    const query = new URLSearchParams({ aud: host.audience, lxm: method });
    const proof = await pds.fetch('/xrpc/com.atproto.server.getServiceAuth?' + query, { redirect: 'error' });
    if (!proof.ok) throw new Error('Group Host service authorization failed.');
    const { token } = await proof.json() as { token?: string };
    if (typeof token !== 'string' || !token) throw new Error('Missing Group Host service credential.');
    const url = new URL('/xrpc/' + method, host.origin);
    url.search = new URLSearchParams({ actor: did, limit: '100', ...(cursor && { cursor }) }).toString();
    const response = await request(url, { headers: { authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Group Host membership discovery unavailable.');
    const page = await response.json() as { groups: { did: string; handle: string; displayName?: string }[]; cursor?: string };
    if (!Array.isArray(page.groups)) throw new Error('Invalid Group Host response.');
    for (const group of page.groups) {
      if (!isValidDid(group.did) || typeof group.handle !== 'string') throw new Error('Invalid Group Host group.');
      groups.set(group.did, { did: group.did, handle: group.handle, name: group.displayName || group.handle });
    }
    cursor = page.cursor ?? '';
    if (typeof cursor !== 'string' || (cursor && (cursors.has(cursor) || cursors.size >= 100))) throw new Error('Invalid Group Host pagination.');
    cursors.add(cursor);
  } while (cursor);
  return [...groups.values()];
}

export async function searchPublicGroups(host: GroupHost, query: string, request = fetch) {
  const signal = AbortSignal.timeout(8000);
  const rpc = (method: string, params: Record<string, string>) => {
    const url = new URL('/xrpc/' + method, host.origin);
    url.search = new URLSearchParams(params).toString();
    return request(url, { redirect: 'error', signal });
  };
  const limit = query ? 12 : 6;
  const response = query
    ? await rpc('org.atgrp.internal.searchActors', { q: query, limit: String(limit) })
    : await rpc('com.atproto.sync.listRepos', { limit: String(limit) });
  if (!response.ok) throw new Error('Group directory unavailable.');
  const { actors, repos } = await response.json() as {
    actors?: { did: string }[];
    repos?: { did: string; active?: boolean }[];
  };
  const candidates = query ? actors : repos?.filter(repo => repo.active !== false);
  if (!Array.isArray(candidates)) throw new Error('Invalid Group Host directory response.');
  const ids = [...new Set(candidates.slice(0, limit).map(candidate => candidate.did).filter(isValidDid))];
  const matches = await Promise.all(ids.map(async did => {
    const reply = await rpc('org.atgrp.internal.getGroup', { group: did });
    const body = await reply.json() as { error?: string; group?: { did: string; handle: string; deactivated?: boolean } };
    if (!reply.ok) {
      if (reply.status < 500 && ['GroupNotFound', 'RepoDeactivated'].includes(body.error ?? '')) return;
      throw new Error('Could not verify group.');
    }
    const group = body.group;
    if (group?.did === did && isValidHandle(group.handle) && !group.deactivated) {
      return { did, handle: group.handle, url: new URL('/g/' + group.handle, host.origin).href };
    }
  }));
  return matches.filter(group => group !== undefined);
}
