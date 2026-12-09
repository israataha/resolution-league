import { SpaceRef } from '@atproto/syntax';
import type { PdsSession } from '../auth/spaces';
import { LEAGUE_SPACE_TYPE, type MemberAccess, type SpaceRefString } from './types';
import { xrpc } from './xrpc';

/**
 * Space and member management, acting as the Space authority (the league creator).
 * Built from com.atproto.space.{createSpace,getSpace,deleteSpace} and
 * com.atproto.memberspace.{policy,putMembers,removeMembers,listMembers}.
 */

export function spaceRef(authorityDid: string, skey: string, spaceType: string = LEAGUE_SPACE_TYPE): SpaceRefString {
  return SpaceRef.for(`at:space/${authorityDid}/${spaceType}/${skey}`).toString();
}

/** The league id the API hands out is the Space's key. */
export function leagueIdOf(space: SpaceRefString): string {
  return SpaceRef.parse(space).skey;
}

export function authorityOf(space: SpaceRefString): string {
  return SpaceRef.parse(space).spaceDid;
}

const KEY_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
/** A short random key for a new league Space (valid record key, opaque). */
export function newSpaceKey(length = 12): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => KEY_ALPHABET[b % 32]).join('');
}

export interface LeaguePolicyOptions {
  /** Anyone may read the Space. Off for leagues: the API decides what the public sees. */
  publicRead?: boolean;
  publicWrite?: boolean;
  /** OAuth client ids allowed to read the Space. */
  allowedApps?: string[];
  publishPolicy?: boolean;
  publishMembers?: boolean;
}

export function memberPolicy(o: LeaguePolicyOptions = {}) {
  return {
    $type: 'com.atproto.memberspace.policy',
    publicRead: o.publicRead ?? false,
    publicWrite: o.publicWrite ?? false,
    ...(o.allowedApps ? { allowedApps: o.allowedApps } : {}),
    publishPolicy: o.publishPolicy ?? false,
    publishMembers: o.publishMembers ?? false,
  };
}

/**
 * Create a league Space owned by `authorityDid` (the signed-in person): a memberspace
 * with the member list as its access policy. Throws SpaceAlreadyExistsError if `skey` is taken.
 */
export async function createLeagueSpace(
  pds: PdsSession,
  authorityDid: string,
  opts: { skey?: string; policy?: LeaguePolicyOptions } = {},
): Promise<{ space: SpaceRefString; id: string }> {
  const skey = opts.skey ?? newSpaceKey();
  const res = await xrpc<{ space: string }>(pds.fetch, 'com.atproto.space.createSpace', {
    body: { spaceType: LEAGUE_SPACE_TYPE, skey, policy: memberPolicy(opts.policy) },
  });
  // The PDS answers with the canonical ref; fall back to ours if it ever omits it.
  const space = res.space ?? spaceRef(authorityDid, skey);
  return { space, id: leagueIdOf(space) };
}

export async function getSpace(pds: PdsSession, space: SpaceRefString): Promise<{ space: string; policy: { $type?: string } & Record<string, unknown> }> {
  return xrpc(pds.fetch, 'com.atproto.space.getSpace', { params: { space } });
}

/** Authority only. Deletes the Space and every member's records in it. */
export async function deleteSpace(pds: PdsSession, space: SpaceRefString): Promise<void> {
  await xrpc(pds.fetch, 'com.atproto.space.deleteSpace', { body: { space } });
}

/** Add members, or change their access. At most 100 per call; larger lists are split. */
export async function addMembers(pds: PdsSession, space: SpaceRefString, members: MemberAccess[]): Promise<void> {
  for (let i = 0; i < members.length; i += 100) {
    await xrpc(pds.fetch, 'com.atproto.memberspace.putMembers', { body: { space, members: members.slice(i, i + 100) } });
  }
}

/** Members join with read and write by default: they check in to their own repo inside the Space. */
export function addMember(pds: PdsSession, space: SpaceRefString, did: string, access: { read?: boolean; write?: boolean } = {}): Promise<void> {
  return addMembers(pds, space, [{ did, read: access.read ?? true, write: access.write ?? true }]);
}

/** Remove members. DIDs that are not members are ignored by the PDS. */
export async function removeMembers(pds: PdsSession, space: SpaceRefString, dids: string[]): Promise<void> {
  for (let i = 0; i < dids.length; i += 100) {
    await xrpc(pds.fetch, 'com.atproto.memberspace.removeMembers', { body: { space, dids: dids.slice(i, i + 100) } });
  }
}

export function removeMember(pds: PdsSession, space: SpaceRefString, did: string): Promise<void> {
  return removeMembers(pds, space, [did]);
}

/** All members (follows cursors). Authority only. */
export async function listMembers(pds: PdsSession, space: SpaceRefString): Promise<MemberAccess[]> {
  const out: MemberAccess[] = [];
  let cursor: string | undefined;
  do {
    const page = await xrpc<{ members: MemberAccess[]; cursor?: string }>(pds.fetch, 'com.atproto.memberspace.listMembers', {
      params: { space, limit: 1000, cursor },
    });
    out.push(...page.members);
    cursor = page.members.length ? page.cursor : undefined;
  } while (cursor);
  return out;
}

/** Spaces this account is the authority of, or writes in. Filter by authority with `spaceDid`. */
export async function listSpaces(pds: PdsSession, filter: { spaceDid?: string; spaceType?: string } = {}): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await xrpc<{ spaces: { space: string }[]; cursor?: string }>(pds.fetch, 'com.atproto.space.listSpaces', {
      params: { ...filter, limit: 100, cursor },
    });
    out.push(...page.spaces.map((s) => s.space));
    cursor = page.spaces.length ? page.cursor : undefined;
  } while (cursor);
  return out;
}
