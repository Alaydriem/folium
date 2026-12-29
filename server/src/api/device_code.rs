use std::time::SystemTime;

use axum::extract::State;
use axum::http::header;
use axum::response::{IntoResponse, Response};

use super::CodeResponse;
use crate::{App, Refusal, SignedIn};

// `POST /device-code`: a code for one more device of the same person.
pub struct DeviceCodeRoute;

impl DeviceCodeRoute {
    pub async fn answer(
        State(app): State<App>,
        SignedIn { device, .. }: SignedIn,
    ) -> Result<Response, Refusal> {
        if app.invites().is_full(device.person)? {
            return Err(Refusal::Full);
        }
        let code = app.invites().device_code(device, SystemTime::now())?;
        let answer = CodeResponse {
            code: code.to_string(),
        };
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
