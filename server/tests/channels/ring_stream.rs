use std::time::Duration;

use tokio::time::advance;

use crate::bench::Bench;

#[tokio::test(start_paused = true)]
async fn a_line_holds_a_channel_name_and_nothing_else_and_a_dot_every_30_s() {
    let bench = Bench::new();
    let sender = bench.person().await;
    let other = bench.person().await;
    let channel = Bench::channel(0xfeed);
    let channels = [channel.clone()];
    let _sending = bench.listen(&sender, &channels).await;
    let response = bench.listen_response(&other, &channels).await;
    assert_eq!(
        response.headers()["content-type"],
        "text/plain; charset=utf-8"
    );
    assert_eq!(response.headers()["cache-control"], "no-store");
    let mut heard = crate::line_reader::LineReader::new(response.into_body());

    let start = tokio::time::Instant::now();
    assert_eq!(heard.line().await.unwrap(), ".");
    bench.ring(&sender, &channel).await;
    assert_eq!(heard.line().await.unwrap(), channel);
    assert_eq!(heard.line().await.unwrap(), ".");
    assert_eq!(start.elapsed(), Duration::from_secs(30));
    assert_eq!(heard.line().await.unwrap(), ".");
    assert_eq!(start.elapsed(), Duration::from_secs(60));
}

#[tokio::test(start_paused = true)]
async fn the_stream_of_a_removed_person_ends_within_5_s() {
    let bench = Bench::new();
    let removed = bench.person().await;
    let stays = bench.person().await;
    let channels = [Bench::channel(1)];
    let mut ended = bench.listen(&removed, &channels).await;
    let mut open = bench.listen(&stays, &channels).await;

    bench.app.accounts().remove(1).unwrap();
    // A ring between the removal and the next check is not passed on.
    bench.ring(&stays, &channels[0]).await;
    assert!(ended.rings(Duration::from_secs(5)).await.is_empty());
    assert!(ended.ends_within(Duration::ZERO).await);
    assert!(!open.ends_within(Duration::from_secs(60)).await);
}

#[tokio::test(start_paused = true)]
async fn a_slow_reader_is_dropped_and_holds_up_nobody() {
    let bench = Bench::new();
    let channels: Vec<String> = (0..100).map(Bench::channel).collect();
    let mut senders = Vec::new();
    for own in channels.chunks(10) {
        let key = bench.person().await;
        let stream = bench.listen(&key, own).await;
        senders.push((key, stream, own));
    }
    let slow = bench.person().await;
    let quick = bench.person().await;
    let mut unread = bench.listen(&slow, &channels).await;
    let mut read = bench.listen(&quick, &channels).await;

    for _ in 0..3 {
        for (key, _, own) in &senders {
            for channel in own.iter() {
                bench.ring(key, channel).await;
            }
        }
        assert_eq!(read.rings(Duration::from_secs(1)).await, channels);
        advance(Duration::from_secs(60)).await;
    }
    let late = unread.rings(Duration::from_secs(1)).await;
    assert!(late.len() < 200, "{}", late.len());
    assert!(unread.ends_within(Duration::ZERO).await);
    // What the server dropped no longer counts as listening.
    let response = bench.ring(&slow, &channels[0]).await;
    assert_eq!(response, axum::http::StatusCode::FORBIDDEN);
}
