use axum::extract::State;
use axum::http::StatusCode;
use common::curia;

use crate::{App, Refusal, SignedIn};

// `DELETE /me`: this device goes out.
pub struct LeaveRoute;

impl LeaveRoute {
    pub async fn answer(
        State(app): State<App>,
        SignedIn { device, .. }: SignedIn,
    ) -> Result<StatusCode, Refusal> {
        app.accounts().leave(device)?;
        curia::info!("a device left");
        Ok(StatusCode::NO_CONTENT)
    }
}
