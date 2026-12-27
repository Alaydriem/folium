use std::future::Future;
use std::net::SocketAddr;

use reqwest::Url;

use super::{ImageAnswer, ImageBody};

// Sends one request. It follows no redirect and does no name lookup: it connects to one of
// `addresses` only.
pub trait ImageTransport: Send + Sync {
    type Body: ImageBody;

    fn get(
        &self,
        url: &Url,
        addresses: &[SocketAddr],
    ) -> impl Future<Output = Result<ImageAnswer<Self::Body>, anyhow::Error>> + Send;
}
