// Builds the real app from its dependencies. Used by the Worker (src/index.ts) and by tests (src/testing/app.ts).
import { Hono } from 'hono';
import { authRoutes, requireSession, type AppEnv, type AuthDeps } from './auth/routes';
import type { Db } from './db';
import mock from './mock/app';
import { routes } from './routes';

/** Everything a route handler can use. Handlers take this; they never reach for globals or env. */
export interface AppDeps extends AuthDeps {
  /** The app database (D1 in the Worker, node:sqlite in tests). */
  db: Db;
  /** The clock, in epoch ms. Tests pass a fixed one. */
  now(): number;
}

export type { AppEnv };

export function buildApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.use('*', requireSession(deps));
  app.route('/', authRoutes(deps)); // real /auth/*, /me, OAuth metadata
  for (const router of routes(deps)) app.route('/', router); // real handlers, replacing the mock route by route
  app.route('/', mock); // anything not handled above is still mock data (cors included)
  return app;
}
