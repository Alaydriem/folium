use std::time::Duration;

use reqwest::{Client, StatusCode, redirect};
use tauri_plugin_curia::curia;

use super::send_outcome::SendOutcome;
use super::{BoxKind, PosthogTarget, ReportBox, ReportKeys, SentryTarget};
use crate::services::web_tls::WebTls;

// Takes the waiting reports to their services. No cookies, and no redirect is followed.
pub struct ReportSender {
    sentry: Option<SentryTarget>,
    posthog: Option<PosthogTarget>,
    client: Option<Client>,
    // One round at a time, so that no report goes twice.
    round: tokio::sync::Mutex<()>,
}

impl ReportSender {
    const LIMIT: Duration = Duration::from_secs(10);
    const AGENT: &'static str = concat!("Folium/", env!("CARGO_PKG_VERSION"));

    pub fn new(keys: &ReportKeys) -> Self {
        let sentry = keys.sentry_dsn.as_deref().and_then(SentryTarget::of);
        let posthog = keys
            .posthog_host
            .as_deref()
            .zip(keys.posthog_key.clone())
            .and_then(|(host, key)| PosthogTarget::of(host, key));
        let client = (sentry.is_some() || posthog.is_some())
            .then(Self::client)
            .flatten();
        Self {
            sentry,
            posthog,
            client,
            round: tokio::sync::Mutex::new(()),
        }
    }

    // Whether a service is there for this kind. Without one, nothing is written for it.
    pub fn takes(&self, kind: BoxKind) -> bool {
        match kind {
            BoxKind::Crash => self.sentry.is_some(),
            BoxKind::Usage => self.posthog.is_some(),
        }
    }

    // The oldest first. `on` is asked before each file, so that a "no" that comes during a
    // send wins.
    pub async fn send_waiting(&self, waiting: &ReportBox, on: impl Fn(BoxKind) -> bool) {
        let _round = self.round.lock().await;
        let mut later = Vec::new();
        for report in waiting.waiting() {
            let kind = report.kind();
            if !on(kind) {
                waiting.done(&report);
                continue;
            }
            if later.contains(&kind) || !self.takes(kind) {
                continue;
            }
            let Ok(bytes) = report.bytes() else {
                continue;
            };
            match self.send(kind, bytes).await {
                SendOutcome::Sent => waiting.done(&report),
                SendOutcome::Refused => {
                    waiting.done(&report);
                    curia::info!("a report was refused");
                }
                SendOutcome::Later(why) => {
                    later.push(kind);
                    // Only the kind of failure: the error itself names the address.
                    curia::info!("a report was not sent", { "kind": why });
                }
            }
        }
    }

    async fn send(&self, kind: BoxKind, bytes: Vec<u8>) -> SendOutcome {
        let Some(client) = &self.client else {
            return SendOutcome::Later("client");
        };
        let request = match kind {
            BoxKind::Crash => self
                .sentry
                .as_ref()
                .map(|target| target.request(client, Self::AGENT, bytes)),
            BoxKind::Usage => self
                .posthog
                .as_ref()
                .and_then(|target| target.request(client, &bytes)),
        };
        let Some(request) = request else {
            return SendOutcome::Refused;
        };
        match request.send().await {
            Ok(answer) => Self::outcome(answer.status()),
            Err(e) if e.is_timeout() => SendOutcome::Later("timeout"),
            Err(e) if e.is_builder() => SendOutcome::Later("address"),
            Err(_) => SendOutcome::Later("network"),
        }
    }

    fn outcome(status: StatusCode) -> SendOutcome {
        if status.is_success() {
            SendOutcome::Sent
        } else if status == StatusCode::TOO_MANY_REQUESTS || status == StatusCode::REQUEST_TIMEOUT {
            SendOutcome::Later("busy")
        } else if status.is_client_error() {
            SendOutcome::Refused
        } else if status.is_redirection() {
            SendOutcome::Later("redirect")
        } else {
            SendOutcome::Later("server")
        }
    }

    fn client() -> Option<Client> {
        WebTls::install_provider();
        let builder = Client::builder()
            // A test build sends to a server of this device, which has no certificate.
            .https_only(!cfg!(feature = "test-instance"))
            .redirect(redirect::Policy::none())
            .timeout(Self::LIMIT)
            .user_agent(Self::AGENT);
        WebTls::with_roots(builder).build().ok()
    }
}
