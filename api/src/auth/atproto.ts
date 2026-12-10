import { createHandleResolver } from '@atproto-labs/handle-resolver';
import { JoseKey } from '@atproto/jwk-jose';
import { OAuthClient } from '@atproto/oauth-client';
import { isValidDid, isValidHandle } from '@atproto/syntax';
import type { Actor } from '../contract';
import { LEAGUE_SCOPE } from '../records/scopes';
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
 * Identity, the private Space, and league Spaces (create/administer your own, read and write in ones you belong to, proof photos). Add `repo:` and league-Space scopes here as each
 * feature lands; people then sign in again to approve them.
 */
export const SCOPE = ['atproto', PERSONAL_SPACE_SCOPE, LEAGUE_SCOPE].join(' ');

/** Plain fetch with a 12 s timeout. Workers cannot reach private addresses, so no SSRF helper is needed here. */
const oauthFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000) });

/** The OAuth client stores a DPoP key object; the stores hold its JWK (JSON) instead. */
function toDpopKeyStore(store: { get(k: string): any; set(k: string, v: any): any; del(k: string): any }): any {
  return {
    async set(sub: string, { dpopKey, ...data }: any) {
      if (!dpopKey.privateJwk) throw new Error('Private DPoP JWK is missing.');
      await store.set(sub, { ...data, dpopJwk: dpopKey.privateJwk });
    },
    async get(sub: string) {
      const saved = await store.get(sub);
      if (!saved) return undefined;
      const { dpopJwk, ...data } = saved;
      return { ...data, dpopKey: await JoseKey.fromJWK(dpopJwk) };
    },
    del: (sub: string) => store.del(sub),
  };
}

const sha = (name: string) => ({ sha256: 'SHA-256', sha384: 'SHA-384', sha512: 'SHA-512' })[name] ?? name;

export function createAtproto(
  origin: string,
  { key, stores = memoryStores, scope = SCOPE }: { key?: JoseKey; stores?: StoreFactory; scope?: string } = {},
): AtprotoAuth {
  const callbackUrl = origin + '/auth/callback';
  const local = origin.startsWith('http:');
  const clientMetadata = {
    client_id: local
      ? 'http://localhost?' + new URLSearchParams({ redirect_uri: callbackUrl, scope })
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
    scope,
  };

  const state = stores<any>('pds-state', 10 * 60_000);
  const sessions = stores<any>('pds-sessions', 100 * 86400_000);
  const locks = new Map<string, Promise<unknown>>();
  const oauth = new OAuthClient({
    clientMetadata,
    ...(key && { keyset: [key] }),
    fetch: oauthFetch,
    responseMode: 'query',
    // Resolves handles through the public AppView. Swap for DNS-over-HTTPS + well-known if we stop trusting it.
    handleResolver: createHandleResolver({ handleResolver: 'https://public.api.bsky.app', fetch: oauthFetch }),
    stateStore: toDpopKeyStore(state),
    sessionStore: toDpopKeyStore(sessions),
    runtimeImplementation: {
      createKey: (algs: string[]) => JoseKey.generate(algs),
      getRandomValues: (n: number) => crypto.getRandomValues(new Uint8Array(n)),
      digest: async (bytes: Uint8Array, alg: { name: string }) => new Uint8Array(await crypto.subtle.digest(sha(alg.name), bytes as BufferSource)),
      // One refresh at a time per session within this isolate.
      // TODO: a Durable Object lock, so two isolates cannot refresh the same session at once (a double refresh can revoke it).
      requestLock: async (name: string, fn: () => any) => {
        const next = (locks.get(name) ?? Promise.resolve()).catch(() => {}).then(fn);
        locks.set(name, next);
        try {
          return await next;
        } finally {
          if (locks.get(name) === next) locks.delete(name);
        }
      },
    },
  });

  return {
    clientMetadata: oauth.clientMetadata,
    ...(key && { jwks: oauth.jwks }),
    authorize(actor, appState) {
      if (!isValidDid(actor) && !isValidHandle(actor.toLowerCase())) throw new Error('Enter an AT Protocol handle or DID.');
      return oauth.authorize(actor, { scope, state: appState, signal: AbortSignal.timeout(15000) });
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
      return { fetch: (path, init) => session.fetchHandler(path, init) };
    },
    async actor(did) {
      try {
        const res = await oauthFetch(new URL('https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=' + encodeURIComponent(did)), {
          signal: AbortSignal.timeout(2500),
        });
        const p = (await res.json()) as { did?: string; handle?: string; displayName?: string; avatar?: string; description?: string; pronouns?: string };
        if (res.ok && p.did === did && p.handle) {
          const avatar = p.avatar && URL.canParse(p.avatar) && new URL(p.avatar).origin === 'https://cdn.bsky.app' ? p.avatar : undefined;
          return {
            did,
            handle: p.handle,
            displayName: p.displayName?.trim() || undefined,
            avatar,
            description: p.description?.trim() || undefined,
            pronouns: p.pronouns?.trim() || undefined,
          };
        }
      } catch {
        // Accounts without a Bluesky profile still sign in.
      }
      return { did, handle: did };
    },
  };
}
