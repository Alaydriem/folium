use std::time::Duration;

use axum::http::StatusCode;

use crate::bench::Bench;

#[tokio::test(start_paused = true)]
async fn leaving_ends_this_device_and_the_person_with_the_last_one() {
    let bench = Bench::new();
    let first = bench.person().await;
    let second = bench.device(&first).await;
    let channels = [Bench::channel(1)];
    let mut stream = bench.listen(&first, &channels).await;

    let left = bench
        .send(Bench::request("DELETE", "/me", Some(&first), ""))
        .await;
    assert_eq!(left.status(), StatusCode::NO_CONTENT);
    assert!(stream.ends_within(Duration::from_secs(5)).await);
    let gone = bench.device_code(&first).await;
    assert_eq!(gone.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(bench.app.accounts().people().unwrap().len(), 1);

    bench
        .send(Bench::request("DELETE", "/me", Some(&second), ""))
        .await;
    assert!(bench.app.accounts().people().unwrap().is_empty());
}
