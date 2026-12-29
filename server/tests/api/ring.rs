use std::time::Duration;

use axum::http::StatusCode;
use tokio::time::{Instant, advance};

use crate::bench::Bench;

#[tokio::test(start_paused = true)]
async fn a_ring_reaches_every_other_device_on_the_channel_and_not_the_sender() {
    let bench = Bench::new();
    let sender = bench.person().await;
    let own = bench.device(&sender).await;
    let other = bench.person().await;
    let apart = bench.person().await;
    let channel = Bench::channel(1);
    let channels = [channel.clone()];
    let mut heard_by_sender = bench.listen(&sender, &channels).await;
    let mut heard_by_own = bench.listen(&own, &channels).await;
    let mut heard_by_other = bench.listen(&other, &channels).await;
    let mut heard_apart = bench.listen(&apart, &[Bench::channel(2)]).await;

    let start = Instant::now();
    assert_eq!(bench.ring(&sender, &channel).await, StatusCode::NO_CONTENT);
    // The first ring goes out at once.
    assert_eq!(heard_by_own.line().await.unwrap(), ".");
    assert_eq!(heard_by_own.line().await.unwrap(), channel);
    assert!(start.elapsed() < Duration::from_millis(10));

    let second = Duration::from_secs(1);
    assert_eq!(heard_by_other.rings(second).await, channels);
    assert!(heard_by_sender.rings(second).await.is_empty());
    assert!(heard_apart.rings(second).await.is_empty());
}

#[tokio::test(start_paused = true)]
async fn the_rings_of_one_minute_become_one_at_its_end() {
    let bench = Bench::new();
    let sender = bench.person().await;
    let other = bench.person().await;
    let channel = Bench::channel(1);
    let channels = [channel.clone()];
    let _sending = bench.listen(&sender, &channels).await;
    let mut heard = bench.listen(&other, &channels).await;
    let start = Instant::now();

    bench.ring(&sender, &channel).await;
    assert_eq!(heard.rings(Duration::from_secs(1)).await, channels);
    for _ in 0..5 {
        advance(Duration::from_secs(5)).await;
        assert_eq!(bench.ring(&sender, &channel).await, StatusCode::NO_CONTENT);
    }
    let early = Duration::from_secs(59) - start.elapsed();
    assert!(heard.rings(early).await.is_empty());
    assert_eq!(heard.rings(Duration::from_secs(2)).await, channels);
    assert!(heard.rings(Duration::from_secs(300)).await.is_empty());

    // A quiet channel rings at once again.
    bench.ring(&sender, &channel).await;
    assert_eq!(heard.rings(Duration::from_secs(1)).await, channels);
}

#[tokio::test(start_paused = true)]
async fn a_held_ring_starts_a_minute_of_its_own() {
    let bench = Bench::new();
    let sender = bench.person().await;
    let other = bench.person().await;
    let channel = Bench::channel(1);
    let channels = [channel.clone()];
    let _sending = bench.listen(&sender, &channels).await;
    let mut heard = bench.listen(&other, &channels).await;

    bench.ring(&sender, &channel).await;
    bench.ring(&sender, &channel).await;
    assert_eq!(heard.rings(Duration::from_secs(61)).await.len(), 2);
    bench.ring(&sender, &channel).await;
    assert!(heard.rings(Duration::from_secs(58)).await.is_empty());
    assert_eq!(heard.rings(Duration::from_secs(2)).await, channels);
}

#[tokio::test(start_paused = true)]
async fn a_held_ring_of_two_senders_reaches_both() {
    let bench = Bench::new();
    let first = bench.person().await;
    let second = bench.person().await;
    let channel = Bench::channel(1);
    let channels = [channel.clone()];
    let mut heard_by_first = bench.listen(&first, &channels).await;
    let mut heard_by_second = bench.listen(&second, &channels).await;
    let pause = Duration::from_secs(1);

    bench.ring(&first, &channel).await;
    assert_eq!(heard_by_second.rings(pause).await, channels);
    bench.ring(&second, &channel).await;
    bench.ring(&first, &channel).await;
    assert_eq!(
        heard_by_first.rings(Duration::from_secs(60)).await,
        channels
    );
    assert_eq!(heard_by_second.rings(pause).await, channels);
}

#[tokio::test(start_paused = true)]
async fn a_ring_carries_nothing_and_needs_a_channel_that_the_device_listens_to() {
    let bench = Bench::new();
    let key = bench.person().await;
    let second = bench.device(&key).await;
    let channel = Bench::channel(0xabc);
    let path = format!("/ring/{channel}");

    assert_eq!(bench.ring(&key, &channel).await, StatusCode::FORBIDDEN);
    let stream = bench.listen(&key, std::slice::from_ref(&channel)).await;
    // The stream of one device gives no right to another.
    assert_eq!(bench.ring(&second, &channel).await, StatusCode::FORBIDDEN);
    assert_eq!(
        bench.ring(&key, &Bench::channel(2)).await,
        StatusCode::FORBIDDEN
    );

    let response = bench
        .send(Bench::request("POST", &path, Some(&key), "hello"))
        .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    assert_eq!(Bench::text(response).await, "");

    drop(stream);
    tokio::time::sleep(Duration::from_millis(10)).await;
    assert_eq!(bench.ring(&key, &channel).await, StatusCode::FORBIDDEN);
}

#[tokio::test(start_paused = true)]
async fn a_channel_name_of_another_form_is_refused() {
    let bench = Bench::new();
    let key = bench.person().await;
    let good = Bench::channel(0xabc);
    let bad = [
        good.to_uppercase(),
        good[1..].to_owned(),
        format!("{good}0"),
        "g".repeat(48),
        "hello".to_owned(),
        String::new(),
    ];
    for name in &bad {
        let response = bench
            .listen_response(&key, std::slice::from_ref(name))
            .await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{name}");
        assert_eq!(Bench::text(response).await, "");
    }
    let _stream = bench.listen(&key, std::slice::from_ref(&good)).await;
    assert_eq!(
        bench.ring(&key, &good.to_uppercase()).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(bench.ring(&key, "hello").await, StatusCode::BAD_REQUEST);
}

#[tokio::test(start_paused = true)]
async fn a_person_rings_ten_times_in_a_minute_and_the_rest_waits() {
    let bench = Bench::new();
    let channels: Vec<String> = (0..15).map(Bench::channel).collect();
    let (sender, [_sending, mut heard]) = bench.pair(&channels).await;

    for channel in &channels {
        assert_eq!(bench.ring(&sender, channel).await, StatusCode::NO_CONTENT);
    }
    // Those that wait are merged, one for each channel.
    for channel in &channels[10..] {
        assert_eq!(bench.ring(&sender, channel).await, StatusCode::NO_CONTENT);
    }
    assert_eq!(heard.rings(Duration::from_secs(59)).await, channels[..10]);
    // The last change arrives too.
    assert_eq!(heard.rings(Duration::from_secs(2)).await, channels[10..]);
    assert!(heard.rings(Duration::from_secs(300)).await.is_empty());
}

#[tokio::test(start_paused = true)]
async fn a_second_device_shares_the_ten_rings() {
    let bench = Bench::new();
    let channels: Vec<String> = (0..11).map(Bench::channel).collect();
    let (first, [_sending, mut heard]) = bench.pair(&channels).await;
    let second = bench.device(&first).await;
    let _second = bench.listen(&second, &channels).await;

    for channel in &channels[..10] {
        bench.ring(&first, channel).await;
    }
    bench.ring(&second, &channels[10]).await;
    assert_eq!(heard.rings(Duration::from_secs(59)).await, channels[..10]);
    assert_eq!(heard.rings(Duration::from_secs(2)).await, channels[10..]);
}

#[tokio::test(start_paused = true)]
async fn a_waiting_ring_goes_out_after_the_stream_of_its_sender_ended() {
    let bench = Bench::new();
    let channels: Vec<String> = (0..11).map(Bench::channel).collect();
    let (sender, [sending, mut heard]) = bench.pair(&channels).await;

    for channel in &channels {
        bench.ring(&sender, channel).await;
    }
    drop(sending);
    assert_eq!(heard.rings(Duration::from_secs(61)).await, channels);
}

#[tokio::test(start_paused = true)]
async fn two_senders_with_one_waiting_ring_both_hear_of_the_other() {
    let bench = Bench::new();
    let channels: Vec<String> = (0..11).map(Bench::channel).collect();
    let first = bench.person().await;
    let second = bench.person().await;
    let mut heard_by_first = bench.listen(&first, &channels).await;
    let mut heard_by_second = bench.listen(&second, &channels).await;
    let shared = channels[10].clone();

    // The ring of the first on the shared channel waits for its allowance.
    for channel in &channels {
        bench.ring(&first, channel).await;
    }
    bench.ring(&second, &shared).await;
    let second_change = heard_by_first.rings(Duration::from_secs(1)).await;
    assert_eq!(second_change, std::slice::from_ref(&shared));
    let by_second = heard_by_second.rings(Duration::from_secs(125)).await;
    assert_eq!(by_second, channels);
}

#[tokio::test(start_paused = true)]
async fn the_waiting_rings_of_a_removed_person_are_dropped() {
    let bench = Bench::new();
    let channels: Vec<String> = (0..11).map(Bench::channel).collect();
    let (sender, [_sending, mut heard]) = bench.pair(&channels).await;

    // The second ring of the first channel waits for that channel, and the last two
    // wait for the allowance.
    bench.ring(&sender, &channels[0]).await;
    for channel in &channels {
        bench.ring(&sender, channel).await;
    }
    assert_eq!(heard.rings(Duration::from_secs(1)).await, channels[..9]);
    bench.app.accounts().remove(1).unwrap();
    assert!(heard.rings(Duration::from_secs(300)).await.is_empty());
}
