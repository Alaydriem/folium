use std::net::SocketAddr;
use std::path::PathBuf;

// What the host sets through the environment.
pub struct Config {
    pub listen: SocketAddr,
    pub data: PathBuf,
    pub behind_proxy: bool,
}

impl Config {
    const LISTEN: &str = "127.0.0.1:8087";

    pub fn new() -> Result<Self, anyhow::Error> {
        let listen = std::env::var("FOLIUM_SERVER_LISTEN").unwrap_or_else(|_| Self::LISTEN.into());
        let data = std::env::var_os("FOLIUM_SERVER_DATA").unwrap_or_else(|| "data".into());
        let behind_proxy =
            std::env::var("FOLIUM_SERVER_BEHIND_PROXY").is_ok_and(|value| value == "1");
        Ok(Self {
            listen: listen.parse()?,
            data: data.into(),
            behind_proxy,
        })
    }
}
