use std::net::IpAddr;
use std::time::SystemTime;

use axum::body::Bytes;
use axum::extract::{Request, State};
use axum::http::header;
use axum::response::{IntoResponse, Response};
use common::curia;

use super::{JoinRequest, JoinResponse};
use crate::{App, Caller, Code, Refusal};

// `POST /join`: a code becomes the key of a device.
pub struct JoinRoute;

impl JoinRoute {
    pub async fn answer(State(app): State<App>, request: Request) -> Result<Response, Refusal> {
        let address = Caller::address(request.headers(), request.extensions(), app.behind_proxy());
        if app.door().is_closed(address) {
            return Err(Refusal::TooMany);
        }
        let body = axum::body::to_bytes(request.into_body(), usize::MAX)
            .await
            .map_err(|_| Refusal::BadRequest)?;
        Self::join(&app, address, &body)
    }

    fn join(app: &App, address: IpAddr, body: &Bytes) -> Result<Response, Refusal> {
        let code = serde_json::from_slice::<JoinRequest>(body)
            .ok()
            .and_then(|request| Code::parse(&request.code));
        let key = code
            .ok_or(Refusal::Forbidden)
            .and_then(|code| app.invites().redeem(&code, SystemTime::now()));
        if key.as_ref().err() == Some(&Refusal::Forbidden) {
            app.door().wrong(address);
            curia::warn!("a wrong code was tried");
        }
        let answer = JoinResponse {
            key: key?.as_str().to_owned(),
        };
        curia::info!("a device joined");
        let body = serde_json::to_string(&answer).map_err(|_| Refusal::Internal)?;
        Ok((
            [
                (header::CONTENT_TYPE, "application/json"),
                (header::CACHE_CONTROL, "no-store"),
            ],
            body,
        )
            .into_response())
    }
}
