/** The public origin of this API. It is also the atproto OAuth client's identity: changing it means everyone signs in again. */
export function appOrigin(value = 'http://127.0.0.1:8787'): string {
  const url = new URL(value);
  const local = url.protocol === 'http:' && url.hostname === '127.0.0.1';
  if (url.href !== url.origin + '/' || !(url.protocol === 'https:' || local)) {
    throw new Error('APP_ORIGIN must be an https origin, or http://127.0.0.1 with an optional port (atproto loopback rule).');
  }
  return url.origin;
}

/**
 * Where /auth/callback may send the browser back to. The app's own scheme is always allowed.
 * Expo Go (exp://) and loopback http are allowed only when the API itself runs on http://127.0.0.1.
 */
export function redirectAllowed(redirectUri: string, origin: string): boolean {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return false;
  }
  if (url.username || url.password || url.hash) return false;
  if (url.protocol === 'resolutionleague:') return true;
  const dev = origin.startsWith('http://');
  if (!dev) return false;
  return url.protocol === 'exp:' || url.protocol === 'exps:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
}
