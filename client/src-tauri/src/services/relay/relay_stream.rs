use std::time::Duration;

use reqwest::{Client, Method, RequestBuilder, Response, StatusCode, redirect};
use serde_json::{Value, json};

use super::RelayError;
use crate::services::WebTls;

// The requests to one sync server. A key goes only to the address given here: no redirect is
// followed.
pub(crate) struct RelayStream {
    client: Client,
    base: String,
    ring_answer: Duration,
}

impl RelayStream {
    const CONNECT: Duration = Duration::from_secs(10);
    const ANSWER: Duration = Duration::from_secs(20);
    const ANSWER_BYTES: usize = 4 * 1024;
    const SECRET: usize = 256;

    pub fn new(address: &str, ring_answer: Duration) -> Result<Self, RelayError> {
        WebTls::install_provider();
        let mut builder = Client::builder()
            .redirect(redirect::Policy::none())
            .connect_timeout(Self::CONNECT)
            // The server closes a quiet connection, so each request has its own.
            .pool_max_idle_per_host(0);
        // A proxy would read the key of a plain request.
        if address.starts_with("http://") {
            builder = builder.no_proxy();
        }
        let client = WebTls::with_roots(builder)
            .build()
            .map_err(|_| RelayError::NoAnswer)?;
        Ok(Self {
            client,
            base: address.to_string(),
            ring_answer,
        })
    }

    pub async fn join(&self, code: &str) -> Result<String, RelayError> {
        let body = json!({ "code": code }).to_string();
        let request = self.request(Method::POST, "/join", None).body(body);
        let answer = self.send(request).await.map_err(|e| match e {
            RelayError::Forbidden => RelayError::BadCode,
            e => e,
        })?;
        Self::field(answer, "key").await
    }

    pub async fn device_code(&self, key: &str) -> Result<String, RelayError> {
        let request = self.request(Method::POST, "/device-code", Some(key));
        Self::field(self.send(request).await?, "code").await
    }

    // The answer stays open and gets a line for each ring.
    pub async fn listen(&self, key: &str, channels: &[&str]) -> Result<Response, RelayError> {
        let body = json!({ "channels": channels }).to_string();
        let request = self.request(Method::POST, "/listen", Some(key)).body(body);
        tokio::time::timeout(Self::ANSWER, request.send())
            .await
            .map_err(|_| RelayError::NoAnswer)?
            .map_err(|_| RelayError::NoAnswer)
            .and_then(Self::checked)
    }

    pub async fn ring(&self, key: &str, channel: &str) -> Result<(), RelayError> {
        let request = self.request(Method::POST, &format!("/ring/{channel}"), Some(key));
        let answer = request.timeout(self.ring_answer).send().await;
        answer
            .map_err(|_| RelayError::NoAnswer)
            .and_then(Self::checked)
            .map(drop)
    }

    pub async fn leave(&self, key: &str) -> Result<(), RelayError> {
        let request = self.request(Method::DELETE, "/me", Some(key));
        self.send(request).await.map(drop)
    }

    fn request(&self, method: Method, path: &str, key: Option<&str>) -> RequestBuilder {
        let request = self.client.request(method, format!("{}{path}", self.base));
        match key {
            Some(key) => request.bearer_auth(key),
            None => request,
        }
    }

    async fn send(&self, request: RequestBuilder) -> Result<Response, RelayError> {
        let answer = request.timeout(Self::ANSWER).send().await;
        answer
            .map_err(|_| RelayError::NoAnswer)
            .and_then(Self::checked)
    }

    fn checked(answer: Response) -> Result<Response, RelayError> {
        match answer.status() {
            status if status.is_success() => Ok(answer),
            StatusCode::UNAUTHORIZED => Err(RelayError::Removed),
            StatusCode::FORBIDDEN => Err(RelayError::Forbidden),
            StatusCode::CONFLICT => Err(RelayError::Full),
            StatusCode::TOO_MANY_REQUESTS => Err(RelayError::TooMany),
            status => Err(RelayError::Status(status.as_u16())),
        }
    }

    // A key or a code from a small answer. A server cannot make Folium hold a large one.
    async fn field(mut answer: Response, name: &str) -> Result<String, RelayError> {
        let mut body = Vec::new();
        while let Some(chunk) = answer.chunk().await.map_err(|_| RelayError::NoAnswer)? {
            body.extend_from_slice(&chunk);
            if body.len() > Self::ANSWER_BYTES {
                return Err(RelayError::BadAnswer);
            }
        }
        serde_json::from_slice::<Value>(&body)
            .ok()
            .and_then(|value| value.get(name)?.as_str().map(str::to_string))
            .filter(|text| text.len() <= Self::SECRET && text.bytes().all(|b| b.is_ascii_graphic()))
            .ok_or(RelayError::BadAnswer)
    }
}
