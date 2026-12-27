use reqwest::Url;

// Whether git may talk to a server without TLS.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlainHttp {
    Refused,
    // Only to an address of this device, for a test server.
    ThisDevice,
}

impl PlainHttp {
    pub(crate) fn allows(self, url: &Url) -> bool {
        match url.scheme() {
            "https" => true,
            "http" => {
                self == Self::ThisDevice && matches!(url.host_str(), Some("127.0.0.1" | "[::1]"))
            }
            _ => false,
        }
    }
}
