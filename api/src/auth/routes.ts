import { Hono, type Context, type MiddlewareHandler } from 'hono';
import type * as C from '../contract';
import type { AtprotoAuth } from './atproto';
import { redirectAllowed } from './config';
import type { PersonalSpaces } from './spaces';
import { nonce, type Store } from './store';

export interface AppSession {
  did: string;
  createdAt: number;
}
interface PendingLogin {
  redirectUri: string;
}

/** App session tokens last 30 days (a trusted phone), then the person signs in again. */
export const SESSION_TTL = 30 * 86400_000;
export const PENDING_TTL = 10 * 60_000;

export interface AuthDeps {
  origin: string;
  /** Exact extra callback URIs configured by the operator (e.g. Expo Go or localhost web demo). */
  redirectUris?: string[];
  atproto: AtprotoAuth;
  sessions: Store<AppSession>;
  pending: Store<PendingLogin>;
  spaces: PersonalSpaces;
}

/** Hono environment for every authenticated route: `c.get('did')` is the signed-in person. */
export type AppEnv = { Variables: { did: string } };
type Env = AppEnv;

const fail = (c: Context, status: 400 | 401, error: C.ApiError['error'], message: string) => c.json<C.ApiError>({ error, message }, status);
const bearer = (c: Context) => {
  const h = c.req.header('authorization') ?? '';
  return h.startsWith('Bearer ') ? h.slice(7) : undefined;
};

/** Paths that work without a session token. */
const isPublic = (method: string, path: string) =>
  path === '/' ||
  path === '/health' ||
  path === '/oauth-client-metadata.json' ||
  path.startsWith('/oauth/') ||
  path.startsWith('/auth/') ||
  path.startsWith('/mock-images/') ||
  (method === 'GET' && /^\/invites\/[^/]+$/.test(path));

/** Rejects requests without a valid session token and records who is calling. */
export function requireSession(deps: Pick<AuthDeps, 'sessions'>): MiddlewareHandler<Env> {
  return async (c, next) => {
    if (c.req.method === 'OPTIONS' || isPublic(c.req.method, c.req.path)) return next();
    const token = bearer(c);
    const session = token ? await deps.sessions.get(token) : undefined;
    if (!session) return fail(c, 401, 'unauthorized', 'Sign in to continue');
    c.set('did', session.did);
    return next();
  };
}

export function authRoutes(deps: AuthDeps) {
  const { atproto, sessions, pending, spaces, origin } = deps;
  const app = new Hono<Env>();

  app.get('/health', (c) => c.body(null, 204));
  app.get('/oauth-client-metadata.json', (c) => c.json(atproto.clientMetadata as object));
  app.get('/oauth/jwks.json', (c) => (atproto.jwks ? c.json(atproto.jwks as object) : c.body(null, 404)));

  app.post('/auth/login', async (c) => {
    const b = await c.req.json<Partial<C.LoginRequest>>().catch(() => null);
    if (typeof b?.handle !== 'string' || !b.handle.trim() || typeof b.redirectUri !== 'string' || !b.redirectUri) return fail(c, 400, 'invalid_request', 'handle and redirectUri are required');
    if (!redirectAllowed(b.redirectUri, origin, deps.redirectUris)) return fail(c, 400, 'invalid_request', 'redirectUri is not allowed');
    const id = nonce();
    await pending.set(id, { redirectUri: b.redirectUri });
    try {
      const url = await atproto.authorize(b.handle.trim().replace(/^@/, ''), id);
      return c.json<C.LoginResponse>({ authorizeUrl: url.toString() });
    } catch (e) {
      await pending.del(id);
      return fail(c, 400, 'invalid_request', e instanceof Error ? e.message : 'Could not start sign-in');
    }
  });

  // Called by the person's OAuth server (in their browser), not by the app.
  app.get('/auth/callback', async (c) => {
    const params = new URL(c.req.url).searchParams;
    const id = await atproto.peekState(params);
    const login = id ? await pending.take(id) : undefined;
    if (!login) return c.json<C.ApiError>({ error: 'invalid_request', message: 'Sign-in expired. Start again.' }, 400);
    if (!redirectAllowed(login.redirectUri, origin, deps.redirectUris)) return fail(c, 400, 'invalid_request', 'redirectUri is no longer allowed');
    const back = (q: Record<string, string>) => {
      const url = new URL(login.redirectUri);
      for (const [k, v] of Object.entries(q)) url.searchParams.set(k, v);
      return c.redirect(url.toString(), 302);
    };
    if (params.get('error')) return back({ error: params.get('error') === 'access_denied' ? 'access_denied' : 'login_failed' });
    try {
      const { did } = await atproto.callback(params);
      const token = nonce();
      await sessions.set(token, { did, createdAt: Date.now() });
      // First sign-in also creates their private Space. Never block sign-in on it.
      await spaces.ensure(did).catch((e) => console.error('personal space setup failed', did, e));
      return back({ token });
    } catch (e) {
      console.error('oauth callback failed', e);
      return back({ error: 'login_failed' });
    }
  });

  app.post('/auth/logout', async (c) => {
    // Only this device's token ends. The stored PDS session is shared by the person's other
    // devices, so it is not revoked here.
    const token = bearer(c);
    if (token) await sessions.del(token);
    return c.body(null, 204);
  });

  app.get('/me', requireSession(deps), async (c) => c.json<C.MeResponse>(await atproto.actor(c.get('did'))));

  return app;
}
