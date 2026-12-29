use std::time::Duration;

use axum::body::{Body, to_bytes};
use axum::extract::{Request, State};
use axum::http::{HeaderValue, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use tokio::time::timeout;

use crate::{Limits, Refusal};

// Holds every request to its size and time, before a route sees it.
pub struct RequestGuard;

impl RequestGuard {
    pub async fn check(
        State(body_wait): State<Duration>,
        request: Request,
        next: Next,
    ) -> Response {
        let mut response = match Self::read(request, body_wait).await {
            Ok(request) => next.run(request).await,
            Err(refusal) => refusal.into_response(),
        };
        // A caller that is turned away starts over, so that nobody holds a place
        // with requests that lead nowhere.
        if response.status().is_client_error() || response.status().is_server_error() {
            response
                .headers_mut()
                .insert(header::CONNECTION, HeaderValue::from_static("close"));
        }
        response
    }

    async fn read(request: Request, body_wait: Duration) -> Result<Request, Refusal> {
        let (parts, body) = request.into_parts();
        let headers: usize = parts
            .headers
            .iter()
            .map(|(name, value)| name.as_str().len() + value.len() + 4)
            .sum();
        let head = parts.uri.to_string().len() + headers;
        let room = Limits::REQUEST_BYTES
            .checked_sub(head)
            .ok_or(Refusal::HeadersTooLarge)?;
        let bytes = timeout(body_wait, to_bytes(body, room))
            .await
            .map_err(|_| Refusal::BadRequest)?
            .map_err(|_| Refusal::TooLarge)?;
        Ok(Request::from_parts(parts, Body::from(bytes)))
    }
}
