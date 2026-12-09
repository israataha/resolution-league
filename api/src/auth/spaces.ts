import { SpaceRef } from '@atproto/syntax';

/**
 * Space types and the private collections, per the published lexicons
 * (com.atproto.space.createSpace / getSpace, com.atproto.personalspace.policy).
 */
export const PERSONAL_SPACE_TYPE = 'com.resolutionleague.personal';
export const PERSONAL_SPACE_KEY = 'self';
/** Records that live only in a person's private Space: private goals, monthly/quarterly check-ins, copies of awards. */
export const PERSONAL_COLLECTIONS = ['com.resolutionleague.goal', 'com.resolutionleague.checkin', 'com.resolutionleague.award'] as const;

/**
 * OAuth scope for the personal Space: create it, and read and write the collections above.
 * `authority=self` means a Space the signed-in person owns.
 */
export const PERSONAL_SPACE_SCOPE =
  `space:${PERSONAL_SPACE_TYPE}?authority=self&skey=${PERSONAL_SPACE_KEY}&manage=create` +
  ['read', 'create', 'update', 'delete'].map((a) => `&action=${a}`).join('') +
  PERSONAL_COLLECTIONS.map((c) => `&collection=${c}`).join('');

/** A person's private Space, created on their first sign-in. */
export interface PersonalSpaces {
  /** Find the person's private Space, or create it. Safe to call on every sign-in; never throws for "already exists". */
  ensure(did: string): Promise<void>;
}

/** An authenticated (OAuth + DPoP) connection to the person's PDS. */
export interface PdsSession {
  /** Fetch a path like `/xrpc/...` on the person's PDS as them. */
  fetch(path: string, init?: RequestInit): Promise<Response>;
}

/** Errors that mean "this sign-in did not grant Space access" (older sign-ins, or a PDS that drops the scope). */
const SCOPE_ERRORS = new Set(['ScopeMissingError', 'InsufficientScope']);
const errorName = async (res: Response) => ((await res.json().catch(() => null)) as { error?: string } | null)?.error;

export function createPersonalSpaces(restore: (did: string) => Promise<PdsSession>): PersonalSpaces {
  return {
    async ensure(did) {
      const pds = await restore(did);

      const space = SpaceRef.for(`at:space/${did}/${PERSONAL_SPACE_TYPE}/${PERSONAL_SPACE_KEY}`).toString();
      const found = await pds.fetch(`/xrpc/com.atproto.space.getSpace?space=${encodeURIComponent(space)}`);
      if (found.ok) return;
      // The PDS rewrites the scope it grants (it drops default actions), so we can't compare scope
      // strings. Ask, and treat a scope refusal as "no Space access for this sign-in": skip quietly.
      const why = await errorName(found);
      if (why && SCOPE_ERRORS.has(why)) return;
      if (why !== 'SpaceNotFound') throw new Error(`getSpace failed (${found.status})`);

      const created = await pds.fetch('/xrpc/com.atproto.space.createSpace', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          spaceType: PERSONAL_SPACE_TYPE,
          skey: PERSONAL_SPACE_KEY,
          policy: { $type: 'com.atproto.personalspace.policy' },
        }),
      });
      if (created.ok) return;
      const createErr = await errorName(created);
      // A second device signing in at the same moment can win the race.
      if (createErr === 'SpaceAlreadyExists' || (createErr && SCOPE_ERRORS.has(createErr))) return;
      throw new Error(`createSpace failed (${created.status})`);
    },
  };
}
