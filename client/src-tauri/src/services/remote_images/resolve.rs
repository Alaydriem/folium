use std::future::Future;
use std::net::SocketAddr;

// Looks up the addresses of a host name.
pub trait Resolve: Send + Sync {
    fn resolve(
        &self,
        host: &str,
        port: u16,
    ) -> impl Future<Output = Result<Vec<SocketAddr>, anyhow::Error>> + Send;
}
