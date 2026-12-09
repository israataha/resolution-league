# Resolution League API

The API for the Resolution League app. Today this repo serves a **mock** of
every endpoint so the Expo app can be built against it right away. Next, each
mock handler gets replaced with a real one backed by atproto Spaces.

- `src/contract.ts`: the contract. Every request and response type, shared with the app.
- `src/mock/`: the mock API (Hono on Cloudflare Workers) with sample data that matches the mockups.
- `scripts/smoke.ts`: calls every route and checks the main flows.

## Run it

```sh
npm install
npm run dev        # wrangler dev, serves http://localhost:8787 (mock mode)
npm run smoke      # every route, no server needed
npm run typecheck
npm run deploy     # deploys the mock to your Cloudflare account
```

From the iOS simulator `http://localhost:8787` works. From the Android emulator use
`http://10.0.2.2:8787`. Deploying gives a `*.workers.dev` URL that works from a phone.

**Auth in the mock:** send `Authorization: Bearer <anything>` and you are the
sample user `you.bsky.social`. The login flow works too: `POST /auth/login`
returns an `authorizeUrl` that redirects straight to your `redirectUri` with
`?token=mock-session-token`.

**State:** joins, check-ins, votes, goals and awards change in-memory data. It
resets whenever the Worker restarts.

**The clock:** the mock pins "now" to Tuesday noon UTC of the current week, so
the sample leagues always look like the mockups:

| League | Your state |
| --- | --- |
| Reading League (quarter, themed, 13 rounds) | Week 3 is open; you have not checked in. Week 2 is in voting; you already voted. |
| Run Club (month, own goals, 4 rounds) | Week 2 is in voting and you have not voted, so the CTA is `vote`. |
| 2027 Writers (annual, you are admin) | Week 1 checked in, CTA `done`. Try `POST /leagues/writers27/awards`. |
| Move Every Day: November | Finished; shows on your profile with a final rank and an award. |

Invite codes to try: `runclub-sam` (you are already in it), `sunrise-sam` (join it).

## Real sign-in (build step 1)

Sign-in and sessions are real; every other route is still the mock until its handler is replaced. It all runs in the same Cloudflare Worker, switched by `AUTH_MODE`.

```sh
npm run dev         # AUTH_MODE=mock: any bearer token works (use this for building screens)
npm run dev:real    # AUTH_MODE=atproto: real sign-in on http://127.0.0.1:8787
npm test            # smoke test + sign-in flow test (fake atproto client)
npm run keygen      # prints a signing key (JWK) for the confidential OAuth client
```

- `src/auth/atproto.ts`: atproto OAuth client built on the core `@atproto/oauth-client` (the Node wrapper does not run in Workers). DPoP and PAR are on. Locally it is a public loopback client; with `ATPROTO_SIGNING_JWK` set it is a confidential client (`private_key_jwt`) and publishes its public key at `/oauth/jwks.json`. Handles resolve through the public AppView.
- `src/auth/routes.ts`: `POST /auth/login`, `GET /auth/callback`, `POST /auth/logout`, `GET /me`, `/oauth-client-metadata.json`, plus the `requireSession` middleware. In `atproto` mode every route except sign-in, invite previews and health needs a **real** session token; the mock handlers then answer with the sample user's data.
- `src/do/oauth-state.ts`: a SQLite-backed Durable Object holding app sessions, pending sign-ins and the people's PDS OAuth sessions. Everything has an expiry; `take` reads and deletes in one step.
- Sessions: the app gets an opaque token (30 days) after the OAuth callback. The person's PDS session is stored separately for 100 days and shared by their devices, so logging out of one device does not sign out the others.
- `redirectUri` must be `resolutionleague://...`. `exp://` and `http://localhost` are accepted only when the API itself runs on `http://127.0.0.1`.
- Scope is `atproto` plus the personal-Space scope (`PERSONAL_SPACE_SCOPE` in `src/auth/spaces.ts`). Add `repo:` and league-Space scopes in `src/auth/atproto.ts` as features land; people then sign in again.
- **Private Space on first sign-in** (`src/auth/spaces.ts`), built from the published lexicons (`com.atproto.space.getSpace` / `createSpace`, `com.atproto.personalspace.policy`): space type `com.resolutionleague.personal`, key `self`, at `at:space/<did>/com.resolutionleague.personal/self`. It looks the Space up and creates it only on `SpaceNotFound`. If the PDS refuses on scope it is skipped, and it never blocks sign-in (errors are logged). The PDS rewrites the scope it grants (drops default actions, resolves `self`), so never compare scope strings.
- Known gap: the refresh lock is per isolate. Add a Durable Object lock so two isolates cannot refresh one session at once (a double refresh can revoke it).

### Verified

- Against `pds.crate.social` with the demo accounts: Space creation, a shared member Space where both accounts write to their own repos, and a full sign-in through the Worker (`wrangler dev`): login, consent, code exchange, `GET /me`, logout.
- Not yet verified: reading other members' records (delegation token, space credential, signed reads), and anything on a deployed URL.

### Deploying (not done yet)

1. Set `APP_ORIGIN` in `wrangler.jsonc` to the final https origin, and `AUTH_MODE` to `atproto`. The origin is the OAuth client's identity, so changing it signs everyone out.
2. `npm run keygen | npx wrangler secret put ATPROTO_SIGNING_JWK` (never paste the key anywhere else).
3. `npm run deploy`, then check `/health`, `/oauth-client-metadata.json` and `/oauth/jwks.json`, and sign in with a demo account.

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

## From mock to Spaces: the build map

Do these in order. Each step swaps real handlers in for mock ones without
changing `contract.ts`, so the app keeps working throughout.

1. **Sign-in and sessions.** atproto OAuth as a confidential client. Store
   OAuth state, sessions and the DPoP key in a SQLite-backed Durable Object;
   keep the signing key in a Worker secret. Tabhoard's setup in agent-app-kit
   (`guides/hosting.md`) is the template. Real routes: `/auth/*`, `/me`.
   On first sign-in, create the person's private Space
   (`personalspace` policy, `literal:self` key).
2. **App database (D1).** Tables for leagues index, members, rounds config,
   ballots, invites and a check-in/goal index. Ballots and invite codes only
   ever live here.
3. **League Spaces.**
   The creator owns the Space. Creating or seeding a league makes it; joining adds the member.
   Real routes: `/leagues`, `/leagues/:id`, `/leagues/:id/join`, `/invites/*`.
4. **Records.** Publish the `com.resolutionleague.*` lexicons (league,
   membership, goal, checkin, award). Goals and weekly check-ins are written
   to the league Space in the member's repo; private goals and monthly /
   quarterly check-ins to their private Space. Proof photos go up as blobs;
   test that a non-member can't read them. Real routes: `/me/goals`,
   `/goals/:id`, the check-in routes.
5. **Sync into D1.** Follow the league Spaces (the Spaces Jetstream variant or
   the sync guide) so lists, `submitted` flags and rounds read from D1 instead
   of fanning out to every PDS.
6. **Rounds, votes, standings.** Pure functions over D1: round status from
   `startsAt` and the per-round schedule (admin-set, else defaults), ballot validation, 3/2/1 scoring. Real routes:
   rounds, vote, standings.
7. **Awards and profiles.** Award records in the league Space, copied to the winner's private Space; the profile
   reads them plus the person's Bluesky profile picture.
8. **Stretch:** MCP server over the same handlers, so people can check in and
   vote from their own agent.

## Decisions

- **Space ownership:** each league's Space belongs to the person who created the league.
- **Round schedule:** a round is one week. The league admin chooses, per round, when check-ins are due and when voting closes (`PUT .../schedule`), so times can differ from week to week. Voting opens when check-ins close, and the chosen times apply to the whole round. Rounds the admin hasn't scheduled use the defaults: check-ins due Sunday 9pm UTC, voting closes the following Wednesday 9pm UTC. In D1, store the two timestamps per `(league, round)`.
- **Awards:** written to the league Space and copied to the winner's own *private* Space (not their public repo), and the profile reads them from there.
- **"Get an Atmosphere account"** links to https://bsky.app (`src/constants/links.ts` in the app).
