// Cloudflare Worker entry.
// AUTH_MODE=mock (default): every route is the mock and any bearer token signs you in as the sample user.
// AUTH_MODE=atproto: real sign-in and sessions; every other route is still the mock until replaced.
import { JoseKey } from '@atproto/jwk-jose';
import { Hono } from 'hono';
import { createAtproto } from './auth/atproto';
import { appOrigin } from './auth/config';
import { authRoutes, requireSession, PENDING_TTL, SESSION_TTL, type AppSession } from './auth/routes';
import { createPersonalSpaces } from './auth/spaces';
import { durableStores } from './auth/store';
import mock from './mock/app';

export { OAuthState } from './do/oauth-state';

export interface Env {
  AUTH_MODE?: 'mock' | 'atproto';
  /** The API's public https origin (or http://127.0.0.1:<port> locally). It is the OAuth client's identity. */
  APP_ORIGIN: string;
  /** Private ES256 JWK (secret). Optional locally: without it the client is a public loopback client. */
  ATPROTO_SIGNING_JWK?: string;
  OAUTH_STATE: DurableObjectNamespace;
}

let real: Promise<Hono> | undefined;

async function build(env: Env): Promise<Hono> {
  const origin = appOrigin(env.APP_ORIGIN);
  const key = env.ATPROTO_SIGNING_JWK ? await JoseKey.fromJWK(JSON.parse(env.ATPROTO_SIGNING_JWK)) : undefined;
  if (!key && origin.startsWith('https:')) throw new Error('ATPROTO_SIGNING_JWK is required on an https origin (run `npm run keygen`).');
  const stores = durableStores(env.OAUTH_STATE);
  const atproto = createAtproto(origin, { key, stores });
  const deps = {
    origin,
    atproto,
    sessions: stores<AppSession>('sessions', SESSION_TTL),
    pending: stores<{ redirectUri: string }>('pending', PENDING_TTL),
    spaces: createPersonalSpaces((did) => atproto.restore(did)),
  };
  const app = new Hono();
  app.use('*', requireSession(deps));
  app.route('/', authRoutes(deps)); // real /auth/*, /me, OAuth metadata
  app.route('/', mock); // everything else, still mock data (cors included)
  return app;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    if (env.AUTH_MODE !== 'atproto') return mock.fetch(request, env, ctx);
    real ??= build(env).catch((e) => {
      real = undefined; // retry on the next request instead of caching a failure
      throw e;
    });
    return (await real).fetch(request, env, ctx);
  },
};
