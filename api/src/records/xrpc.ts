import { errorFromResponse } from './errors';

/** Any way of sending a request: a `PdsSession.fetch`, or a wrapper around plain fetch for another host. */
export type Send = (path: string, init?: RequestInit) => Promise<Response>;

type Params = Record<string, string | number | boolean | undefined>;

export function queryString(params: Params): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v));
  return q.toString();
}

/** XRPC call with JSON in and out. Throws a typed error (see errors.ts) on non-2xx. */
export async function xrpc<T>(
  send: Send,
  nsid: string,
  opts: { params?: Params; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  const query = opts.params ? queryString(opts.params) : '';
  const path = `/xrpc/${nsid}${query ? `?${query}` : ''}`;
  const res = await send(
    path,
    opts.body === undefined
      ? { method: 'GET', headers: opts.headers }
      : { method: 'POST', headers: { 'content-type': 'application/json', ...opts.headers }, body: JSON.stringify(opts.body) },
  );
  if (!res.ok) throw await errorFromResponse(res, nsid);
  const text = await res.text();
  return (text ? JSON.parse(text) : {}) as T;
}
