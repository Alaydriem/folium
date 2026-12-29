use std::time::{Duration, SystemTime};

use axum::http::StatusCode;
use tokio::time::advance;

use crate::bench::Bench;

#[tokio::test(start_paused = true)]
async fn no_key_a_wrong_key_and_a_removed_person_get_401_everywhere() {
    let bench = Bench::new();
    let key = bench.person().await;
    let channel = Bench::channel(1);
    let routes = [
        ("POST", "/device-code".to_owned(), ""),
        ("POST", "/listen".to_owned(), r#"{"channels":[]}"#),
        ("POST", format!("/ring/{channel}"), ""),
        ("DELETE", "/me".to_owned(), ""),
    ];
    let wrong = "0".repeat(64);
    for (method, path, body) in &routes {
        for bad in [None, Some(wrong.as_str()), Some("")] {
            let response = bench.send(Bench::request(method, path, bad, body)).await;
            assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{path}");
        }
    }

    bench.app.accounts().remove(1).unwrap();
    for (method, path, body) in &routes {
        let response = bench
            .send(Bench::request(method, path, Some(&key), body))
            .await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{path}");
    }
}

#[tokio::test(start_paused = true)]
async fn the_open_codes_of_a_removed_person_and_of_a_device_that_left_are_refused() {
    let bench = Bench::new();
    let key = bench.person().await;
    let invites = bench.app.invites();
    let open = invites
        .device_code(Bench::first_device(), SystemTime::now())
        .unwrap();
    bench.app.accounts().remove(1).unwrap();
    let refused = bench.join_from(1, &open.to_string()).await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    drop(key);

    // The person stays, with the other device, but the code goes.
    let first = bench.person().await;
    let second = bench.device(&first).await;
    let made = Bench::text(bench.device_code(&second).await).await;
    let made: serde_json::Value = serde_json::from_str(&made).unwrap();
    bench
        .send(Bench::request("DELETE", "/me", Some(&second), ""))
        .await;
    let refused = bench.join_from(1, made["code"].as_str().unwrap()).await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    assert_eq!(bench.app.accounts().people().unwrap()[0].devices, 1);
}

#[tokio::test(start_paused = true)]
async fn a_code_works_once_and_is_easy_to_type() {
    let bench = Bench::new();
    let code = bench.invite();
    assert_eq!(code.len(), 14);
    let typed = format!(" {} ", code.to_lowercase().replace('-', ""));

    assert_eq!(bench.join_from(1, &typed).await.status(), StatusCode::OK);
    assert_eq!(
        bench.join_from(1, &code).await.status(),
        StatusCode::FORBIDDEN
    );
}

#[tokio::test(start_paused = true)]
async fn an_old_code_is_refused() {
    let bench = Bench::new();
    let day = Duration::from_secs(24 * 60 * 60);
    let before = SystemTime::now() - day - Duration::from_secs(1);
    let (_, old) = bench.app.invites().invite(before).unwrap();
    let (_, fresh) = bench
        .app
        .invites()
        .invite(SystemTime::now() - day + Duration::from_secs(60))
        .unwrap();

    let refused = bench.join_from(1, &old.to_string()).await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    assert_eq!(Bench::text(refused).await, "");
    let taken = bench.join_from(1, &fresh.to_string()).await;
    assert_eq!(taken.status(), StatusCode::OK);
}

#[tokio::test(start_paused = true)]
async fn ten_wrong_codes_in_a_minute_close_the_door_for_that_address_for_15_minutes() {
    let bench = Bench::new();
    for _ in 0..10 {
        let response = bench.join_from(7, "AAAA-AAAA-AAAA").await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }
    let code = bench.invite();

    let closed = bench.join_from(7, &code).await;
    assert_eq!(closed.status(), StatusCode::TOO_MANY_REQUESTS);
    advance(Duration::from_secs(15 * 60 - 1)).await;
    let closed = bench.join_from(7, &code).await;
    assert_eq!(closed.status(), StatusCode::TOO_MANY_REQUESTS);
    advance(Duration::from_secs(2)).await;
    assert_eq!(bench.join_from(7, &code).await.status(), StatusCode::OK);
}

#[tokio::test(start_paused = true)]
async fn the_door_counts_one_minute_and_each_address_alone() {
    let bench = Bench::new();
    for _ in 0..9 {
        bench.join_from(7, "nonsense").await;
    }
    advance(Duration::from_secs(61)).await;
    for _ in 0..9 {
        bench.join_from(7, "nonsense").await;
    }
    let code = bench.invite();
    assert_eq!(bench.join_from(7, &code).await.status(), StatusCode::OK);

    bench.join_from(7, "nonsense").await;
    let code = bench.invite();
    assert_eq!(bench.join_from(8, &code).await.status(), StatusCode::OK);
    let closed = bench.join_from(7, &code).await;
    assert_eq!(closed.status(), StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test(start_paused = true)]
async fn the_address_of_a_header_counts_only_behind_a_proxy() {
    for (bench, after) in [
        (Bench::new(), StatusCode::TOO_MANY_REQUESTS),
        (Bench::behind_proxy(), StatusCode::OK),
    ] {
        let wrong = |from: &str| {
            let mut request = Bench::request("POST", "/join", None, r#"{"code":"x"}"#);
            request
                .headers_mut()
                .insert("X-Forwarded-For", from.parse().unwrap());
            request
        };
        // The caller writes the first address, the proxy adds the last.
        for i in 0..10 {
            bench
                .send(wrong(&format!("203.0.113.{i}, 198.51.100.1")))
                .await;
        }
        let code = bench.invite();
        let mut request = Bench::request("POST", "/join", None, &format!(r#"{{"code":"{code}"}}"#));
        request
            .headers_mut()
            .insert("X-Forwarded-For", "198.51.100.2".parse().unwrap());
        assert_eq!(bench.send(request).await.status(), after);
    }
}

#[tokio::test(start_paused = true)]
async fn a_full_memory_of_addresses_shuts_out_nobody_new() {
    let bench = Bench::behind_proxy();
    let from = |number: u32, code: &str| {
        let body = format!(r#"{{"code":"{code}"}}"#);
        let mut request = Bench::request("POST", "/join", None, &body);
        let address = std::net::Ipv4Addr::from(number).to_string();
        request
            .headers_mut()
            .insert("X-Forwarded-For", address.parse().unwrap());
        request
    };
    for _ in 0..10 {
        bench.send(from(1, "x")).await;
    }
    for number in 2..=10_000 {
        bench.send(from(number, "x")).await;
    }
    // An address that the server cannot count is let in all the same.
    let code = bench.invite();
    let unknown = bench.send(from(20_000, &code)).await;
    assert_eq!(unknown.status(), StatusCode::OK);
    // One that was closed before stays closed.
    let code = bench.invite();
    let closed = bench.send(from(1, &code)).await;
    assert_eq!(closed.status(), StatusCode::TOO_MANY_REQUESTS);
}
