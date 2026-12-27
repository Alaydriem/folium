use tauri::WebviewWindow;
use tauri_plugin_curia::curia;
use webkit2gtk::{NetworkProxyMode, NetworkProxySettings, WebViewExt, WebsiteDataManagerExt};

// A proxy that is not there takes every request.
pub struct LinuxBlock;

impl LinuxBlock {
    const DEAD_PROXY: &str = "http://127.0.0.1:9";

    pub fn apply(window: &WebviewWindow, external: bool) {
        let applied = window.with_webview(move |webview| {
            let Some(data) = webview.inner().website_data_manager() else {
                curia::warn!("the network block was not set: no data manager");
                return;
            };
            if external {
                data.set_network_proxy_settings(NetworkProxyMode::Default, None);
                return;
            }
            // Only a development build loads its own page over the network.
            let direct: &[&str] = if cfg!(dev) {
                &["localhost:1420", "localhost:1421"]
            } else {
                &[]
            };
            let mut proxy = NetworkProxySettings::new(Some(Self::DEAD_PROXY), direct);
            data.set_network_proxy_settings(NetworkProxyMode::Custom, Some(&mut proxy));
        });
        if let Err(e) = applied {
            curia::warn!("the network block was not set", { "error": e.to_string() });
        }
    }
}
