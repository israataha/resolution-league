# Group league access rehearsal

Run against a disposable checkout of bluesky-social/group-host at commit
`8de8b58f5ae78416daa6682f910f1e92126ae4b1`. Copy `resolution_league.rs` into
that checkout's `crates/group-host/tests/` and run
`cargo test -p group-host --test resolution_league` there. The harness starts
an isolated HTTP host and fixture identities. It exercises the host's own repo.
Revocation propagation to another writer's PDS needs a separate rehearsal.

The test uses a separate role per league and an explicit steward write to
represent acceptance. The app must still collect that acceptance and arrange
a group-authorized role assignment. Preserve concurrent role changes and
never create a group membership as a side effect of joining a league.

The API directory endpoint accepts an authenticated GET at `/me/groups`.
Configure `GROUP_HOST_ORIGIN` and `GROUP_HOST_AUDIENCE` together for a verified
host. The OAuth client then requests the host-specific discovery scope on
sign-in. The endpoint lists the session owner's groups without joining any.
A configured host becoming unavailable is reported as a failed lookup.

The app’s Find a league screen searches the configured host’s public directory.
The Grain host’s public DID document advertises
`https://groups.grain.social` as the endpoint for
`did:web:groups.grain.social#atgrp`. Confirm the intended host before applying
Worker settings. A member who signed in before discovery was enabled needs to
sign in again to consent to the host-specific discovery scope.

For live acceptance, use a disposable group and an authorized member and
non-member. Check public handle search and links, verify that each account
sees only its own memberships, and confirm that an expired or logged-out app
session must sign in again. The opt-in role test in this directory covers
the Group Host repo. Application consent, steward role assignment, and
cross-PDS revocation still need implementation or acceptance as described above.
