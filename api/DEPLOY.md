# Deploying the API

`wrangler.jsonc` defines staging (`resolution-league-api-staging`, `https://api-staging.resolutionleague.com`) and production (`resolution-league-api-production`, `https://api.resolutionleague.com`). Both use `AUTH_MODE=atproto`, a custom domain, a separate D1 database, separate Durable Object state and separate signing secrets. The top level remains local mock development only. Always pass `--env`; bare `npm run deploy` is disabled.

## Current deployment status

As of December 9, 2026, production is live at `https://api.resolutionleague.com`. Its deployment verifier passed all checks, and a five-account production rehearsal completed real OAuth, league creation/joining, goals, photo privacy, votes, tied winners, standings and an award with a private copy. The retained production demo league is `4zxg5lao6446`, using Brittany, Israa, Carter and Joshua as members and Devyn for outsider privacy checks. The same rehearsal also passed on staging; its retained demo league is `cp3yafmiciyj`.

Production is the sole target for subsequent releases. Existing staging resources and the verified demo data stay idle; no teardown or billing changes are needed. CI tests relevant pull requests and deploys changed services when they reach main.

## Provisioned prerequisites

On December 9, 2026, the authenticated Cloudflare account was verified as `adf874842159d9b3330e115c709d28fd`, and `resolutionleague.com` was confirmed as an active zone in that account. The configuration now enables both API custom domains. This does not by itself establish that the application code is deployed or that DNS/certificates are ready: run the verification below after deployment.

| Environment | D1 database | Database ID |
| --- | --- | --- |
| staging | resolution-league-staging | 697ca0db-2aa9-4305-b786-a3cce276b3d2 |
| production | resolution-league-production | 94f0855c-c42d-414b-baed-d29cb930c4c1 |

Migrations `0001_init.sql` and `0002_mutation_locks.sql` were applied to both databases. Later migrations, including mutation leases, must be applied before deploying code that uses them. Distinct `ATPROTO_SIGNING_JWK` secrets were generated and uploaded to each Worker, then their names were verified using `wrangler secret list`; no private keys belong in Git, logs or chat. Secret provisioning can create an empty draft Worker, which is not a deployment of the application.

No billing plan was changed. Keep the existing account plan; deployment is not authorization to upgrade it.

## Validate and rehearse

From `api/`:

```sh
npm ci
npm run typecheck
npm test
npx wrangler whoami
npx wrangler deploy --dry-run --env staging
npx wrangler deploy --dry-run --env production
```

Check that each dry-run lists `OAUTH_STATE`, `DB`, `CF_VERSION`, `AUTH_MODE=atproto` and the intended `APP_ORIGIN`. Environment bindings do not inherit: when adding a binding, include it in the top level and both deployed environments. Use the configured account, rather than an unrelated logged-in account.

## Deploy staging

Apply all pending D1 migrations **before** publishing code. These commands mutate only the named environment's database and Worker:

```sh
npx wrangler d1 migrations apply resolution-league-staging --remote --env staging
npx wrangler deploy --env staging
npm run verify:deploy -- https://api-staging.resolutionleague.com
```

Wrangler attaches the configured custom domain and manages its DNS record/certificate. It refuses a conflicting DNS record; inspect the existing record and its owner before changing it. Do not move domain nameservers or delete unrelated DNS records to work around a conflict. Certificate/DNS propagation may delay public verification after the Worker upload succeeds.

Plain probes are `GET /health` (204) and `GET /health?detail=1` (mode and Worker version). The full verifier checks confidential OAuth metadata, the public JWKS, protected-route rejection, redirect rejection and a real authorization start. It does not complete sign-in or prove authenticated CRUD against a PDS. Complete a real demo-account sign-in and exercise create/join, goal, check-in/photo, vote and standings separately.

## Deploy production

After staging validation:

```sh
npx wrangler d1 migrations apply resolution-league-production --remote --env production
npx wrangler deploy --env production
npm run verify:deploy -- https://api.resolutionleague.com
```

The API's public origin is its OAuth client identity. Staging and production grants are separate. Production's signing secret is already provisioned; do not generate a replacement during routine deploys, because that invalidates refresh of existing sessions.

## Frontend and demo callbacks

The frontend should use `EXPO_PUBLIC_API_URL=https://api.resolutionleague.com` (or the staging origin), then restart Expo. Native builds return to `resolutionleague://auth`. To use Expo Go or a web dev server against a deployed API, set `AUTH_REDIRECT_URIS` under that environment's `vars` to the exact full callback strings used by the app, then redeploy. For example:

```json
"AUTH_REDIRECT_URIS": "http://localhost:8081/auth,http://localhost:8082/auth"
```

These are exact URI matches, including path and port, never origin or prefix matches. An Expo Go callback may be `exp://<specific-host>:8081/--/auth`; configure the actual value reported by the frontend, rather than allowing every Expo host. Deployed APIs reject unconfigured web/Expo callbacks. The native app scheme remains accepted. Do not add callback fragments, embedded credentials or untrusted destinations.

Photos require the normal session Bearer header when loading `/blobs/:checkinId/:n`; they are private API proxies, not public image URLs. Invite URLs use the main site's `/i/<code>` path, which needs frontend routing to the Expo `/invite/[code]` screen. The API Worker does not implement the main-site landing page.

## GitHub Actions

Pull requests validate affected services. After a merge to main, API changes run API tests, migrate production D1, deploy the API Worker and verify it. Web changes run typecheck, lint and a production Expo export, retain hashed assets for open tabs, deploy the web Worker and verify the public files. Shared API modules consumed by the web app trigger both. When both change, web waits for API verification. Manual dispatch on main releases both services.

A repository administrator must configure the GitHub Actions secret `CLOUDFLARE_API_TOKEN` at repository level or on the production environment. Use a Cloudflare deployment token scoped to the Resolution League account and zone with Workers deployment, custom-domain and production D1 migration permissions. Account IDs and origins are supplied by the checked-in configurations. Optional required reviewers on the GitHub production environment pause releases for approval. Worker signing secrets stay in Cloudflare.

The API deployment executes remote D1 migrations first, then deploys the Worker, then runs the deployment verifier. Add schema changes as new migration files; never edit a previously applied migration. Prefer additive migrations that remain compatible with the previously deployed Worker, since requests can still reach it while the migration is applied.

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

Rollback swaps the code and keeps Durable Object and D1 data. D1 migrations are not automatically reversed; ensure the older code remains compatible with the current schema. Secrets and `vars` are versioned with the Worker version, so a rollback also restores the older `vars` (for example `AUTH_MODE`). Durable Object migrations are NOT undone: never roll back across a migration that renamed, deleted or transferred a class (see risks). Do not edit or reuse an applied migration tag; add a new one (`v2`, ...).

## If APP_ORIGIN changes

`APP_ORIGIN` is the OAuth `client_id` (`<origin>/oauth-client-metadata.json`). After a change:

- every PDS grant belongs to the old client_id, so every user must sign in again; the stored PDS sessions in the Durable Object become useless (they expire on their own);
- `redirect_uris` and the `jwks_uri` move to the new origin;
- the mobile app's API base URL must change and ship in a new build; old builds keep calling the old origin, so keep the old host alive (or redirecting) for a while;
- staging and production are different clients; a staging sign-in does nothing in production;
- do it as: update `wrangler.jsonc`, deploy, run `verify:deploy` against the new origin, then announce sign-out.

## What costs money

Workers Free supports SQLite-backed Durable Objects within free quotas; exceeding free limits causes requests to fail. Workers Paid starts at 5 USD/month, with usage charges beyond included allowances. No plan upgrade was performed for this setup. Review current [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) before changing plans or increasing usage.

Marketing changes under `api/marketing/` publish through the Marketing site workflow to the existing `resolution-league-marketing` Pages project. It deploys the public assets, invite and waitlist Functions, and existing WAITLIST binding together. The shared deployment token also needs Cloudflare Pages Edit on the project account. To retry only marketing after configuring the repository Actions secret, run the Marketing site workflow on main.
