use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use reqwest::Url;
use tokio::sync::Semaphore;

use super::{
    AddressRule, HttpsTransport, ImageBody, ImageTransport, ImageType, Resolve, SystemResolver,
};
use crate::services::WebTls;

// Fetches web images for notes, because the page has no network access.
pub struct RemoteImageService<R: Resolve = SystemResolver, T: ImageTransport = HttpsTransport> {
    resolver: R,
    transport: T,
    // A note with many pictures must not open a connection for each at once.
    slots: Semaphore,
}

impl RemoteImageService {
    pub fn new() -> Self {
        WebTls::install_provider();
        Self::with(SystemResolver, HttpsTransport)
    }

    pub fn new_shared() -> Arc<Self> {
        Arc::new(Self::new())
    }
}

impl<R: Resolve, T: ImageTransport> RemoteImageService<R, T> {
    const SIZE_LIMIT: usize = 10 * 1024 * 1024;
    // For the whole load, with every redirect.
    const TIME_LIMIT: Duration = Duration::from_secs(10);
    const REDIRECTS: usize = 5;
    const AT_ONCE: usize = 4;

    pub fn with(resolver: R, transport: T) -> Self {
        Self {
            resolver,
            transport,
            slots: Semaphore::new(Self::AT_ONCE),
        }
    }

    // Gives the image as a `data:` URL.
    pub async fn load(&self, url: &str) -> Result<String, anyhow::Error> {
        // The time to load starts when the load starts, not while it waits.
        let _slot = self.slots.acquire().await?;
        tokio::time::timeout(Self::TIME_LIMIT, self.fetch(url))
            .await
            .map_err(|_| anyhow::anyhow!("the picture took too long"))?
    }

    async fn fetch(&self, url: &str) -> Result<String, anyhow::Error> {
        let mut url = Url::parse(url).map_err(|_| anyhow::anyhow!("that is not a web address"))?;
        for _ in 0..=Self::REDIRECTS {
            let addresses = self.checked(&url).await?;
            let mut answer = self.transport.get(&url, &addresses).await?;
            match answer.status {
                200 => {
                    let bytes = Self::read(&mut answer.body).await?;
                    let kind = ImageType::of(answer.content_type.as_deref(), &bytes)
                        .ok_or_else(|| anyhow::anyhow!("that is not a picture"))?;
                    return Ok(format!("data:{kind};base64,{}", STANDARD.encode(bytes)));
                }
                301 | 302 | 303 | 307 | 308 => {
                    let location = answer
                        .location
                        .ok_or_else(|| anyhow::anyhow!("the server moved it to nowhere"))?;
                    url = url.join(&location)?;
                }
                status => anyhow::bail!("the server answered {status}"),
            }
        }
        anyhow::bail!("the server moved the picture too many times")
    }

    // The addresses to connect to. Every one of them must be public, and the connection goes to
    // these only, so a second lookup cannot change the answer.
    async fn checked(&self, url: &Url) -> Result<Vec<SocketAddr>, anyhow::Error> {
        if url.scheme() != "https" {
            anyhow::bail!("a web picture needs an https address");
        }
        if !url.username().is_empty() || url.password().is_some() {
            anyhow::bail!("an address with a password is not loaded");
        }
        let host = url
            .host_str()
            .ok_or_else(|| anyhow::anyhow!("the address names no server"))?;
        let port = url.port_or_known_default().unwrap_or(443);
        let literal = host.trim_start_matches('[').trim_end_matches(']');
        let addresses = match literal.parse::<IpAddr>() {
            Ok(address) => vec![SocketAddr::new(address, port)],
            Err(_) => self.resolver.resolve(host, port).await?,
        };
        if addresses.is_empty()
            || !addresses
                .iter()
                .all(|address| AddressRule::public(address.ip()))
        {
            anyhow::bail!("Folium loads pictures from public addresses only");
        }
        Ok(addresses)
    }

    async fn read(body: &mut T::Body) -> Result<Vec<u8>, anyhow::Error> {
        let mut bytes = Vec::new();
        while let Some(chunk) = body.chunk().await? {
            if bytes.len() + chunk.len() > Self::SIZE_LIMIT {
                anyhow::bail!("the picture is larger than 10 MB");
            }
            bytes.extend_from_slice(&chunk);
        }
        Ok(bytes)
    }
}

impl Default for RemoteImageService {
    fn default() -> Self {
        Self::new()
    }
}
