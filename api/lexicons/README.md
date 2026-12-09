# Lexicons

`com.resolutionleague.*`, one JSON file per NSID under `com/resolutionleague/`.

| NSID | Kind | Where it lives |
| --- | --- | --- |
| `league` | space type (`type: "space"`, lists the collections below) | the league Space itself, created by the league creator |
| `leagueInfo` | record, key `self` | creator's repo, in the league Space |
| `membership` | record, key `self` | each member's repo, in the league Space |
| `goal` | record, key `tid` | member's repo, in the league Space (shared goals) or their personal Space (private goals) |
| `checkin` | record, key `tid` | member's repo, in the league Space (weekly) or their personal Space (monthly, quarterly) |
| `award` | record, key `tid` | the admin's repo in the league Space, and a copy in the winner's personal Space |

The league Space type and the league's details record cannot share one NSID, so the Space type is `com.resolutionleague.league` and the record is `com.resolutionleague.leagueInfo`.

The personal Space type is `com.resolutionleague.personal` (see `src/auth/spaces.ts`). It has no lexicon file yet; when you publish, add a `type: "space"` one listing `goal`, `checkin` and `award`.

Until these are published, writes use `validate: false` (the PDS cannot resolve them). Proof photos are blobs: there is no space-specific upload method, so they go through `com.atproto.repo.uploadBlob` and are then named by a `checkin` record (see `src/records/blobs.ts`).

## Publishing

Needed before a PDS can validate these records or name the Space type on consent screens.

The NSIDs assume the domain `resolutionleague.com`, which is not registered yet. For the final domain, rename the NSIDs to match: the authority is the NSID without its last segment, reversed (`com.resolutionleague.goal` -> `resolutionleague.com`).

1. Pick the account that will own the lexicons and note its DID.
2. Add a DNS TXT record named `_lexicon.resolutionleague.com` (or `_lexicon.<final domain>`) with the value `did=did:plc:yourdid`.
3. Publish each lexicon as a `com.atproto.lexicon.schema` record in that account's repo, with the NSID as the record key. The `goat` CLI can do this for the folder (`goat lex publish lexicons/`), or write them with `com.atproto.repo.putRecord`.
4. Check with `goat lex resolve com.resolutionleague.checkin`.

After that, remove `validate: false` from the writes in `src/records`.
