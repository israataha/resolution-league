/**
 * Where API requests go.
 *
 * - EXPO_PUBLIC_API_URL set: real HTTP to that server (the mock Worker or the
 *   Spaces-backed API).
 * - Unset: the mock API in api/src/mock runs inside the app, so every screen
 *   works with no server at all. State lives in memory and resets on reload.
 *
 * Both paths speak the same routes and shapes (src/api/contract.ts).
 */
const REMOTE_URL = process.env.EXPO_PUBLIC_API_URL;

export const USE_IN_APP_MOCK = !REMOTE_URL;

/** Origin used for in-app mock requests. Never hit over the network. */
export const MOCK_ORIGIN = 'https://mock.resolutionleague.local';

export const API_URL = REMOTE_URL ?? MOCK_ORIGIN;

type MockApp = { fetch: (req: Request) => Response | Promise<Response> };
let mockApp: MockApp | undefined;
function getMockApp(): MockApp {
  if (!mockApp) shimResponseBody();
  // Loaded lazily so the mock's sample data is only built when it is used.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  mockApp ??= (require('../../api/src/mock/app') as { default: MockApp }).default;
  return mockApp;
}

/**
 * Hono rebuilds a response as `new Response(res.body, res)` whenever middleware edits
 * its headers (the mock's cors() does, on every request). React Native's fetch polyfill
 * has no `body` stream, so the rebuilt response came out empty. In mock mode only, let
 * `body` return what the response was built from, so the rebuild keeps it.
 */
function shimResponseBody() {
  const proto = Response.prototype as { body?: unknown };
  if (Object.getOwnPropertyDescriptor(proto, 'body')) return; // a real streams implementation
  Object.defineProperty(proto, 'body', {
    configurable: true,
    get(this: { _bodyInit?: unknown }) {
      return this._bodyInit ?? null;
    },
  });
}

export function send(path: string, init: RequestInit): Promise<Response> {
  if (USE_IN_APP_MOCK) {
    return Promise.resolve(getMockApp().fetch(new Request(`${MOCK_ORIGIN}${path}`, init)));
  }
  return fetch(`${API_URL}${path}`, init);
}

/** True for image URLs that only exist inside the in-app mock (sample proof photos). */
export const isMockUrl = (url: string) => url.startsWith(MOCK_ORIGIN);
