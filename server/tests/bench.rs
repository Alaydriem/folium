use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::SystemTime;

use axum::Router;
use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{Request, Response, StatusCode};
use folium_server::{App, Device};
use http_body_util::BodyExt;
use tempfile::TempDir;
use tower::ServiceExt;

use crate::line_reader::LineReader;

// One server on a data folder of its own, driven without a socket.
pub struct Bench {
    pub dir: TempDir,
    pub app: App,
    router: Router,
}

impl Bench {
    pub fn new() -> Self {
        Self::on(tempfile::tempdir().unwrap(), false)
    }

    pub fn behind_proxy() -> Self {
        Self::on(tempfile::tempdir().unwrap(), true)
    }

    fn on(dir: TempDir, behind_proxy: bool) -> Self {
        let app = App::open(dir.path(), behind_proxy).unwrap();
        let router = app.router();
        Self { dir, app, router }
    }

    pub fn restart(self) -> Self {
        let Self { dir, app, router } = self;
        drop((app, router));
        Self::on(dir, false)
    }

    // The first device of the first person of a new server.
    pub fn first_device() -> Device {
        Device { id: 1, person: 1 }
    }

    pub fn channel(number: u32) -> String {
        format!("{number:048x}")
    }

    pub fn request(method: &str, path: &str, key: Option<&str>, body: &str) -> Request<Body> {
        let mut request = Request::builder().method(method).uri(path);
        if let Some(key) = key {
            request = request.header("Authorization", format!("Bearer {key}"));
        }
        request.body(Body::from(body.to_owned())).unwrap()
    }

    pub async fn send_from(&self, address: u8, mut request: Request<Body>) -> Response<Body> {
        let peer = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(192, 0, 2, address)), 4000);
        request.extensions_mut().insert(ConnectInfo(peer));
        self.router.clone().oneshot(request).await.unwrap()
    }

    pub async fn send(&self, request: Request<Body>) -> Response<Body> {
        self.send_from(1, request).await
    }

    pub async fn text(response: Response<Body>) -> String {
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        String::from_utf8(bytes.to_vec()).unwrap()
    }

    pub fn invite(&self) -> String {
        self.app
            .invites()
            .invite(SystemTime::now())
            .unwrap()
            .1
            .to_string()
    }

    pub async fn join_from(&self, address: u8, code: &str) -> Response<Body> {
        let body = serde_json::json!({ "code": code }).to_string();
        self.send_from(address, Self::request("POST", "/join", None, &body))
            .await
    }

    async fn field(response: Response<Body>, name: &str) -> String {
        assert_eq!(response.status(), StatusCode::OK);
        let value: serde_json::Value = serde_json::from_str(&Self::text(response).await).unwrap();
        value[name].as_str().unwrap().to_owned()
    }

    // The key of the first device of a new person.
    pub async fn person(&self) -> String {
        let code = self.invite();
        Self::field(self.join_from(1, &code).await, "key").await
    }

    pub async fn device_code(&self, key: &str) -> Response<Body> {
        self.send(Self::request("POST", "/device-code", Some(key), ""))
            .await
    }

    // The key of one more device of the person who holds `key`.
    pub async fn device(&self, key: &str) -> String {
        let code = Self::field(self.device_code(key).await, "code").await;
        Self::field(self.join_from(1, &code).await, "key").await
    }

    pub async fn listen_response(&self, key: &str, channels: &[String]) -> Response<Body> {
        let body = serde_json::json!({ "channels": channels }).to_string();
        self.send(Self::request("POST", "/listen", Some(key), &body))
            .await
    }

    pub async fn listen(&self, key: &str, channels: &[String]) -> LineReader {
        let response = self.listen_response(key, channels).await;
        assert_eq!(response.status(), StatusCode::OK);
        LineReader::new(response.into_body())
    }

    // A sender and a listener on the same channels: the key of the sender, and the
    // streams of both.
    pub async fn pair(&self, channels: &[String]) -> (String, [LineReader; 2]) {
        let sender = self.person().await;
        let other = self.person().await;
        let sending = self.listen(&sender, channels).await;
        let heard = self.listen(&other, channels).await;
        (sender, [sending, heard])
    }

    pub async fn ring(&self, key: &str, channel: &str) -> StatusCode {
        self.send(Self::request(
            "POST",
            &format!("/ring/{channel}"),
            Some(key),
            "",
        ))
        .await
        .status()
    }
}
