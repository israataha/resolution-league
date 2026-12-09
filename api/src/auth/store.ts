
/** Small expiring key-value store. `take` reads and deletes in one step, for single-use values. */
export interface Store<T> {
  get(key: string): Promise<T | undefined> | T | undefined;
  set(key: string, value: T): Promise<void> | void;
  del(key: string): Promise<void> | void;
  take(key: string): Promise<T | undefined> | T | undefined;
}

export const nonce = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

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

/** Durable store backed by the OAuthState Durable Object (see src/do/oauth-state.ts). */
export function durableStores(ns: DurableObjectNamespace): StoreFactory {
  return <T>(namespace: string, ttl: number): Store<T> => {
    async function request(method: string, key: string, body?: unknown): Promise<T | undefined> {
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))].map((b) => b.toString(16).padStart(2, '0')).join('');
      // A stub belongs to the request that made it, so get a fresh one each time.
      const res = await ns.getByName('resolution-league').fetch(`http://state/${namespace}/${hash}`, {
        method,
        ...(body !== undefined && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      });
      if (res.status === 404 || res.status === 204) return undefined;
      if (!res.ok) throw new Error('Session storage unavailable.');
      return (await res.json()) as T;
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
}
