// Node entry for the real API. Runs locally (`npm run dev:node`) and inside the Cloudflare
// container (see Dockerfile). Real sign-in and sessions come first; every other route is still
// served by the mock until its handler is replaced.
import { serve } from '@hono/node-server';
import { JoseKey } from '@atproto/jwk-jose';
import { Hono } from 'hono';
import { createAtproto } from './auth/atproto';
import { appOrigin } from './auth/config';
import { authRoutes, requireSession, PENDING_TTL, SESSION_TTL, type AppSession } from './auth/routes';
import { createPersonalSpaces } from './auth/spaces';
import { cloudStores, memoryStores } from './auth/store';
import mock from './mock/app';

const origin = appOrigin(process.env.APP_ORIGIN);
const port = Number(process.env.PORT || new URL(origin).port || 8787);
const cloud = process.env.RESOLUTION_LEAGUE_CLOUDFLARE === '1';
const stores = cloud ? cloudStores : memoryStores;
const key = process.env.ATPROTO_SIGNING_JWK ? await JoseKey.fromJWK(JSON.parse(process.env.ATPROTO_SIGNING_JWK)) : undefined;
if (cloud && !key) throw new Error('ATPROTO_SIGNING_JWK is required in the cloud (run `npm run keygen`).');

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

serve({ fetch: app.fetch, port, hostname: cloud ? '0.0.0.0' : '127.0.0.1' }, () => console.log(`Resolution League API at ${origin}`));
