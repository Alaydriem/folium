use axum::http::StatusCode;

use crate::bench::Bench;

#[tokio::test(start_paused = true)]
async fn a_request_over_8_kb_is_refused() {
    let bench = Bench::new();
    let key = bench.person().await;
    let long = " ".repeat(8 * 1024);

    let body = format!(r#"{{"channels":[]}}{long}"#);
    let response = bench
        .send(Bench::request("POST", "/listen", Some(&key), &body))
        .await;
    assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);

    let mut request = Bench::request("POST", "/device-code", Some(&key), "");
    request
        .headers_mut()
        .insert("X-Padding", "a".repeat(8 * 1024).parse().unwrap());
    let response = bench.send(request).await;
    assert_eq!(
        response.status(),
        StatusCode::REQUEST_HEADER_FIELDS_TOO_LARGE
    );
}

#[tokio::test(start_paused = true)]
async fn the_list_of_100_channels_fits() {
    let bench = Bench::new();
    let key = bench.person().await;
    let channels: Vec<String> = (0..100).map(Bench::channel).collect();
    let _stream = bench.listen(&key, &channels).await;
}
