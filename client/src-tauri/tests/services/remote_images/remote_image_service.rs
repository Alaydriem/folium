use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use folium_lib::services::remote_images::RemoteImageService;
use parking_lot::Mutex;

use super::names::Names;
use super::reply::Reply;
use super::web::{Asked, Web};

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n";

struct Net {
    service: RemoteImageService<Names, Web>,
    asked: Asked,
    most: Arc<AtomicUsize>,
}

impl Net {
    fn new(pages: Vec<(&'static str, Reply)>) -> Self {
        let names = Names(HashMap::from([
            ("pictures.example", vec!["93.184.215.14"]),
            ("other.example", vec!["1.1.1.1"]),
            ("home.example", vec!["192.168.1.1"]),
            ("mixed.example", vec!["93.184.215.14", "127.0.0.1"]),
            ("nothing.example", vec![]),
        ]));
        let asked = Arc::new(Mutex::new(Vec::new()));
        let web = Web {
            pages: pages.into_iter().collect(),
            asked: asked.clone(),
            open: Arc::default(),
            most: Arc::default(),
        };
        let most = web.most.clone();
        Self {
            service: RemoteImageService::with(names, web),
            asked,
            most,
        }
    }

    fn png() -> Reply {
        Reply::Image("image/png", vec![PNG.to_vec()])
    }
}

#[tokio::test]
async fn gives_the_picture_as_a_data_url_from_the_checked_address() {
    let net = Net::new(vec![("https://pictures.example/a.png", Net::png())]);

    let url = net
        .service
        .load("https://pictures.example/a.png")
        .await
        .unwrap();

    assert_eq!(url, "data:image/png;base64,iVBORw0KGgo=");
    let asked = net.asked.lock();
    assert_eq!(asked[0].1, ["93.184.215.14:443".parse().unwrap()]);
}

#[tokio::test]
async fn refuses_before_any_connection() {
    let net = Net::new(vec![]);
    for url in [
        "http://pictures.example/a.png",
        "file:///c:/windows/win.ini",
        "data:image/png;base64,AAAA",
        "https://user:secret@pictures.example/a.png",
        "https://home.example/a.png",
        "https://mixed.example/a.png",
        "https://nothing.example/a.png",
        "https://127.0.0.1/a.png",
        "https://127.1/a.png",
        "https://2130706433/a.png",
        "https://0x7f.0.0.1/a.png",
        "https://[::1]/a.png",
        "https://[::ffff:127.0.0.1]/a.png",
        "https://[fd00::1]:8443/a.png",
        "not an address",
    ] {
        assert!(net.service.load(url).await.is_err(), "{url}");
    }
    assert!(net.asked.lock().is_empty());
}

#[tokio::test]
async fn follows_a_redirect_and_checks_the_new_address() {
    let net = Net::new(vec![
        ("https://pictures.example/a", Reply::Move(302, "/b")),
        (
            "https://pictures.example/b",
            Reply::Move(301, "https://other.example/c.png"),
        ),
        ("https://other.example/c.png", Net::png()),
    ]);

    net.service
        .load("https://pictures.example/a")
        .await
        .unwrap();

    let asked = net.asked.lock();
    assert_eq!(asked.len(), 3);
    assert_eq!(asked[2].1, ["1.1.1.1:443".parse().unwrap()]);
}

#[tokio::test]
async fn refuses_a_redirect_to_a_local_or_unsafe_address() {
    for target in [
        "https://home.example/a.png",
        "https://127.0.0.1/a.png",
        "http://other.example/a.png",
        "//[::1]/a.png",
    ] {
        let net = Net::new(vec![(
            "https://pictures.example/a",
            Reply::Move(307, target),
        )]);

        let answer = net.service.load("https://pictures.example/a").await;

        assert!(answer.is_err(), "{target}");
        assert_eq!(net.asked.lock().len(), 1, "{target}");
    }
}

#[tokio::test]
async fn stops_a_redirect_that_never_ends() {
    let net = Net::new(vec![("https://pictures.example/a", Reply::Move(302, "/a"))]);

    assert!(
        net.service
            .load("https://pictures.example/a")
            .await
            .is_err()
    );
    assert!(net.asked.lock().len() <= 6);
}

#[tokio::test]
async fn takes_at_most_ten_megabytes() {
    let mut fits = vec![PNG.to_vec()];
    fits.push(vec![0; 10 * 1024 * 1024 - PNG.len()]);
    let mut large = fits.clone();
    large.push(vec![0]);
    let net = Net::new(vec![
        (
            "https://pictures.example/fits",
            Reply::Image("image/png", fits),
        ),
        (
            "https://pictures.example/large",
            Reply::Image("image/png", large),
        ),
    ]);

    assert!(
        net.service
            .load("https://pictures.example/fits")
            .await
            .is_ok()
    );
    assert!(
        net.service
            .load("https://pictures.example/large")
            .await
            .is_err()
    );
}

#[tokio::test]
async fn takes_pictures_only_and_no_error_answer() {
    let net = Net::new(vec![
        (
            "https://pictures.example/page",
            Reply::Image("text/html", vec![b"<html>".to_vec()]),
        ),
        (
            "https://pictures.example/svg",
            Reply::Image("image/svg+xml", vec![b"<html>".to_vec()]),
        ),
        ("https://pictures.example/gone", Reply::Status(500)),
    ]);

    for path in ["page", "svg", "gone"] {
        let url = format!("https://pictures.example/{path}");
        assert!(net.service.load(&url).await.is_err(), "{path}");
    }
}

#[tokio::test]
async fn gives_up_after_ten_seconds() {
    let net = Net::new(vec![("https://pictures.example/a", Reply::Stall)]);
    let started = tokio::time::Instant::now();

    assert!(
        net.service
            .load("https://pictures.example/a")
            .await
            .is_err()
    );

    assert_eq!(started.elapsed().as_secs(), 10);
}

#[tokio::test]
async fn loads_at_most_4_pictures_at_a_time() {
    let net = Net::new(vec![("https://pictures.example/a.png", Net::png())]);
    let load = || net.service.load("https://pictures.example/a.png");

    let all = tokio::join!(
        load(),
        load(),
        load(),
        load(),
        load(),
        load(),
        load(),
        load()
    );

    assert!(all.7.is_ok());
    assert_eq!(net.most.load(Ordering::SeqCst), 4);
}
