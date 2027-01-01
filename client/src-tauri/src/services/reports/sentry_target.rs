use reqwest::{Client, RequestBuilder, header};
use sentry::types::Dsn;

// The Sentry project that gets the crash reports.
pub struct SentryTarget {
    dsn: Dsn,
}

impl SentryTarget {
    // None for a DSN that cannot be read.
    pub fn of(dsn: &str) -> Option<Self> {
        Some(Self {
            dsn: dsn.trim().parse().ok()?,
        })
    }

    // A waiting crash report is a whole envelope, so it goes as it is.
    pub fn request(&self, client: &Client, agent: &str, envelope: Vec<u8>) -> RequestBuilder {
        client
            .post(self.dsn.envelope_api_url().to_string())
            .header(header::CONTENT_TYPE, "application/x-sentry-envelope")
            .header("X-Sentry-Auth", self.dsn.to_auth(Some(agent)).to_string())
            .body(envelope)
    }
}
