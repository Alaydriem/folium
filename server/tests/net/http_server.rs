use std::time::Duration;

use folium_server::net::Bounds;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpSocket;
use tokio::time::{Instant, sleep, timeout};

use crate::bench::Bench;
use crate::wire::Wire;

const SHORT: Duration = Duration::from_millis(400);

#[tokio::test]
async fn half_a_head_and_silence_are_closed() {
    let wire = Wire::open(
        Bounds {
            head_wait: SHORT,
            ..Wire::wide()
        },
        false,
    )
    .await;

    let mut half = wire.connect().await;
    half.write_all(b"POST /join HTTP/1.1\r\nHo").await.unwrap();
    let mut silent = wire.connect().await;
    Wire::read_to_end(&mut half).await;
    Wire::read_to_end(&mut silent).await;
}

#[tokio::test]
async fn a_head_that_comes_byte_by_byte_is_closed() {
    let wire = Wire::open(
        Bounds {
            head_wait: SHORT,
            ..Wire::wide()
        },
        false,
    )
    .await;
    let mut socket = wire.connect().await;
    let start = Instant::now();

    for byte in b"POST /join HTTP/1.1\r\nHost: a-long-name\r\n" {
        if socket.write_all(&[*byte]).await.is_err() {
            break;
        }
        sleep(Duration::from_millis(100)).await;
    }
    assert!(start.elapsed() < Duration::from_secs(3));
}

#[tokio::test]
async fn a_kept_connection_is_closed_when_it_stays_silent() {
    let wire = Wire::open(
        Bounds {
            head_wait: SHORT,
            ..Wire::wide()
        },
        false,
    )
    .await;
    let key = wire.person().await;
    let mut socket = wire.connect().await;
    let request = Wire::request("/device-code", Some(&key), "");

    Wire::exchange(&mut socket, &request, "\"}").await;
    Wire::exchange(&mut socket, &request, "\"}").await;
    Wire::read_to_end(&mut socket).await;
}

#[tokio::test]
async fn a_body_that_never_ends_is_closed() {
    let wire = Wire::open(
        Bounds {
            body_wait: SHORT,
            ..Wire::wide()
        },
        false,
    )
    .await;
    let mut socket = wire.connect().await;

    socket
        .write_all(b"POST /join HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\n{\"code\":")
        .await
        .unwrap();
    let answer = Wire::read_to_end(&mut socket).await;
    assert!(answer.starts_with("HTTP/1.1 400"), "{answer}");
}

#[tokio::test]
async fn a_caller_that_is_turned_away_is_closed() {
    let wire = Wire::open(Wire::wide(), false).await;
    let mut socket = wire.connect().await;

    let request = Wire::request("/device-code", None, "");
    socket.write_all(request.as_bytes()).await.unwrap();
    let answer = Wire::read_to_end(&mut socket).await;
    assert!(answer.starts_with("HTTP/1.1 401"), "{answer}");
}

#[tokio::test]
async fn a_caller_that_never_reads_is_closed() {
    let wire = Wire::open(
        Bounds {
            write_wait: SHORT,
            ..Wire::wide()
        },
        false,
    )
    .await;
    let key = wire.person().await;
    let socket = TcpSocket::new_v4().unwrap();
    socket.set_recv_buffer_size(1024).unwrap();
    let mut socket = socket.connect(wire.address).await.unwrap();
    // Requests with a good answer, so that the connection is kept.
    let requests = Wire::request("/device-code", Some(&key), "").repeat(100);

    let flood = async { while socket.write_all(requests.as_bytes()).await.is_ok() {} };
    timeout(Duration::from_secs(30), flood)
        .await
        .expect("the server kept a connection that nobody read");
}

#[tokio::test]
async fn there_are_only_so_many_connections_and_an_end_frees_a_place() {
    let wire = Wire::open(
        Bounds {
            connections: 2,
            ..Wire::wide()
        },
        true,
    )
    .await;
    let mut first = wire.connect().await;
    let mut second = wire.connect().await;
    assert!(Wire::stays_open(&mut second).await);
    let mut third = wire.connect().await;
    Wire::read_to_end(&mut third).await;
    assert!(Wire::stays_open(&mut first).await);

    drop(first);
    sleep(Duration::from_millis(200)).await;
    let mut next = wire.connect().await;
    assert!(Wire::stays_open(&mut next).await);
}

#[tokio::test]
async fn one_address_has_only_so_many_connections_without_a_key() {
    let bounds = Bounds {
        unknown_per_address: 2,
        ..Wire::wide()
    };
    let wire = Wire::open(bounds, false).await;
    let key = wire.person().await;
    sleep(Duration::from_millis(200)).await;
    let request = Wire::request("/device-code", Some(&key), "");

    // Those that showed a key do not count.
    let mut known = Vec::new();
    for _ in 0..4 {
        let mut socket = wire.connect().await;
        Wire::exchange(&mut socket, &request, "\"}").await;
        known.push(socket);
    }
    let mut first = wire.connect().await;
    let mut second = wire.connect().await;
    assert!(Wire::stays_open(&mut first).await);
    assert!(Wire::stays_open(&mut second).await);
    let mut third = wire.connect().await;
    Wire::read_to_end(&mut third).await;

    drop(first);
    sleep(Duration::from_millis(200)).await;
    let mut next = wire.connect().await;
    assert!(Wire::stays_open(&mut next).await);
}

#[tokio::test]
async fn behind_a_proxy_an_address_is_not_counted() {
    let bounds = Bounds {
        unknown_per_address: 1,
        per_person: 1,
        ..Wire::wide()
    };
    let wire = Wire::open(bounds, true).await;
    let mut first = wire.connect().await;
    let mut second = wire.connect().await;
    assert!(Wire::stays_open(&mut first).await);
    assert!(Wire::stays_open(&mut second).await);
}

#[tokio::test]
async fn one_person_has_only_so_many_connections() {
    let bounds = Bounds {
        per_person: 2,
        ..Wire::wide()
    };
    let wire = Wire::open(bounds, false).await;
    let key = wire.person().await;
    let request = Wire::request("/device-code", Some(&key), "");
    let mut first = wire.connect().await;
    let mut second = wire.connect().await;
    Wire::exchange(&mut first, &request, "\"}").await;
    Wire::exchange(&mut second, &request, "\"}").await;

    let mut third = wire.connect().await;
    third.write_all(request.as_bytes()).await.unwrap();
    let answer = Wire::read_to_end(&mut third).await;
    assert!(answer.starts_with("HTTP/1.1 429"), "{answer}");

    drop(first);
    sleep(Duration::from_millis(200)).await;
    let mut next = wire.connect().await;
    Wire::exchange(&mut next, &request, "\"}").await;
}

#[tokio::test]
async fn a_new_stream_closes_the_socket_of_the_old_one() {
    let wire = Wire::open(Wire::wide(), false).await;
    let key = wire.person().await;
    let body = format!(r#"{{"channels":["{}"]}}"#, Bench::channel(1));
    let request = Wire::request("/listen", Some(&key), &body);
    let mut old = wire.connect().await;
    old.write_all(request.as_bytes()).await.unwrap();
    // Nothing of the old stream is read before the new one is open.
    sleep(Duration::from_millis(200)).await;
    let mut new = wire.connect().await;
    Wire::exchange(&mut new, &request, ".\n").await;

    Wire::read_to_end(&mut old).await;
}

#[tokio::test]
async fn an_open_stream_outlives_the_time_for_a_head() {
    let bounds = Bounds {
        head_wait: SHORT,
        ..Wire::wide()
    };
    let wire = Wire::open(bounds, false).await;
    let listener = wire.person().await;
    let sender = wire.person().await;
    let channel = Bench::channel(1);
    let body = format!(r#"{{"channels":["{channel}"]}}"#);
    let mut heard = wire.connect().await;
    let listen = Wire::request("/listen", Some(&listener), &body);
    Wire::exchange(&mut heard, &listen, ".\n").await;

    sleep(SHORT * 4).await;
    let mut sending = wire.connect().await;
    let listen = Wire::request("/listen", Some(&sender), &body);
    Wire::exchange(&mut sending, &listen, ".\n").await;
    let mut ringing = wire.connect().await;
    let ring = Wire::request(&format!("/ring/{channel}"), Some(&sender), "");
    Wire::exchange(&mut ringing, &ring, "204").await;
    Wire::read_until(&mut heard, &channel).await;
}

#[tokio::test]
async fn a_stop_of_the_server_ends_every_connection() {
    let wire = Wire::open(Wire::wide(), false).await;
    let mut socket = wire.connect().await;
    assert!(Wire::stays_open(&mut socket).await);

    wire.server.abort();
    Wire::read_to_end(&mut socket).await;
}
