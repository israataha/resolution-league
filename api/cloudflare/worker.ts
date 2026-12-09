// Cloudflare entry for the real API. Adapted from Tabhoard's worker (agent-app-kit guides/hosting.md).
// The Hono app runs in a Node container; this Worker routes requests to it and owns the durable
// OAuth/session state in a private SQLite-backed Durable Object.
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';

const PORT = 8080;
const STATE_HOST = 'resolutionleague-state.internal';
const DAY = 86400_000;

interface Env {
  APP_ORIGIN: string;
  ATPROTO_SIGNING_JWK: string;
  API_CONTAINER: DurableObjectNamespace<ApiContainer>;
  OAUTH_STATE: DurableObjectNamespace<OAuthState>;
}

/** Sessions, pending sign-ins, and PDS OAuth state. One row per key; reads honor expiry. */
export class OAuthState extends DurableObject<Env> {
  sql: SqlStorage;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS oauth (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS oauth_expiry ON oauth(expires)');
  }

  async fetch(request: Request) {
    const key = new URL(request.url).pathname;
    if (!/^\/(pending|sessions|pds-state|pds-sessions)\/[a-f0-9]{64}$/.test(key)) return new Response(null, { status: 404 });
    const now = Date.now();
    switch (request.method) {
      case 'PUT': {
        const { value, expires } = (await request.json()) as { value: unknown; expires: number };
        const serialized = JSON.stringify(value);
        if (!serialized || serialized.length > 65536 || !Number.isSafeInteger(expires) || expires <= now || expires > now + 101 * DAY) {
          return new Response(null, { status: 400 });
        }
        this.sql.exec('DELETE FROM oauth WHERE expires <= ?', now);
        this.sql.exec('INSERT OR REPLACE INTO oauth VALUES (?, ?, ?)', key, serialized, expires);
        break;
      }
      case 'DELETE':
        this.sql.exec('DELETE FROM oauth WHERE key = ?', key);
        break;
      case 'POST': // take: read and delete in one SQLite operation (single-use values)
      case 'GET': {
        const query =
          request.method === 'POST'
            ? 'DELETE FROM oauth WHERE key = ? AND expires > ? RETURNING value'
            : 'SELECT value FROM oauth WHERE key = ? AND expires > ?';
        const [row] = this.sql.exec(query, key, now).toArray();
        return row ? new Response(row.value as string, { headers: { 'content-type': 'application/json' } }) : new Response(null, { status: 404 });
      }
      default:
        return new Response(null, { status: 405 });
    }
    return new Response(null, { status: 204 });
  }
}

/** The only door from the container to the state store. */
export class StateGateway extends WorkerEntrypoint<Env> {
  fetch(request: Request) {
    if (new URL(request.url).hostname !== STATE_HOST) return new Response(null, { status: 404 });
    return this.env.OAUTH_STATE.getByName('resolution-league').fetch(request);
  }
}

export class ApiContainer extends DurableObject<Env> {
  starting?: Promise<void>;

  async fetch(request: Request) {
    this.starting ??= this.ensureReady().finally(() => {
      this.starting = undefined;
    });
    await this.starting;
    const url = new URL(request.url);
    url.protocol = 'http:';
    url.host = 'container';
    const forwarded = new Request(url, request);
    forwarded.headers.delete('host');
    forwarded.headers.delete('Forwarded');
    const ip = request.headers.get('CF-Connecting-IP');
    if (ip) forwarded.headers.set('X-Forwarded-For', ip);
    else forwarded.headers.delete('X-Forwarded-For');
    forwarded.headers.set('X-Forwarded-Proto', 'https');
    return this.ctx.container!.getTcpPort(PORT).fetch(forwarded);
  }

  async ensureReady() {
    const container = this.ctx.container!;
    if (!container.running) {
      if (!this.env.ATPROTO_SIGNING_JWK) throw new Error('Missing AT Protocol signing key.');
      await container.interceptOutboundHttp(STATE_HOST, (this.ctx as any).exports.StateGateway);
      container.start({
        image: (container as any).images.base,
        instance: 'lite',
        enableInternet: true,
        env: {
          RESOLUTION_LEAGUE_CLOUDFLARE: '1',
          APP_ORIGIN: this.env.APP_ORIGIN,
          ATPROTO_SIGNING_JWK: this.env.ATPROTO_SIGNING_JWK,
          PORT: String(PORT),
        },
      } as any);
      await container.setInactivityTimeout(120_000);
    }
    const port = container.getTcpPort(PORT);
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const response = await port.fetch('http://container/health', { signal: AbortSignal.timeout(1000) });
        await response.body?.cancel();
        if (response.ok) return;
      } catch {
        // Wait for the port to open before forwarding a request.
      }
      await scheduler.wait(200);
    }
    throw new Error('The API container did not start.');
  }
}

export default {
  fetch(request: Request, env: Env) {
    if (new URL(request.url).origin !== env.APP_ORIGIN) return new Response('Use the canonical API URL.', { status: 421 });
    return env.API_CONTAINER.getByName('resolution-league').fetch(request);
  },
};
