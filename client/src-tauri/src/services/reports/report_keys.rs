// Where reports go. A missing or empty value means that its service gets nothing.
#[derive(Default)]
pub struct ReportKeys {
    pub(crate) sentry_dsn: Option<String>,
    pub(crate) posthog_key: Option<String>,
    pub(crate) posthog_host: Option<String>,
}

impl ReportKeys {
    pub fn new(
        sentry_dsn: Option<String>,
        posthog_key: Option<String>,
        posthog_host: Option<String>,
    ) -> Self {
        // A secret is often stored with a line end after it.
        let held = |value: Option<String>| {
            value
                .map(|value| value.trim().to_string())
                .filter(|value| !value.is_empty())
        };
        Self {
            sentry_dsn: held(sentry_dsn),
            posthog_key: held(posthog_key),
            posthog_host: held(posthog_host),
        }
    }

    // The keys that the build was given.
    #[cfg(not(feature = "test-instance"))]
    pub fn baked() -> Self {
        // A build for the tests of a phone trusts a test certificate, and no test sends a report.
        if option_env!("FOLIUM_TEST_ROOT").is_some() {
            return Self::default();
        }
        Self::new(
            option_env!("SENTRY_DSN").map(str::to_string),
            option_env!("POSTHOG_KEY").map(str::to_string),
            option_env!("POSTHOG_HOST").map(str::to_string),
        )
    }

    // A test build holds no key of a real service. Its variable names a server of this device.
    #[cfg(feature = "test-instance")]
    pub fn baked() -> Self {
        let Some(port) = std::env::var(crate::test_instance::TestInstance::REPORTS)
            .ok()
            .and_then(|address| reqwest::Url::parse(&address).ok())
            .filter(|url| url.scheme() == "http" && url.host_str() == Some("127.0.0.1"))
            .and_then(|url| url.port())
        else {
            return Self::default();
        };
        Self::new(
            Some(format!("http://test@127.0.0.1:{port}/1")),
            Some("test".to_string()),
            Some(format!("http://127.0.0.1:{port}")),
        )
    }
}
