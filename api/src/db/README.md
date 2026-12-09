# App database (Cloudflare D1)

Everything the API stores itself. User data (leagues, goals, check-ins, awards) lives in atproto Spaces; this database holds only what must not be on atproto, plus indexes so lists do not fan out to every PDS.

| Kind | Tables | Rebuildable? |
| --- | --- | --- |
| Authoritative, never on atproto | `ballots`, `invites` | No. Back these up. |
| Authoritative app state | `leagues` (index), `league_members`, `round_schedules` | No (schedules and invites are app-only). |
| Index / cache of atproto records | `goals_index`, `checkins_index`, `awards_index`, `actors` | Yes. `resetIndex(db)` empties them. |

No authoritative table points at an index table (ballots hold check-in ids without a foreign key), so the index can be dropped and refilled at any time.

## Wire it up

Add to `wrangler.jsonc` (owned by someone else):

```jsonc
"d1_databases": [
  { "binding": "DB", "database_name": "resolution-league", "database_id": "<from wrangler d1 create>", "migrations_dir": "migrations" }
]
```

```sh
npx wrangler d1 create resolution-league                       # once; paste database_id above
npx wrangler d1 migrations apply resolution-league --local     # local dev (wrangler dev)
npx wrangler d1 migrations apply resolution-league --remote    # deploy
```

In the Worker: `import { fromD1 } from './db'; const db = fromD1(env.DB);` then call the repository functions. Add `DB: D1Database` to the `Env` type.

## Layout

- `types.ts`: the `Db` interface (the D1 slice we use: `prepare().bind().all/first/run()` and `batch()`), `DbConflictError` / `DbNotFoundError`, helpers.
- `rows.ts`: row types and row <-> contract mappers.
- `leagues.ts` (leagues, members, join, open search), `invites.ts`, `rounds.ts` (schedules, round timing, schedule validation), `ballots.ts`, `records.ts` (goals, check-ins, awards index), `actors.ts`.
- `node-sqlite.ts`: test-only adapter over `node:sqlite`. `npm run test:db` applies `migrations/*.sql` in order and runs the same repository code.

## Conventions

- Timestamps are ISO 8601 UTC text; booleans 0/1.
- Writes that must be atomic use `db.batch([...])` (one transaction on D1): `insertLeague`, `joinLeague` (member row + `member_count` + invite use), `setGoal` (end current + insert new).
- Uniqueness is enforced by the schema, not by read-then-write: `ballots` PK (league, round, voter), `checkins_one_per_round`, `goals_one_current`, `league_members` PK, `invites.code`. Repositories turn violations into `DbConflictError` (HTTP 409 `conflict`); a missing league (foreign key) or an unknown / expired / other-league invite becomes `DbNotFoundError`.
- Not checked here, so the handler must: that the caller is a member or admin, that an open league is `visibility = 'open'` when joined without an invite, that ballot ids are real check-ins from other authors in that round, that a round is in the right phase, and `validateSchedule` before `setSchedule`.
