# Deploying the API

Two deployed environments, defined in `wrangler.jsonc`: `staging` (Worker `resolution-league-api-staging`) and `production` (Worker `resolution-league-api-production`). The top level of `wrangler.jsonc` is local dev only. Each env has its own Durable Object state, secrets and URL. Wrangler envs do not inherit bindings, so every binding is listed per env; when a wave adds one (for example D1 `DB`), add it to the top level, `staging` and `production`.

Always pass `--env`. `npm run deploy` is disabled on purpose: a bare `wrangler deploy` would publish the local-dev config.

Nothing here has been run yet. Every step below that creates something says so.

## 0. Decide first (owner)

- Cloudflare account (check step 2).
- Origins, for example `https://api-staging.<domain>` and `https://api.<domain>`. The domain must be an active Cloudflare zone for custom domains. Until then `*.workers.dev` is off (`workers_dev: false`), so a Worker has no URL at all.
- Whether you accept any paid plan (see "What costs money").
- The origin is the OAuth client identity. Pick it once (see "If APP_ORIGIN changes").

## 1. Prerequisites

```sh
cd api
npm ci
npm run typecheck && npm test
npx wrangler --version
```

## 2. Account check (read-only)

```sh
npx wrangler whoami
```

Confirm the account name/ID is the intended one. In CI the account comes from `CLOUDFLARE_ACCOUNT_ID`; make sure it matches.

## 3. Rehearse (creates nothing)

```sh
npx wrangler deploy --dry-run --env staging
npx wrangler deploy --dry-run --env production
```

Check the listed bindings: `OAUTH_STATE` (Durable Object), `CF_VERSION`, `AUTH_MODE`, `APP_ORIGIN`.

## 4. Set the real origin

Edit `wrangler.jsonc` for the env: replace `https://api-staging.resolutionleague.com` with the real origin and uncomment the `routes` entry with the matching hostname (`custom_domain: true`). A Worker with `AUTH_MODE=atproto` and a placeholder origin (`CHANGE-ME`, `.example`, `.test`, `.invalid`) answers 503 on every route including `/health`, so a missed edit fails loudly rather than publishing wrong OAuth metadata.

## 5. First deploy of staging, mock mode

Creates: the Worker `resolution-league-api-staging`, its SQLite Durable Object class `OAuthState` (migration `v1`), and, if `routes` is set, the custom domain (a DNS record and certificate on your zone).

```sh
npx wrangler deploy --env staging
```

Verify (mock mode only needs the plain probe):

```sh
curl -si https://<staging-origin>/health            # 204
curl -s  "https://<staging-origin>/health?detail=1" # {"status":"ok","mode":"mock","version":"..."}
```

## 6. Signing key and atproto mode (staging)

Creates a Worker secret on the staging Worker. Never display the key: pipe it straight in.

```sh
npm run keygen --silent | npx wrangler secret put ATPROTO_SIGNING_JWK --env staging
```

Then set `"AUTH_MODE": "atproto"` in `env.staging.vars` and redeploy:

```sh
npx wrangler deploy --env staging
npm run verify:deploy -- https://<staging-origin>
```

Finally sign in once from a demo account (`POST /auth/login`, follow `authorizeUrl`, `GET /me`). `verify:deploy` cannot do that part.

## 7. Production

Repeat steps 4 to 6 with `--env production`. Generate a different key for production (never copy the staging key). Prefer the GitHub workflow (`.github/workflows/api.yml`, manual dispatch behind the `production` environment approval) once secrets are configured. The workflow does not create the signing secret: do step 6 by hand once per env.

## Attach a custom domain

Requires the zone to be active in the same Cloudflare account. With `routes: [{ "pattern": "<host>", "custom_domain": true }]` in the env, `wrangler deploy --env <env>` creates the DNS record and certificate itself. It refuses if a conflicting DNS record already exists for that host: check the zone's DNS first and do not delete records you do not recognise. Moving a whole domain's nameservers to Cloudflare changes DNS for everything on it (coordinate DNSSEC with the registrar); prefer a dedicated subdomain on an existing zone.

## Verify a deployment

```sh
npm run verify:deploy -- https://<origin>      # or VERIFY_ORIGIN=https://<origin>
```

It checks: `/health` 204; `/health?detail=1` reports mode atproto; `/oauth-client-metadata.json` (`client_id` equals `<origin>/oauth-client-metadata.json`, `redirect_uris` contains `<origin>/auth/callback`, `token_endpoint_auth_method` is `private_key_jwt`, `jwks_uri` on this origin and fetchable, no private `d` in the JWKS); unauthenticated `GET /leagues` is 401; `POST /auth/login` with an `https://` redirect is 400; a real login start for `bsky.app` returns an https `authorizeUrl`. It makes outbound requests to bsky.app's resolver but signs nobody in and writes nothing.

## Key rotation

The JWKS currently publishes a single key. Replacing the secret changes the key id, and PDS sessions bound to the old key stop refreshing, so people sign in again. Do it deliberately:

```sh
npm run keygen --silent | npx wrangler secret put ATPROTO_SIGNING_JWK --env <env>   # takes effect immediately for new isolates
npm run verify:deploy -- https://<origin>
```

If a key may have leaked, rotate immediately; the sign-out is the accepted cost. A zero-downtime rotation (publish old and new keys) needs a code change and is not implemented.

## Rollback

```sh
npx wrangler versions list --env <env>
npx wrangler rollback <version-id> --env <env> --message "why"
npm run verify:deploy -- https://<origin>
```

Rollback swaps the code and keeps Durable Object data and secrets. Secrets and `vars` are versioned with the Worker version, so a rollback also restores the older `vars` (for example `AUTH_MODE`). Durable Object migrations are NOT undone: never roll back across a migration that renamed, deleted or transferred a class (see risks). Do not edit or reuse an applied migration tag; add a new one (`v2`, ...).

## If APP_ORIGIN changes

`APP_ORIGIN` is the OAuth `client_id` (`<origin>/oauth-client-metadata.json`). After a change:

- every PDS grant belongs to the old client_id, so every user must sign in again; the stored PDS sessions in the Durable Object become useless (they expire on their own);
- `redirect_uris` and the `jwks_uri` move to the new origin;
- the mobile app's API base URL must change and ship in a new build; old builds keep calling the old origin, so keep the old host alive (or redirecting) for a while;
- staging and production are different clients; a staging sign-in does nothing in production;
- do it as: update `wrangler.jsonc`, deploy, run `verify:deploy` against the new origin, then announce sign-out.

## What costs money

See the final section of the hand-off report; summary: Workers Free can run SQLite-backed Durable Objects within free quotas, but request limits are low (100k Worker requests/day) and exceeding them returns errors, so a real launch should use Workers Paid (about 5 USD/month). Custom domains cost nothing beyond the domain registration/zone. Confirm current pricing at https://developers.cloudflare.com/workers/platform/pricing/ and https://developers.cloudflare.com/durable-objects/platform/pricing/ before enabling.
