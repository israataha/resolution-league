# Resolution League: handoff

Everything we made for the Web Dev Challenge, in one place.

| Folder | Who | What |
| --- | --- | --- |
| `app/` | Israa | Brand assets, the API contract, and the animated splash component for the Expo app. Start with `app/README.md`. |
| `api/` | Brittany | The API: contract, mock server (Cloudflare Worker), smoke tests, and the plan to move to atproto Spaces. Start with `api/README.md`. |

## Links

- Plan, contract and lexicons (whiteboard): https://claude.ai/artifact/TvxAcNUzPapeXq1zwAsxFU
- Screen designs (design canvas, clickable in Play): https://claude.ai/artifact/8fnTPb1zhXQBsNY4thEWrg

## The one file you share

`app/src/api/contract.ts` and `api/src/contract.ts` are the same file. It is the
source of truth for every endpoint and response shape. When it changes, copy it
to both places (or move it into a shared package later).

## How the two halves meet

1. Brittany runs the mock: `cd api && npm install && npm run dev` (or `npm run deploy` for a public URL).
2. Israa points the app at that URL and builds every screen against the mock data.
3. Brittany swaps mock handlers for real Spaces-backed ones, one route at a time,
   without changing `contract.ts`. The app keeps working the whole way.

## Still to decide

- Who owns each league's Space (creator, an Atmosphere Group, or one app account).
- The round schedule and time zone (the mock uses: check-ins due Sunday 9pm UTC, voting until Wednesday 9pm UTC).
- Whether awards are copied to the winner's public repo so profiles show them outside the league.
- Where "Get an Atmosphere account" links to.
