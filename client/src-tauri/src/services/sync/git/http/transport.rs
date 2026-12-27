use git2::transport::{self, Transport};

use super::connection::HttpConnection;
use super::plain_http::PlainHttp;
use crate::services::WebTls;

// Git over HTTPS through the web client of the app, in place of the one in libgit2.
pub struct HttpTransport;

impl HttpTransport {
    // Once for each process, before its first transfer.
    pub fn install(plain: PlainHttp) -> Result<(), git2::Error> {
        WebTls::install_provider();
        for scheme in ["https", "http"] {
            // No other thread uses git yet, which is what makes this safe.
            unsafe {
                transport::register(scheme, move |remote| {
                    Transport::smart(remote, true, HttpConnection::new(plain))
                })?;
            }
        }
        Ok(())
    }
}
