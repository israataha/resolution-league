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
