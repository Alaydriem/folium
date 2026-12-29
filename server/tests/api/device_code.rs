use std::time::{Duration, SystemTime};

use axum::http::StatusCode;

use crate::bench::Bench;

#[tokio::test(start_paused = true)]
async fn a_person_has_at_most_ten_devices() {
    let bench = Bench::new();
    let first = bench.person().await;
    for _ in 0..9 {
        bench.device(&first).await;
    }

    let full = bench.device_code(&first).await;
    assert_eq!(full.status(), StatusCode::CONFLICT);
    // A code made before the person was full is refused too.
    let code = bench
        .app
        .invites()
        .device_code(Bench::first_device(), SystemTime::now())
        .unwrap();
    let refused = bench.join_from(1, &code.to_string()).await;
    assert_eq!(refused.status(), StatusCode::CONFLICT);
}

#[tokio::test(start_paused = true)]
async fn a_device_code_is_old_after_ten_minutes_and_only_the_newest_works() {
    let bench = Bench::new();
    bench.person().await;
    let invites = bench.app.invites();
    let ago = |seconds| SystemTime::now() - Duration::from_secs(seconds);

    let old = invites
        .device_code(Bench::first_device(), ago(601))
        .unwrap();
    let response = bench.join_from(1, &old.to_string()).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    let first = invites.device_code(Bench::first_device(), ago(0)).unwrap();
    let second = invites
        .device_code(Bench::first_device(), ago(540))
        .unwrap();
    let replaced = bench.join_from(1, &first.to_string()).await;
    assert_eq!(replaced.status(), StatusCode::FORBIDDEN);
    let taken = bench.join_from(1, &second.to_string()).await;
    assert_eq!(taken.status(), StatusCode::OK);
}
