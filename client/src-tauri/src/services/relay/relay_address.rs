use std::net::IpAddr;

use reqwest::Url;

// The address of a sync server, as the person types it. No error text holds it.
pub struct RelayAddress;

impl RelayAddress {
    const UNCLEAR: &'static str = "That is not the address of a server. Type it as \
         https://sync.example.org.";
    const PATH: &'static str = "Type only the name of the server, with nothing after it.";
    const LOGIN: &'static str = "Take the name and password out of the address.";
    const PLAIN: &'static str = "Use https. Plain http is only for a server in your home network.";

    // The address in the form that is used: scheme, host and port.
    pub fn check(raw: &str) -> Result<String, anyhow::Error> {
        let Ok(url) = Url::parse(raw.trim()) else {
            anyhow::bail!(Self::UNCLEAR);
        };
        let Some(host) = url.host_str() else {
            anyhow::bail!(Self::UNCLEAR);
        };
        if !url.username().is_empty() || url.password().is_some() {
            anyhow::bail!(Self::LOGIN);
        }
        if url.path() != "/" || url.query().is_some() || url.fragment().is_some() {
            anyhow::bail!(Self::PATH);
        }
        match url.scheme() {
            "https" => {}
            "http" if Self::is_home(host) => {}
            "http" => anyhow::bail!(Self::PLAIN),
            _ => anyhow::bail!(Self::UNCLEAR),
        }
        Ok(url.as_str().trim_end_matches('/').to_string())
    }

    // Addresses that the internet does not route to.
    fn is_home(host: &str) -> bool {
        match host.trim_matches(['[', ']']).parse::<IpAddr>() {
            Ok(IpAddr::V4(ip)) => ip.is_private() || ip.is_loopback() || ip.is_link_local(),
            Ok(IpAddr::V6(ip)) => {
                ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local()
            }
            Err(_) => {
                host == "localhost"
                    || [".local", ".lan", ".home.arpa"]
                        .iter()
                        .any(|end| host.ends_with(end))
            }
        }
    }
}
