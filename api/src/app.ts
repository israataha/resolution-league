// Builds the real app from its dependencies. Used by the Worker (src/index.ts) and by tests (src/testing/app.ts).
import { Hono } from 'hono';
import { authRoutes, requireSession, type AppEnv, type AuthDeps } from './auth/routes';
import type { PublicGroup } from './contract';
import type { Db } from './db';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { errorResponse } from './routes/common';
import type { SpaceReader } from './records';
import { routes } from './routes';

/** Everything a route handler can use. Handlers take this; they never reach for globals or env. */
export interface AppDeps extends AuthDeps {
  /** The app database (D1 in the Worker, node:sqlite in tests). */
  db: Db;
  /** The clock, in epoch ms. Tests pass a fixed one. */
  now(): number;
  searchGroups?(query: string): Promise<PublicGroup[]>;
  listMemberGroups?(did: string): Promise<{ did: string; handle: string; name: string }[]>;
  /** Injectable authenticated reader for cross-PDS reads. */
  spaceReader?(did: string): Promise<SpaceReader>;
}

export type { AppEnv };

export function buildApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.use('*', cors());
  app.onError(errorResponse);
  app.use('*', requireSession(deps));
  app.use('*', bodyLimit({ maxSize: 22 * 1024 * 1024, onError: c => c.json({ error: 'invalid_request', message: 'Request exceeds the 22 MB upload limit.' }, 413) }));
  app.route('/', authRoutes(deps)); // real /auth/*, /me, OAuth metadata
  app.get('/groups/search', async c => {
    const q = c.req.query('q')?.trim() ?? '';
    if (q.length === 1 || q.length > 256) return c.json({ error: 'invalid_request', message: 'Enter 2 to 256 characters.' }, 400);
    try {
      if (!deps.searchGroups) throw new Error('Missing group host.');
      return c.json(await deps.searchGroups(q));
    } catch {
      return c.json({ error: 'group_directory_unavailable', message: 'Group search is temporarily unavailable.' }, 503);
    }
  });
  app.get('/me/groups', requireSession(deps), async c => {
    c.header('Cache-Control', 'private, no-store');
    if (!deps.listMemberGroups) return c.json({ groups: [], configured: false });
    try {
      return c.json({ groups: await deps.listMemberGroups(c.get('did')), configured: true });
    } catch {
      return c.json({ error: 'group_directory_unavailable', message: 'Could not verify your groups.' }, 503);
    }
  });
  for (const router of routes(deps)) app.route('/', router); // real handlers, replacing the mock route by route
  app.notFound(c => c.json({ error: 'not_found', message: 'Route not found.' }, 404));
  return app;
}
