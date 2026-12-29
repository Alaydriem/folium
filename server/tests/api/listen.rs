use std::time::Duration;

use axum::http::StatusCode;
use tokio::time::advance;

use crate::bench::Bench;

#[tokio::test(start_paused = true)]
async fn a_person_has_at_most_100_channels_over_all_devices() {
    let bench = Bench::new();
    let first = bench.person().await;
    let second = bench.device(&first).await;
    let channels: Vec<String> = (0..101).map(Bench::channel).collect();

    let too_many = bench.listen_response(&first, &channels).await;
    assert_eq!(too_many.status(), StatusCode::TOO_MANY_REQUESTS);
    let _one = bench.listen(&first, &channels[..60]).await;
    let over = bench.listen_response(&second, &channels[60..]).await;
    assert_eq!(over.status(), StatusCode::TOO_MANY_REQUESTS);
    // The same channels on two devices count once.
    let _two = bench.listen(&second, &channels[..100]).await;

    let other = bench.person().await;
    let _three = bench.listen(&other, &channels[1..101]).await;
}

#[tokio::test(start_paused = true)]
async fn a_new_connection_does_not_give_100_more_channels_at_once() {
    let bench = Bench::new();
    let key = bench.person().await;
    let first: Vec<String> = (0..100).map(Bench::channel).collect();
    let next: Vec<String> = (100..200).map(Bench::channel).collect();

    drop(bench.listen(&key, &first).await);
    tokio::time::sleep(Duration::from_millis(10)).await;
    let refused = bench.listen_response(&key, &next).await;
    assert_eq!(refused.status(), StatusCode::TOO_MANY_REQUESTS);
    // The same ones are welcome back at once.
    drop(bench.listen(&key, &first).await);
    tokio::time::sleep(Duration::from_millis(10)).await;
    advance(Duration::from_secs(61)).await;
    let _stream = bench.listen(&key, &next).await;
}

#[tokio::test(start_paused = true)]
async fn a_new_stream_of_a_device_ends_the_one_before() {
    let bench = Bench::new();
    let key = bench.person().await;
    let other = bench.person().await;
    let channel = Bench::channel(1);
    let channels = [channel.clone()];
    let mut old = bench.listen(&key, &channels).await;
    let mut new = bench.listen(&key, &channels).await;
    assert!(old.ends_within(Duration::from_secs(1)).await);
    drop(old);

    let _sending = bench.listen(&other, &channels).await;
    bench.ring(&other, &channel).await;
    assert_eq!(new.rings(Duration::from_secs(1)).await, channels);
    assert_eq!(bench.ring(&key, &channel).await, StatusCode::NO_CONTENT);
}
