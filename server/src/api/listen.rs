use std::collections::HashSet;

use axum::body::Bytes;
use axum::extract::State;
use axum::http::header;
use axum::response::{IntoResponse, Response};
use common::curia;

use super::ListenRequest;
use crate::channels::{ChannelName, RingStream};
use crate::{App, Limits, Refusal, SignedIn};

// `POST /listen`: the stream of rings for a list of channels.
pub struct ListenRoute;

impl ListenRoute {
    pub async fn answer(
        State(app): State<App>,
        SignedIn { device, link }: SignedIn,
        body: Bytes,
    ) -> Result<Response, Refusal> {
        let request: ListenRequest =
            serde_json::from_slice(&body).map_err(|_| Refusal::BadRequest)?;
        let channels = request
            .channels
            .iter()
            .map(|name| ChannelName::parse(name).ok_or(Refusal::BadRequest))
            .collect::<Result<HashSet<_>, _>>()?;
        if channels.len() > Limits::CHANNELS {
            return Err(Refusal::TooMany);
        }
        let count = channels.len();
        let subscription = app.channels().listen(device, channels)?;
        curia::info!("a stream opened", { channels: count });
        let body = RingStream::open(subscription, app.accounts().clone(), link);
        Ok((
            [
                (header::CONTENT_TYPE.as_str(), "text/plain; charset=utf-8"),
                (header::CACHE_CONTROL.as_str(), "no-store"),
                // A proxy must pass each line on at once.
                ("x-accel-buffering", "no"),
            ],
            body,
        )
            .into_response())
    }
}
