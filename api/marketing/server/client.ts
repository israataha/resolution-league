import { OAuthClient, type InternalStateData } from '@atproto/oauth-client';
import { JoseKey } from '@atproto/jwk-jose';
import { createHandleResolver } from '@atproto-labs/handle-resolver';

export const origin = 'https://resolution-league-marketing.pages.dev';
export const metadata = {
  client_id: origin + '/waitlist/client-metadata.json',
  client_name: 'Resolution League Early Access',
  client_uri: origin,
  redirect_uris: [origin + '/waitlist/callback'] as [string],
  scope: 'atproto',
  response_types: ['code'] as ['code'],
  grant_types: ['authorization_code'] as ['authorization_code'],
  application_type: 'web' as const,
  token_endpoint_auth_method: 'none' as const,
  dpop_bound_access_tokens: true,
};

export function client(db: D1Database, browser: string) {
  const boundedFetch: typeof fetch = (input, init) => fetch(input, {
    ...init, signal: AbortSignal.any([AbortSignal.timeout(12000), ...(init?.signal ? [init.signal] : [])]),
  });
  const handles = createHandleResolver({ handleResolver: 'https://public.api.bsky.app', fetch: boundedFetch });
  const oauth = new OAuthClient({
    clientMetadata: metadata, responseMode: 'query', fetch: boundedFetch, handleResolver: handles,
    stateStore: {
      async set(state: string, { dpopKey, ...data }: InternalStateData) {
        if (!dpopKey.privateJwk) throw new Error('Missing proof key');
        await db.batch([
          db.prepare('DELETE FROM pending_login WHERE expires <= ?').bind(Date.now()),
          db.prepare('INSERT INTO pending_login VALUES (?, ?, ?, ?)').bind(state, browser,
            JSON.stringify({ ...data, jwk: dpopKey.privateJwk }), Date.now() + 600000),
        ]);
      },
      async get(state: string) {
        const row = await db.prepare('DELETE FROM pending_login WHERE state = ? AND browser = ? AND expires > ? RETURNING payload')
          .bind(state, browser, Date.now()).first<{payload: string}>();
        if (!row) return;
        const { jwk, ...data } = JSON.parse(row.payload);
        return { ...data, dpopKey: await JoseKey.fromJWK(jwk) };
      },
      async del() { /* get consumes the matching pending login atomically. */ },
    },
    // This client only verifies identity. Discard tokens at the end of the exchange.
    sessionStore: { async get() { return undefined; }, async set() {}, async del() {} },
    runtimeImplementation: {
      createKey: algs => JoseKey.generate(algs),
      getRandomValues: n => crypto.getRandomValues(new Uint8Array(n)),
      digest: async (bytes, alg) => new Uint8Array(await crypto.subtle.digest(
        { sha256: 'SHA-256', sha384: 'SHA-384', sha512: 'SHA-512' }[alg.name], bytes)),
      requestLock: async (_name, fn) => fn(),
    },
  });
  return {
    async authorize(handle: string) {
      const expectedDid = await handles.resolve(handle).catch(() => { throw new Error('handle_resolution_failed'); });
      if (!expectedDid) throw new Error('unknown_handle');
      return oauth.authorize(handle, { scope: 'atproto', state: expectedDid, signal: AbortSignal.timeout(15000) });
    },
    async verify(params: URLSearchParams) {
      const {session, state} = await oauth.callback(params);
      if (session.did !== state) throw new Error('Account mismatch');
      return session.did;
    },
  };
}
