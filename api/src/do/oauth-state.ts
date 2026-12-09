// Cloudflare provides this built-in module in the Worker runtime.
// eslint-disable-next-line import/no-unresolved
import { DurableObject } from 'cloudflare:workers';

const DAY = 86400_000;

/**
 * Sessions, pending sign-ins and PDS OAuth state, one row per key, in a private SQLite-backed
 * Durable Object. Reads honor expiry, and `POST` reads-and-deletes in one SQLite operation
 * (single-use values). Adapted from Tabhoard (agent-app-kit guides/hosting.md).
 */
export class OAuthState extends DurableObject {
  sql: SqlStorage;
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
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
      case 'POST': // take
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
