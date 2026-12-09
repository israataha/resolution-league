// Checks a running deployment. Run: npm run verify:deploy -- https://api.example   (or VERIFY_ORIGIN=https://api.example)
export {};
// Needs AUTH_MODE=atproto on the target. Exits non-zero if any check fails. Never prints secrets.
const raw = process.argv[2] ?? process.env.VERIFY_ORIGIN;
if (!raw) {
  console.error('Usage: npm run verify:deploy -- <origin>   (or set VERIFY_ORIGIN)');
  process.exit(2);
}
const origin = new URL(raw).origin;
if (/change-me|\.example$/i.test(new URL(origin).hostname)) {
  console.error(`FAIL origin ${origin} is a placeholder`);
  process.exit(1);
}

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300)}`);
}
async function get(path: string, init?: RequestInit) {
  try {
    const res = await fetch(origin + path, { redirect: 'manual', ...init });
    const text = await res.text();
    let json: any;
    try { json = text ? JSON.parse(text) : undefined; } catch { /* not json */ }
    return { status: res.status, json, text };
  } catch (e) {
    return { status: 0, json: undefined, text: String(e) };
  }
}
const postJson = (path: string, body: unknown) =>
  get(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

console.log(`Verifying ${origin}`);

const health = await get('/health');
check('GET /health is 204', health.status === 204, health.status);

const detail = await get('/health?detail=1');
check('GET /health?detail=1 reports mode atproto', detail.json?.status === 'ok' && detail.json?.mode === 'atproto', detail.json ?? detail.status);
if (detail.json?.version) console.log(`     version ${detail.json.version}`);

const meta = await get('/oauth-client-metadata.json');
const m = meta.json ?? {};
check('metadata: 200', meta.status === 200, meta.status);
check('metadata: client_id is its own URL', m.client_id === `${origin}/oauth-client-metadata.json`, m.client_id);
check('metadata: redirect_uris has /auth/callback', Array.isArray(m.redirect_uris) && m.redirect_uris.includes(`${origin}/auth/callback`), m.redirect_uris);
check('metadata: token_endpoint_auth_method private_key_jwt', m.token_endpoint_auth_method === 'private_key_jwt', m.token_endpoint_auth_method);
check('metadata: jwks_uri present', typeof m.jwks_uri === 'string' && m.jwks_uri.length > 0, m.jwks_uri);
if (typeof m.jwks_uri === 'string') {
  let sameOrigin = false;
  try { sameOrigin = new URL(m.jwks_uri).origin === origin; } catch { /* invalid */ }
  check('metadata: jwks_uri is on this origin', sameOrigin, m.jwks_uri);
  let jwks: Awaited<ReturnType<typeof get>>;
  try {
    const res = await fetch(m.jwks_uri);
    jwks = { status: res.status, json: await res.json().catch(() => undefined), text: '' };
  } catch (e) {
    jwks = { status: 0, json: undefined, text: String(e) };
  }
  const keys = jwks.json?.keys;
  check('jwks: fetchable with at least one key', jwks.status === 200 && Array.isArray(keys) && keys.length > 0, jwks.status);
  check('jwks: no private "d" member', Array.isArray(keys) && keys.every((k: any) => !('d' in k)), 'PRIVATE KEY MATERIAL EXPOSED');
}

const leagues = await get('/leagues');
check('unauthenticated GET /leagues is 401', leagues.status === 401, leagues.status);

const badScheme = await postJson('/auth/login', { handle: 'bsky.app', redirectUri: 'https://evil.example/cb' });
check('POST /auth/login with unknown redirect scheme is 400', badScheme.status === 400, badScheme.status);

const login = await postJson('/auth/login', { handle: 'bsky.app', redirectUri: 'resolutionleague://auth' });
let authorizeHost = '';
try { authorizeHost = new URL(login.json?.authorizeUrl).protocol; } catch { /* missing */ }
check('login start for bsky.app returns an https authorizeUrl', login.status === 200 && authorizeHost === 'https:', login.json ?? login.status);
if (login.json?.authorizeUrl) console.log(`     authorize host ${new URL(login.json.authorizeUrl).host}`);

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
