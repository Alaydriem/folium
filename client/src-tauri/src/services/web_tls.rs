use reqwest::ClientBuilder;

// The TLS set-up that every web client of the app shares.
pub(crate) struct WebTls;

impl WebTls {
    // reqwest is built without a TLS provider. rustls marks ring as deprecated, but the other
    // provider would link a second crypto library. An error means one is installed already.
    pub fn install_provider() {
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    }

    // Android checks system certificates only after a Java set-up, so it gets the Mozilla roots.
    // The other systems check with their own store.
    pub fn with_roots(builder: ClientBuilder) -> ClientBuilder {
        #[cfg(target_os = "android")]
        let builder = builder.tls_certs_only(
            webpki_root_certs::TLS_SERVER_ROOT_CERTS
                .iter()
                .filter_map(|cert| reqwest::Certificate::from_der(cert).ok())
                .chain(Self::test_root()),
        );
        builder
    }

    // The root of the git server that the phone tests start on the PC. The build script refuses
    // the variable in a release build.
    #[cfg(all(target_os = "android", debug_assertions))]
    fn test_root() -> Option<reqwest::Certificate> {
        use base64::Engine;

        let coded = option_env!("FOLIUM_TEST_ROOT")?;
        let der = base64::engine::general_purpose::STANDARD
            .decode(coded)
            .ok()?;
        reqwest::Certificate::from_der(&der).ok()
    }

    #[cfg(all(target_os = "android", not(debug_assertions)))]
    fn test_root() -> Option<reqwest::Certificate> {
        None
    }
}
