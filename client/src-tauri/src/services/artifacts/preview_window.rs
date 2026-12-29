use std::sync::atomic::{AtomicU64, Ordering};

use tauri::{AppHandle, Manager};

use super::PreviewRenderer;
#[cfg(any(target_os = "macos", target_os = "ios"))]
use crate::app_state::AppState;
#[cfg(any(target_os = "macos", target_os = "ios"))]
use tauri::http::Request;

// Takes the picture of a page in a window of its own, which is never shown. The window has no
// capability, so it can call no command, and it gets the browser arguments of the main window.
pub struct PreviewWindow {
    handle: AppHandle,
    // Each window needs a label that no window before it had.
    count: AtomicU64,
}

impl PreviewWindow {
    pub fn new(handle: AppHandle) -> Self {
        #[cfg(target_os = "android")]
        super::preview_phone::PreviewPhone::serve_from(handle.clone());
        Self {
            handle,
            count: AtomicU64::new(0),
        }
    }

    // A preview window is a window of the app, so the app cannot end while one is open.
    pub fn destroy_all(handle: &AppHandle) {
        for (label, window) in handle.webview_windows() {
            if label.starts_with("preview-") {
                #[cfg(windows)]
                super::preview_capture::PreviewCapture::end(&window);
                #[cfg(not(windows))]
                let _ = window.destroy();
            }
        }
    }
}

impl PreviewRenderer for PreviewWindow {
    #[cfg(target_os = "android")]
    fn ready(&self) -> bool {
        super::preview_phone::PreviewPhone::ready()
    }

    #[cfg(target_os = "android")]
    async fn render(&self, url: &str) -> Result<Vec<u8>, anyhow::Error> {
        let _ = self.count.load(Ordering::Relaxed);
        super::preview_phone::PreviewPhone::render(&self.handle, url).await
    }

    #[cfg(target_os = "ios")]
    fn ready(&self) -> bool {
        super::preview_apple::PreviewApple::ready()
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    fn ready(&self) -> bool {
        self.handle
            .get_webview_window("main")
            .is_some_and(|window| {
                window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(true)
            })
    }

    #[cfg(windows)]
    async fn render(&self, url: &str) -> Result<Vec<u8>, anyhow::Error> {
        let label = format!("preview-{}", self.count.fetch_add(1, Ordering::Relaxed));
        super::preview_capture::PreviewCapture::open(&self.handle, label, url)?
            .picture()
            .await
    }

    #[cfg(any(target_os = "macos", target_os = "ios"))]
    async fn render(&self, url: &str) -> Result<Vec<u8>, anyhow::Error> {
        let _ = self.count.load(Ordering::Relaxed);
        let app = self
            .handle
            .get_webview_window("main")
            .ok_or_else(|| anyhow::anyhow!("the app has no window"))?;
        let handle = self.handle.clone();
        let serve = std::sync::Arc::new(move |request: Request<Vec<u8>>| {
            handle.state::<AppState>().artifacts.serve(&request)
        });
        super::preview_apple::PreviewApple::render(&app, url, serve).await
    }

    #[cfg(not(any(windows, target_os = "android", target_os = "macos", target_os = "ios")))]
    async fn render(&self, _url: &str) -> Result<Vec<u8>, anyhow::Error> {
        let _ = self.count.load(Ordering::Relaxed);
        anyhow::bail!("previews are not made on this platform")
    }
}
