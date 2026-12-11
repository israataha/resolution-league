import { isValidDid, isValidHandle } from '@atproto/syntax';
import type { PublicGroup } from './contract';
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

type GroupProfile = Pick<PublicGroup, 'did' | 'handle' | 'displayName' | 'avatar'>;

async function publicProfiles(ids: string[], request: typeof fetch, signal: AbortSignal) {
  const profiles = new Map<string, GroupProfile>();
  await Promise.all(Array.from({ length: Math.ceil(ids.length / 25) }, async (_, batch) => {
    const group = ids.slice(batch * 25, (batch + 1) * 25);
    const url = new URL('https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles');
    for (const did of group) url.searchParams.append('actors', did);
    try {
      const response = await request(url, { redirect: 'error', signal });
      if (!response.ok) return;
      const data = await response.json() as { profiles?: GroupProfile[] };
      if (!Array.isArray(data.profiles)) return;
      for (const profile of data.profiles) {
        if (group.includes(profile.did) && isValidHandle(profile.handle)) profiles.set(profile.did, profile);
      }
    } catch {
      // Profile enrichment is optional. The Group Host remains authoritative.
    }
  }));
  return profiles;
}

function groupRpc(host: GroupHost, request: typeof fetch) {
  const signal = AbortSignal.timeout(8000);
  return (method: string, params: Record<string, string>) => {
    const url = new URL('/xrpc/' + method, host.origin);
    url.search = new URLSearchParams(params).toString();
    return request(url, { redirect: 'error', signal });
  };
}

async function verifyGroup(host: GroupHost, did: string, rpc: ReturnType<typeof groupRpc>): Promise<PublicGroup | undefined> {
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
}

function enrichGroup(group: PublicGroup, profile?: GroupProfile): PublicGroup {
  const displayName = typeof profile?.displayName === 'string' ? profile.displayName.trim().slice(0, 160) : '';
  const avatar = typeof profile?.avatar === 'string' && profile.avatar.startsWith('https://cdn.bsky.app/') ? profile.avatar : undefined;
  return { ...group, ...(displayName && { displayName }), ...(avatar && { avatar }) };
}

export async function getPublicGroup(host: GroupHost, did: string, request = fetch) {
  const group = await verifyGroup(host, did, groupRpc(host, request));
  if (!group) return;
  const profiles = await publicProfiles([did], request, AbortSignal.timeout(3000));
  return enrichGroup(group, profiles.get(did));
}

export async function searchPublicGroups(host: GroupHost, query: string, request = fetch): Promise<PublicGroup[]> {
  const rpc = groupRpc(host, request);
  const limit = query ? 12 : 6;
  const repoLimit = query ? 100 : limit;
  const hostedProfiles = async () => {
    const reply = await rpc('com.atproto.sync.listRepos', { limit: String(repoLimit) });
    if (!reply.ok) throw new Error('Group directory unavailable.');
    const { repos } = await reply.json() as { repos: { did: string; active?: boolean }[] };
    if (!Array.isArray(repos)) throw new Error('Invalid Group Host directory response.');
    const ids = [...new Set(repos.slice(0, repoLimit).filter(repo => repo.active !== false).map(repo => repo.did).filter(isValidDid))];
    return { ids, profiles: await publicProfiles(ids, request, AbortSignal.timeout(3000)) };
  };
  const actorMatches = async () => {
    const reply = await rpc('org.atgrp.internal.searchActors', { q: query, limit: String(limit) });
    if (!reply.ok) throw new Error('Group search unavailable.');
    const { actors } = await reply.json() as { actors: { did: string }[] };
    if (!Array.isArray(actors)) throw new Error('Invalid Group Host search response.');
    return actors.slice(0, limit).map(actor => actor.did).filter(isValidDid);
  };

  const [hosted, actors] = query ? await Promise.all([
    hostedProfiles().catch(() => ({ ids: [], profiles: new Map<string, GroupProfile>() })),
    actorMatches(),
  ]) : [await hostedProfiles(), []];
  const term = query.toLowerCase();
  const hostedMatches = query ? hosted.ids.filter(did => {
    const profile = hosted.profiles.get(did);
    return profile && (profile.handle.toLowerCase().startsWith(term) ||
      (typeof profile.displayName === 'string' && profile.displayName.toLowerCase().includes(term)));
  }) : hosted.ids;
  const ids = [...new Set([...hostedMatches, ...actors])].slice(0, limit);
  const matches = await Promise.all(ids.map(did => verifyGroup(host, did, rpc)));
  const groups = matches.filter(group => group !== undefined);
  const extraProfiles = await publicProfiles(groups.filter(group => !hosted.profiles.has(group.did)).map(group => group.did), request, AbortSignal.timeout(3000));
  return groups.map(group => enrichGroup(group, hosted.profiles.get(group.did) ?? extraProfiles.get(group.did)));
}
