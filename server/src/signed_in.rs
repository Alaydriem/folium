use axum::extract::FromRequestParts;
use axum::http::request::Parts;

use crate::net::Link;
use crate::{App, Device, Refusal};

// The device of a request that showed a good key.
pub struct SignedIn {
    pub device: Device,
    // The connection the request came on, when it came on one.
    pub link: Option<Link>,
}

impl FromRequestParts<App> for SignedIn {
    type Rejection = Refusal;

    async fn from_request_parts(parts: &mut Parts, app: &App) -> Result<Self, Refusal> {
        let device = app.accounts().authenticate(&parts.headers)?;
        let link = parts.extensions.get::<Link>().cloned();
        if link
            .as_ref()
            .is_some_and(|link| !link.sign_in(device.person))
        {
            return Err(Refusal::TooMany);
        }
        Ok(Self { device, link })
    }
}
