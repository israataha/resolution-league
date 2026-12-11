// Cloudflare Worker entry.
// AUTH_MODE=mock (default): every route is the mock and any bearer token signs you in as the sample user.
// AUTH_MODE=atproto: real sessions, Space-backed writes, and D1-backed application routes.
import { JoseKey } from '@atproto/jwk-jose';
import type { Hono } from 'hono';
import { buildApp } from './app';
import { configuredGroupHost, discoveryScope, getPublicGroup, memberGroups, searchPublicGroups } from './group-directory';
import { createAtproto, SCOPE } from './auth/atproto';
import { appOrigin, authRedirectUris } from './auth/config';
import { PENDING_TTL, SESSION_TTL, type AppSession } from './auth/routes';
import { createPersonalSpaces } from './auth/spaces';
import { durableStores } from './auth/store';
import { fromD1 } from './db';
import mock from './mock/app';

export { OAuthState } from './do/oauth-state';

export interface Env {
  AUTH_MODE?: 'mock' | 'atproto';
  /** The API's public https origin (or http://127.0.0.1:<port> locally). It is the OAuth client's identity. */
  APP_ORIGIN: string;
  GROUP_HOST_ORIGIN?: string;
  GROUP_HOST_AUDIENCE?: string;
  /** Optional comma-separated exact demo/web callback URIs. Never an origin-wide allowlist. */
  AUTH_REDIRECT_URIS?: string;
  /** Private ES256 JWK (secret). Optional locally: without it the client is a public loopback client. */
  ATPROTO_SIGNING_JWK?: string;
  OAUTH_STATE: DurableObjectNamespace;
  /** The app database (D1). Only needed in AUTH_MODE=atproto. */
  DB: D1Database;
  /** Worker version metadata binding (wrangler `version_metadata`); reported by /health?detail=1. */
  CF_VERSION?: { id: string; tag?: string };
}

/** True for origins that are obviously not real: the CHANGE-ME placeholders in wrangler.jsonc and reserved TLDs. */
export function isPlaceholderOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return host.includes('change-me') || /\.(example|invalid|test|localhost)$/.test(host) || host === 'example.com';
  } catch {
    return false;
  }
}

let real: Promise<Hono> | undefined;

async function build(env: Env): Promise<Hono> {
  const origin = appOrigin(env.APP_ORIGIN);
  const key = env.ATPROTO_SIGNING_JWK ? await JoseKey.fromJWK(JSON.parse(env.ATPROTO_SIGNING_JWK)) : undefined;
  if (!key && origin.startsWith('https:')) throw new Error('ATPROTO_SIGNING_JWK is required on an https origin (run `npm run keygen`).');
  const stores = durableStores(env.OAUTH_STATE);
  const host = configuredGroupHost(env.GROUP_HOST_ORIGIN, env.GROUP_HOST_AUDIENCE);
  const atproto = createAtproto(origin, { key, stores, scope: host ? SCOPE + ' ' + discoveryScope(host) : SCOPE });
  return buildApp({
    origin,
    ...(host && { getPublicGroup: (did: string) => getPublicGroup(host, did), searchGroups: (q: string) => searchPublicGroups(host, q), listMemberGroups: async (did: string) => memberGroups(host, did, await atproto.restore(did)) }),
    redirectUris: authRedirectUris(env.AUTH_REDIRECT_URIS),
    atproto,
    sessions: stores<AppSession>('sessions', SESSION_TTL),
    pending: stores<{ redirectUri: string }>('pending', PENDING_TTL),
    spaces: createPersonalSpaces((did) => atproto.restore(did)),
    db: fromD1(env.DB),
    now: () => Date.now(),
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const mode = env.AUTH_MODE === 'atproto' ? 'atproto' : 'mock';
    // Fail loudly rather than publish OAuth metadata for a placeholder origin. Applies to every route, /health included.
    if (mode === 'atproto' && isPlaceholderOrigin(env.APP_ORIGIN)) {
      return Response.json({ error: 'misconfigured', message: 'APP_ORIGIN is still a placeholder. Set the real https origin in wrangler.jsonc.' }, { status: 503 });
    }
    // /health stays 204 for plain probes. ?detail=1 reports mode and version (never secrets).
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      if (url.searchParams.get('detail') === '1') return Response.json({ status: 'ok', mode, version: env.CF_VERSION?.id ?? 'dev' });
      return new Response(null, { status: 204 });
    }
    if (env.AUTH_MODE !== 'atproto') return mock.fetch(request, env, ctx);
    real ??= build(env).catch((e) => {
      real = undefined; // retry on the next request instead of caching a failure
      throw e;
    });
    return (await real).fetch(request, env, ctx);
  },
};
