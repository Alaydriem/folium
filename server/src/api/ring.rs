use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::StatusCode;

use crate::channels::ChannelName;
use crate::{App, Refusal, SignedIn};

// `POST /ring/{channel}`: something is new there. The answer is the same whether
// anybody listens and whether the ring goes out now or later.
pub struct RingRoute;

impl RingRoute {
    pub async fn answer(
        State(app): State<App>,
        SignedIn { device, .. }: SignedIn,
        Path(channel): Path<String>,
        body: Bytes,
    ) -> Result<StatusCode, Refusal> {
        let channel = ChannelName::parse(&channel).ok_or(Refusal::BadRequest)?;
        if !body.is_empty() {
            return Err(Refusal::BadRequest);
        }
        app.channels().ring(device, channel)?;
        Ok(StatusCode::NO_CONTENT)
    }
}
