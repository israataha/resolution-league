/** The public origin of this API. It is also the atproto OAuth client's identity: changing it means everyone signs in again. */
export function appOrigin(value = 'http://127.0.0.1:8787'): string {
  const url = new URL(value);
  const local = url.protocol === 'http:' && url.hostname === '127.0.0.1';
  if (url.href !== url.origin + '/' || !(url.protocol === 'https:' || local)) {
    throw new Error('APP_ORIGIN must be an https origin, or http://127.0.0.1 with an optional port (atproto loopback rule).');
  }
  return url.origin;
}

/** Parse explicit demo/web callbacks. Keep full strings: matching must not expand to an origin or prefix. */
export function authRedirectUris(value?: string): string[] {
  const uris = (value ?? '').split(',').map(s => s.trim()).filter(Boolean);
  for (const uri of uris) {
    const url = safeRedirectUrl(uri);
    if (!url || !['https:', 'http:', 'exp:', 'exps:', 'resolutionleague:'].includes(url.protocol) ||
      (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
      throw new Error('AUTH_REDIRECT_URIS must contain exact https, loopback http, Expo, or resolutionleague callback URIs without credentials or fragments.');
    }
  }
  return [...new Set(uris)];
}

function safeRedirectUrl(value: string): URL | undefined {
  if (typeof value !== 'string' || /[\u0000-\u0020\u007f]/.test(value) || value.includes('#')) return;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash) return;
    return url;
  } catch {
    return;
  }
}

/**
 * The app scheme works everywhere. A deployed API additionally accepts only explicitly configured
 * full callback URIs. Expo Go and loopback HTTP remain available to a local development API.
 */
export function redirectAllowed(redirectUri: string, origin: string, configured: readonly string[] = []): boolean {
  const url = safeRedirectUrl(redirectUri);
  if (!url) return false;
  if (origin === 'https://api.resolutionleague.com' && redirectUri === 'https://app.resolutionleague.com/auth') return true;
  if (url.protocol === 'resolutionleague:') return true;
  const explicitProtocol = ['https:', 'exp:', 'exps:'].includes(url.protocol) ||
    (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  if (explicitProtocol && configured.includes(redirectUri)) return true;
  const dev = origin.startsWith('http://');
  if (!dev) return false;
  return url.protocol === 'exp:' || url.protocol === 'exps:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
}
