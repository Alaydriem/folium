use std::net::SocketAddr;

use reqwest::{Client, Url, header, redirect};

use super::{ImageAnswer, ImageBody, ImageTransport};
use crate::services::WebTls;

pub struct HttpsTransport;

impl HttpsTransport {
    // A client of its own for each request, with no cookies. It follows no redirect by itself,
    // and it uses no proxy, because a proxy would look the name up by itself.
    pub fn client(host: &str, addresses: &[SocketAddr]) -> Result<Client, anyhow::Error> {
        let builder = Client::builder()
            .https_only(true)
            .no_proxy()
            .redirect(redirect::Policy::none())
            .referer(false)
            .resolve_to_addrs(host, addresses);
        Ok(WebTls::with_roots(builder).build()?)
    }
}

impl ImageBody for reqwest::Response {
    async fn chunk(&mut self) -> Result<Option<Vec<u8>>, anyhow::Error> {
        let chunk = reqwest::Response::chunk(self)
            .await
            .map_err(reqwest::Error::without_url)?;
        Ok(chunk.map(|bytes| bytes.to_vec()))
    }
}

impl ImageTransport for HttpsTransport {
    type Body = reqwest::Response;

    async fn get(
        &self,
        url: &Url,
        addresses: &[SocketAddr],
    ) -> Result<ImageAnswer<reqwest::Response>, anyhow::Error> {
        let host = url
            .host_str()
            .ok_or_else(|| anyhow::anyhow!("the address names no server"))?;
        // An error of reqwest names the address, which can hold a token.
        let response = Self::client(host, addresses)?
            .get(url.clone())
            .header(header::ACCEPT, "image/*")
            .send()
            .await
            .map_err(reqwest::Error::without_url)?;
        let header_text = |name| {
            response
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
                .map(str::to_string)
        };
        Ok(ImageAnswer {
            status: response.status().as_u16(),
            location: header_text(header::LOCATION),
            content_type: header_text(header::CONTENT_TYPE),
            body: response,
        })
    }
}
