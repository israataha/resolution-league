import type { AppDeps } from '../app';
import { leaguesRoutes } from './leagues';
import { roundsRoutes } from './rounds';
import { goalsRoutes } from './goals';
import { awardsRoutes } from './awards';
export function routes(deps: AppDeps) {
  return [leaguesRoutes(deps), roundsRoutes(deps), goalsRoutes(deps), awardsRoutes(deps)];
}
