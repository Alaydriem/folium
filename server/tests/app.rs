use std::sync::{Arc, Mutex};

use common::curia::{Dispatcher, Logger};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::bench::Bench;
use crate::log_capture::LogCapture;

#[tokio::test]
async fn a_served_request_leaves_no_channel_key_code_or_address_in_the_log() {
    let lines = Arc::new(Mutex::new(Vec::new()));
    Logger::install(Box::new(Dispatcher::new(vec![LogCapture(lines.clone())]))).unwrap();
    let bench = Bench::new();
    let code = bench.invite();

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let app = bench.app.clone();
    let server = tokio::spawn(async move { app.serve(listener).await });
    let body = format!(r#"{{"code":"{code}"}}"#);
    let mut socket = tokio::net::TcpStream::connect(address).await.unwrap();
    let request = format!(
        "POST /join HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    socket.write_all(request.as_bytes()).await.unwrap();
    let mut answer = String::new();
    socket.read_to_string(&mut answer).await.unwrap();
    assert!(answer.starts_with("HTTP/1.1 200"), "{answer}");
    let key = answer.split('"').nth(3).unwrap().to_owned();
    server.abort();

    let channel = Bench::channel(0xfeed);
    let stream = bench.listen(&key, std::slice::from_ref(&channel)).await;
    bench.ring(&key, &channel).await;
    bench.app.accounts().remove(1).unwrap();
    drop(stream);

    let log = lines.lock().unwrap().join("\n");
    assert!(log.contains("a device joined"), "{log}");
    for secret in [&channel, &key, &code, "127.0.0.1", "192.0.2."] {
        assert!(!log.contains(secret), "{log}");
    }
}
