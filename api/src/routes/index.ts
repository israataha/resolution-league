// Real route handlers. Each area has its own file exporting `<area>Routes(deps)`: a Hono<AppEnv>
// that defines ONLY the routes it really implements. Anything not defined here falls through to the mock.
// To replace a mock route: implement it in your area's file, add it to the list below, and keep the
// contract (src/contract.ts) unchanged. Handlers read the caller with `c.get('did')`.
import type { Hono } from 'hono';
import type { AppDeps, AppEnv } from '../app';

export function routes(_deps: AppDeps): Hono<AppEnv>[] {
  return [
    // leaguesRoutes(deps),
    // roundsRoutes(deps),
    // goalsRoutes(deps),
    // checkinsRoutes(deps),
    // awardsRoutes(deps),
  ];
}
