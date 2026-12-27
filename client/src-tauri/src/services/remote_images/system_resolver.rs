use std::net::SocketAddr;

use super::Resolve;

pub struct SystemResolver;

impl Resolve for SystemResolver {
    async fn resolve(&self, host: &str, port: u16) -> Result<Vec<SocketAddr>, anyhow::Error> {
        Ok(tokio::net::lookup_host((host, port)).await?.collect())
    }
}
