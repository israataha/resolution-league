// Integration test compiled inside the reference Group Host's test harness.
mod common;

use atproto::space::COMMIT_MAC;
use atproto::space_auth::{self, Kind, Make};
use atproto::{Curve, Keypair};
use common::groups::{auth, get, people, post, start_group};
use common::members::{Session, membership, role};
use common::oauth::as_group;
use common::spaces::{Authority, Syncer, now, read, signed};
use common::{Running, start};
use serde_json::json;

async fn lists_group(h: &Running, person: &Authority, group: &str) -> bool {
    let method = "org.atgrp.internal.getActorGroups";
    let (status, page) = get(
        h,
        method,
        &format!("actor={}", person.did),
        &[auth(h, person, method)],
    )
    .await;
    assert_eq!(status, 200);
    page["groups"]
        .as_array()
        .unwrap()
        .iter()
        .any(|g| g["did"] == group)
}

async fn issue(h: &Running, who: &Authority, group: &str, space: &str) -> Result<Syncer, u16> {
    let key = Keypair::generate(Curve::P256);
    let audience = format!("{group}#atproto_pds");
    let claims = Make {
        iss: &who.did,
        sub: space,
        aud: Some(&audience),
        ..Make::default()
    };
    let delegation = space_auth::create(Kind::Delegation, &claims, &who.key, now()).unwrap();
    let (status, issued) = post(
        h,
        "com.atproto.space.authorizeSpaceSync",
        &json!({
            "space":space, "delegationToken":delegation, "credentialKey":key.public().did_key()
        }),
        &[],
    )
    .await;
    if status != 200 {
        return Err(status);
    }
    Ok(Syncer {
        key,
        credential: issued["credential"].as_str().unwrap().into(),
    })
}

async fn direct_read(h: &Running, reader: &Syncer, group: &str, space: &str) -> u16 {
    let kem = h
        .host
        .store
        .account(group)
        .unwrap()
        .unwrap()
        .kem
        .public()
        .did_key();
    let (headers, _) = signed(reader, group, &kem, COMMIT_MAC);
    read(
        h,
        "com.atproto.space.getLatestCommit",
        &format!("space={space}&repo={group}"),
        &headers,
    )
    .await
    .status
}

#[tokio::test]
async fn invite_requires_group_membership_and_opt_in() {
    let h = start(&[], false).await;
    let [owner, member, outsider] = people(&h).await;
    let group = start_group(
        &h,
        &owner,
        json!({"handle": "riders.groups.test", "displayName":"Readers"}),
    )
    .await;
    let admin = Session::runs(&h, &owner, &group).await;
    let participant = "league-reading";
    common::members::keep(
        &h,
        &group,
        "membership",
        &member.did,
        membership(&["member"]),
    )
    .await;
    assert_eq!(
        admin
            .create(&h, "role", participant, role(participant))
            .await
            .status,
        200
    );
    let kind = "com.resolutionleague.league";
    let space = format!("at:space/{group}/{kind}/reading");
    let created = as_group(&h, &owner, &group, &space, "com.atproto.space.createSpace", Some(&json!({
        "spaceType":kind, "skey":"reading", "policy":{"$type":"org.atgrp.policy","publicRead":false,
        "grants":[{"role":participant,"read":true,"write":true}]}
    }))).await;
    assert_eq!(created.status, 200, "{}", created.body);
    assert!(lists_group(&h, &member, &group).await);
    assert!(!lists_group(&h, &outsider, &group).await);
    assert!(issue(&h, &member, &group, &space).await.is_err());
    assert!(issue(&h, &outsider, &group, &space).await.is_err());

    // Simulate the participant accepting, followed by the steward applying that decision.
    assert_eq!(
        admin
            .put(
                &h,
                "membership",
                &member.did,
                membership(&["member", participant])
            )
            .await
            .status,
        200
    );
    let issued = issue(&h, &member, &group, &space).await.unwrap();
    assert_eq!(direct_read(&h, &issued, &group, &space).await, 200);
    assert_eq!(
        admin.delete(&h, "membership", &member.did).await.status,
        200
    );
    assert!(!lists_group(&h, &member, &group).await);
    assert!(issue(&h, &member, &group, &space).await.is_err());
    assert!(matches!(
        direct_read(&h, &issued, &group, &space).await,
        401 | 403 | 404
    ));
}
