import { createHash, randomBytes } from 'node:crypto';

/** Small expiring key-value store. `take` reads and deletes in one step, for single-use values. */
export interface Store<T> {
  get(key: string): Promise<T | undefined> | T | undefined;
  set(key: string, value: T): Promise<void> | void;
  del(key: string): Promise<void> | void;
  take(key: string): Promise<T | undefined> | T | undefined;
}

export const nonce = () => randomBytes(32).toString('base64url');

/** In-memory store for local development and tests. Lost on restart. */
export function expiringStore<T>(ttl: number, max = 4096): Store<T> {
  const entries = new Map<string, { value: T; expires: number }>();
  const store: Store<T> = {
    set(key, value) {
      for (const [id, e] of entries) if (e.expires <= Date.now()) entries.delete(id);
      if (entries.size >= max && !entries.has(key)) throw new Error('Store capacity reached.');
      entries.set(key, { value, expires: Date.now() + ttl });
    },
    get(key) {
      const e = entries.get(key);
      if (!e) return undefined;
      if (e.expires > Date.now()) return e.value;
      entries.delete(key);
      return undefined;
    },
    take(key) {
      const v = store.get(key) as T | undefined;
      entries.delete(key);
      return v;
    },
    del(key) {
      entries.delete(key);
    },
  };
  return store;
}

/** Builds a store of a given namespace and lifetime. */
export type StoreFactory = <T>(namespace: string, ttl: number) => Store<T>;
export const memoryStores: StoreFactory = (_ns, ttl) => expiringStore(ttl);

/**
 * Durable store used inside the Cloudflare container. It talks to the SQLite-backed
 * OAuthState Durable Object through the Worker's internal state gateway (see cloudflare/worker.ts).
 */
export const STATE_HOST = 'resolutionleague-state.internal';
export const cloudStores: StoreFactory = (namespace, ttl) => {
  async function request(method: string, key: string, body?: unknown) {
    const hash = createHash('sha256').update(key).digest('hex');
    const res = await fetch(`http://${STATE_HOST}/${namespace}/${hash}`, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      ...(body !== undefined && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    });
    if (res.status === 404 || res.status === 204) return undefined;
    if (!res.ok) throw new Error('Session storage unavailable.');
    return res.json();
  }
  return {
    get: (key) => request('GET', key),
    set: async (key, value) => {
      await request('PUT', key, { value, expires: Date.now() + ttl });
    },
    del: async (key) => {
      await request('DELETE', key);
    },
    take: (key) => request('POST', key),
  };
};
