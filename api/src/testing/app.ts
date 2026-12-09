// TEST-ONLY: the real app wired to an in-memory database, a fake atproto client, and a fixed clock,
// so a handler test is a few lines:
//
//   const t = createTestApp();
//   const alice = await t.signIn('did:plc:alice');          // a ready session token
//   const res = await t.app.request('/leagues', { headers: alice.headers });
//
import type { AtprotoAuth } from '../auth/atproto';
import type { AppSession } from '../auth/routes';
import { expiringStore } from '../auth/store';
import { buildApp, type AppDeps } from '../app';
import { freshDb } from './db';

export interface TestApp {
  app: ReturnType<typeof buildApp>;
  deps: AppDeps;
  /** Mutable clock (epoch ms). Set `t.clock.now` to move time. */
  clock: { now: number };
  /** Creates a session for `did` and returns its token and request headers. */
  signIn(did: string, actor?: { handle?: string; displayName?: string }): Promise<{ token: string; headers: Record<string, string> }>;
}

export function createTestApp(opts: { now?: number; atproto?: Partial<AtprotoAuth>; spaceReader?: AppDeps['spaceReader'] } = {}): TestApp {
  const clock = { now: opts.now ?? Date.parse('2027-01-05T12:00:00.000Z') };
  const actors = new Map<string, { handle?: string; displayName?: string }>();
  const atproto: AtprotoAuth = {
    clientMetadata: { client_id: 'test' },
    async authorize() {
      throw new Error('sign-in is faked in tests: use signIn()');
    },
    async peekState() {
      return undefined;
    },
    async callback() {
      throw new Error('sign-in is faked in tests: use signIn()');
    },
    async restore() {
      throw new Error('no PDS in tests: fake the records layer instead');
    },
    async actor(did) {
      const a = actors.get(did);
      return { did, handle: a?.handle ?? `${did.split(':').pop()}.test`, displayName: a?.displayName };
    },
    ...opts.atproto,
  };
  const sessions = expiringStore<AppSession>(60 * 60_000);
  const deps: AppDeps = {
    origin: 'http://127.0.0.1:8787',
    atproto,
    sessions,
    pending: expiringStore<{ redirectUri: string }>(60_000),
    spaces: { ensure: async () => {} },
    db: freshDb(),
    now: () => clock.now,
    spaceReader: opts.spaceReader,
  };
  return {
    app: buildApp(deps),
    deps,
    clock,
    async signIn(did, actor) {
      if (actor) actors.set(did, actor);
      const token = `test-${did}`;
      await sessions.set(token, { did, createdAt: clock.now });
      return { token, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } };
    },
  };
}
