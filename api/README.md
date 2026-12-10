# Resolution League API

Cloudflare Worker API for the Expo app, backed by atproto Spaces and a D1 application database. `AUTH_MODE=atproto` uses real OAuth sessions and real handlers for leagues, invites, goals, check-ins, photos, rounds, voting, standings, awards and profiles. Unknown routes return a JSON 404; real mode never falls through to sample data. `AUTH_MODE=mock` remains a separate, in-memory demo API with sample data.

The shared request/response contract is `src/contract.ts`, mirrored in the app at `../src/api/contract.ts`. The frontend is developed separately; the API implementation does not imply that every screen is implemented.

## Run locally

```sh
cd api
npm ci
npm run db:migrate:local
npm run dev            # mock mode, http://localhost:8787
npm run dev:real       # real mode, http://127.0.0.1:8787
npm run typecheck
npm test
```

Real mode needs an atproto account and PDS with the Spaces APIs. The local OAuth client is a public loopback client. Deployed environments use a confidential client and their own signing secrets. Use `npx wrangler deploy --env staging|production` for deployment; bare `npm run deploy` deliberately exits without deploying. See [DEPLOY.md](DEPLOY.md).

`npm test` runs the mock smoke test, OAuth flow, pure round rules, D1 repositories, app wiring, Space records/credentials, league routes, goal/check-in/photo routes, round/voting routes, award/profile routes and the annual-league query-budget regression. Tests use in-memory SQLite and fake PDS calls; they do not change real accounts. `npm run verify:deploy -- <origin>` checks a deployed API and starts OAuth authorization without completing sign-in.

## Rehearse three league states on two simulators

From the repository root, run `EXPO_PUBLIC_API_URL='' npx expo start --clear` and open the app on both simulators. This selects the in-app mock. On the sign-in screen, enter the handle below and continue. Each device keeps its own session.

| Simulator | Rehearsal handle | What to show |
| --- | --- | --- |
| 1 | `brittany.demo.test` | Open **Trail Club** on Home. Brittany is the host. Week one starts next Monday. |
| 2 | `israa.demo.test` | Open **The Lunch Break Book Club** on Home, then **Do weekly check-in**. Two members have submitted. Enter a reflection and submit Israa's check-in. |
| 2, same session | `israa.demo.test` | Open **Profile → The Four-Week Walking Club → Standings**. All four rounds have closed and the profile shows Israa's final rank. |
| Optional third account | `carter.demo.test` | Sign out from Profile, sign in as Carter and open **Profile** for the Four-week streak award and the finished league. |

The sample clock stays at Tuesday noon UTC of the current week. Reload the app to reset that simulator's fixture data after making changes. Each simulator has its own in-memory records. For a cross-device demo of one person seeing another's new check-in, use the real API and real demo accounts.

## Frontend integration

Set the frontend environment variable and restart Expo:

```dotenv
EXPO_PUBLIC_API_URL=https://api.resolutionleague.com
```

Use `https://api-staging.resolutionleague.com` for staging, `http://localhost:8787` for the iOS simulator, and `http://10.0.2.2:8787` for the Android emulator. A physical phone needs a reachable deployed URL or a LAN address, rather than localhost.

Call `POST /auth/login` with `{handle, redirectUri}`, open `authorizeUrl`, and save the opaque `token` returned to the callback. Send `Authorization: Bearer <token>` on all protected requests. `GET /invites/:code`, health and OAuth endpoints are public. A native build uses `resolutionleague://auth`; an Expo Go or web callback has a different URI and must be explicitly configured on a deployed API.

`AUTH_REDIRECT_URIS` is a comma-separated list of **exact full callback URI strings**, for example `http://localhost:8081/auth,http://localhost:8082/auth`. It is not an origin allowlist and does not accept prefix matches. Only include the actual trusted callback used by the demo. HTTPS, Expo (`exp:`/`exps:`), loopback HTTP and the app scheme are accepted; credentials, whitespace and fragments are rejected. Local API mode additionally permits Expo and localhost development callbacks. The normal `resolutionleague:` app scheme remains accepted in all environments. Set this variable in the selected environment's `vars` and redeploy when adding a callback.

Photo URLs in `Checkin.images` are `GET /blobs/:checkinId/:n` on the API, with a zero-based image index. **They require the same Bearer header**: pass authenticated image-source headers on native, or fetch the image with authorization and render an object URL on web. Do not put session tokens into URL query strings. The proxy checks league membership, or ownership for a private check-in, and returns `Cache-Control: private, no-store`.

Submit check-ins as multipart form data, with repeated `links` and `images` fields. Let fetch set the multipart boundary. Each check-in accepts up to four photos, each at most 5,000,000 bytes, in JPEG, PNG, WebP, HEIC or HEIF format. Total request size is limited to 22 MiB; oversized requests return 413. Weekly check-ins require your current weekly goal, a mood, and an open check-in window. Private check-ins are monthly or quarterly. API-generated goal/check-in IDs are opaque index lookups, never composite Space URIs. Text fields are checked against the lexicons’ UTF-8 byte and grapheme limits before any PDS write.

Invite responses currently return `https://resolutionleague.com/i/<code>`, while the Expo route is `/invite/[code]`. The frontend/web host must map `/i/<code>` to the app invite screen (or use the returned code directly with `GET /invites/:code` and `POST /invites/:code/join`). The API custom domains alone do not host that landing page.

## Storage and behavior

- The creator owns each league Space. Membership changes use the creator's stored OAuth session, and a joining person's membership record is written to their own repo within the Space.
- Shared goals and weekly check-ins live in the member's repo in the league Space. Private goals and monthly/quarterly check-ins live in that person's private Space. Awards are written to the league Space and copied to the recipient's private Space.
- D1 stores the league/member index, schedules, invites, ballots and indexes of goals/check-ins/awards. Ballots and invite codes never become atproto records. The app sees only its own ballot until voting closes; results and standings are computed from closed rounds. Tied winners share first place.
- Goals, check-ins and awards written through this API update D1 immediately. There is **no external Space stream synchronization or index rebuild service yet**: records written outside the API are not automatically imported.
- Space writes and D1 updates cannot share a transaction. Handlers attempt compensating deletes/restores when later steps fail; network ambiguity or a failed compensation can still require reconciliation. D1 mutation leases serialize overlapping goal updates and joins across Worker isolates and expire after a crashed request; they do not make the cross-service operation atomic.
- Award creation requires the recipient's usable stored OAuth session for the private copy. Profiles expose another person's league/award data only for leagues shared with the viewer; your own profile includes all your indexed memberships and awards.

## Authentication

`src/auth/atproto.ts` builds the atproto OAuth client with DPoP and PAR. Its scopes cover personal and league Spaces, member management and image blobs. The deployment origin is the client's identity; changing it requires fresh sign-in. App tokens last 30 days and the separately stored PDS sessions last 100 days. Logging out removes the current device's app session.

`src/do/oauth-state.ts` stores app sessions, pending logins and PDS OAuth sessions in a SQLite Durable Object. Personal Space initialization runs at sign-in and again when needed for private records. A PDS that refuses required Space scopes requires sign-in again or compatible server support.

The OAuth refresh lock remains per isolate. Cross-isolate concurrent refresh is a known limitation; durable mutation leases protect goal/join operations, not every OAuth refresh.

In mock mode any Bearer token selects the sample user and writes reset when the Worker restarts. `npm run smoke` covers that mode independently of the real handlers.

## Endpoints

All bodies are JSON unless noted. Types are in `src/contract.ts`.

| Screen | Method and path | Returns |
| --- | --- | --- |
| Sign in | `POST /auth/login` `{ handle, redirectUri }` | `LoginResponse` |
| | `GET /auth/callback` | redirect to `redirectUri?token=` |
| | `POST /auth/logout` | 204 |
| | `GET /me` | `Actor` |
| Home | `GET /leagues` | `LeagueSummary[]` |
| Find leagues | `GET /leagues/open?q=&duration=month\|quarter\|annual` | `OpenLeague[]` |
| | `POST /leagues/:id/join` | `JoinResponse` (open leagues only) |
| Join by link | `GET /invites/:code` (no auth) | `InvitePreview` |
| | `POST /invites/:code/join` | `JoinResponse` |
| | `POST /leagues/:id/invites` | `CreateInviteResponse` |
| League | `GET /leagues/:id` | `LeagueDetail` |
| Weekly check-in | `POST /leagues/:id/rounds/:n/checkin` (multipart: goalId, mood, text, links, images) | `Checkin` |
| Round schedule (admin) | `PUT /leagues/:id/rounds/:n/schedule` `{ checkinDueAt, votingClosesAt }` | `RoundInfo` |
| Vote | `GET /leagues/:id/rounds/:n` for entries (`isMine: false`) | `RoundDetail` |
| | `POST /leagues/:id/rounds/:n/vote` `{ first, second, third }` | 204 |
| Rounds | `GET /leagues/:id/rounds` | `RoundSummary[]` |
| Round detail | `GET /leagues/:id/rounds/:n` | `RoundDetail` (results once closed) |
| Standings | `GET /leagues/:id/standings` | `StandingsResponse` (3/2/1 points) |
| Goals tab | `GET /me/goals?period=weekly\|monthly\|quarterly\|annual` | `GoalsViewResponse` |
| | `POST /me/goals` | `Goal` (ends the current goal of the same period) |
| Goal history | `GET /goals/:id` | `GoalDetailResponse` |
| Monthly / quarterly check-in | `POST /me/checkins` (multipart or JSON: period, goalId, text, links, images) | `Checkin` |
| Profile tab | `GET /profiles/:did` | `ProfileResponse` |
| Admin awards | `POST /leagues/:id/awards` `{ subjectDid, title, description? }` | `Award` |
| Create league (stretch) | `GET /themes`, `POST /leagues` | `Theme[]`, `CreateLeagueResponse` |

Errors are `{ error, message }` with a 4xx status: `unauthorized`, `forbidden`,
`not_found`, `invalid_request`, `conflict` (already checked in / voted / a member),
`round_closed`.

Profile pictures are the person's own atproto profile avatar (`Actor.avatar`).
The mock leaves `avatar` unset; show initials until the real API fills it in.

### MCP connection renewal

The remote MCP endpoint advertises `authorization_code` and `refresh_token` in
its [authorization server metadata](https://mcp.resolutionleague.com/.well-known/oauth-authorization-server).
Use a connector that supports the issuer's refresh grant and stores the latest
refresh token when the issuer rotates it. Refresh under the existing grant.
If the issuer rejects it as expired or revoked, obtain fresh user consent for
the same scopes. App session TTL and the upstream AT Protocol session lifetime
are independent of the MCP grant.

For live acceptance, authorize a disposable account using `due-actions:read`.
Record only the advertised access duration, grant policy and pass/fail results.
Let the access token expire and confirm the client refreshes and can call
`get_my_due_actions` again with the same scope. Confirm that a write tool
remains unavailable, revoke the disposable grant and check that renewal fails.
Check the intended app logout behavior separately, then reconnect with user
consent. Review the MCP issuer's deployed policy for refresh inactivity and
absolute grant limits. Public metadata advertises grant support but omits those
durations.
