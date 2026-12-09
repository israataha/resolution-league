import { createSafeFetch } from '@atproto-labs/fetch-node';
import type { JoseKey } from '@atproto/jwk-jose';
import { NodeOAuthClient } from '@atproto/oauth-client-node';
import { isValidDid, isValidHandle } from '@atproto/syntax';
import type { Actor } from '../contract';
import { PERSONAL_SPACE_SCOPE, type PdsSession } from './spaces';
import { memoryStores, type StoreFactory } from './store';

/** What the routes need from atproto. The real one is below; tests pass a fake. */
export interface AtprotoAuth {
  clientMetadata: unknown;
  jwks?: unknown;
  /** Starts sign-in; returns the URL to open in a browser. `state` comes back from `callback`. */
  authorize(actor: string, state: string): Promise<URL>;
  /** The state passed to `authorize`, if this callback belongs to a live sign-in. Does not consume it. */
  peekState(params: URLSearchParams): Promise<string | undefined>;
  /** Exchanges the code. Throws if the person denied or the flow is invalid. */
  callback(params: URLSearchParams): Promise<{ did: string; state: string }>;
  /** The person's stored PDS session, to act as them (refreshes tokens as needed). */
  restore(did: string): Promise<PdsSession>;
  /** Handle, display name and avatar for a DID. */
  actor(did: string): Promise<Actor>;
}

/**
 * Identity, plus the private Space. Add `repo:` and league-Space scopes here as each
 * feature lands; people then sign in again to approve them.
 */
export const SCOPE = ['atproto', PERSONAL_SPACE_SCOPE].join(' ');

const oauthFetch = createSafeFetch({ allowImplicitRedirect: true, timeout: 12000, responseMaxSize: 64 * 1024 });

export function createAtproto(
  origin: string,
  { key, stores = memoryStores }: { key?: JoseKey; stores?: StoreFactory } = {},
): AtprotoAuth {
  const callbackUrl = origin + '/auth/callback';
  const local = origin.startsWith('http:');
  const clientMetadata = {
    client_id: local
      ? 'http://localhost?' + new URLSearchParams({ redirect_uri: callbackUrl, scope: SCOPE })
      : origin + '/oauth-client-metadata.json',
    ...(local ? {} : { client_name: 'Resolution League', client_uri: origin }),
    redirect_uris: [callbackUrl] as [string],
    application_type: local ? ('native' as const) : ('web' as const),
    grant_types: ['authorization_code', 'refresh_token'] as ['authorization_code', 'refresh_token'],
    response_types: ['code'] as ['code'],
    ...(key
      ? { token_endpoint_auth_method: 'private_key_jwt' as const, token_endpoint_auth_signing_alg: 'ES256', jwks_uri: origin + '/oauth/jwks.json' }
      : { token_endpoint_auth_method: 'none' as const }),
    dpop_bound_access_tokens: true,
    scope: SCOPE,
  };

  const state = stores<any>('pds-state', 10 * 60_000);
  const sessions = stores<any>('pds-sessions', 100 * 86400_000);
  const locks = new Map<string, Promise<unknown>>();
  const oauth = new NodeOAuthClient({
    clientMetadata,
    ...(key && { keyset: [key] }),
    fetch: oauthFetch,
    stateStore: state,
    sessionStore: sessions,
    // One refresh at a time per session (this process is the only writer).
    async requestLock(name, fn) {
      const next = (locks.get(name) ?? Promise.resolve()).catch(() => {}).then(fn);
      locks.set(name, next);
      try {
        return await next;
      } finally {
        if (locks.get(name) === next) locks.delete(name);
      }
    },
  });

  return {
    clientMetadata: oauth.clientMetadata,
    ...(key && { jwks: oauth.jwks }),
    authorize(actor, appState) {
      if (!isValidDid(actor) && !isValidHandle(actor.toLowerCase())) throw new Error('Enter an AT Protocol handle or DID.');
      return oauth.authorize(actor, { scope: SCOPE, state: appState, signal: AbortSignal.timeout(15000) });
    },
    async peekState(params) {
      const id = params.get('state');
      const saved = id ? await state.get(id) : undefined;
      return saved?.appState;
    },
    async callback(params) {
      const { session, state: appState } = await oauth.callback(params);
      return { did: session.did, state: appState ?? '' };
    },
    async restore(did) {
      const session = await oauth.restore(did);
      const info = await session.getTokenInfo();
      return { scope: info.scope, fetch: (path, init) => session.fetchHandler(path, init) };
    },
    async actor(did) {
      try {
        const res = await oauthFetch(new URL('https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=' + encodeURIComponent(did)), {
          signal: AbortSignal.timeout(2500),
        });
        const p = (await res.json()) as { did?: string; handle?: string; displayName?: string; avatar?: string };
        if (res.ok && p.did === did && p.handle) {
          const avatar = p.avatar && URL.canParse(p.avatar) && new URL(p.avatar).origin === 'https://cdn.bsky.app' ? p.avatar : undefined;
          return { did, handle: p.handle, displayName: p.displayName?.trim() || undefined, avatar };
        }
      } catch {
        // Accounts without a Bluesky profile still sign in.
      }
      return { did, handle: did };
    },
  };
}
