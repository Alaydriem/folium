use std::collections::HashMap;
use std::net::SocketAddr;

use folium_lib::services::remote_images::Resolve;

// A name server with a fixed list.
pub struct Names(pub HashMap<&'static str, Vec<&'static str>>);

impl Resolve for Names {
    async fn resolve(&self, host: &str, port: u16) -> Result<Vec<SocketAddr>, anyhow::Error> {
        let found = self.0.get(host).ok_or_else(|| anyhow::anyhow!("no name"))?;
        Ok(found
            .iter()
            .map(|ip| SocketAddr::new(ip.parse().unwrap(), port))
            .collect())
    }
}
