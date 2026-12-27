use std::sync::atomic::{AtomicU64, Ordering};

use tauri::{AppHandle, Manager};

use super::PreviewRenderer;

// Takes the picture of a page in a window of its own, which is never shown. The window has no
// capability, so it can call no command, and it gets the browser arguments of the main window.
pub struct PreviewWindow {
    handle: AppHandle,
    // Each window needs a label that no window before it had.
    count: AtomicU64,
}

impl PreviewWindow {
    pub fn new(handle: AppHandle) -> Self {
        Self {
            handle,
            count: AtomicU64::new(0),
        }
    }

    // A preview window is a window of the app, so the app cannot end while one is open.
    pub fn destroy_all(handle: &AppHandle) {
        for (label, window) in handle.webview_windows() {
            if label.starts_with("preview-") {
                let _ = window.destroy();
            }
        }
    }
}

impl PreviewRenderer for PreviewWindow {
    fn ready(&self) -> bool {
        self.handle
            .get_webview_window("main")
            .is_some_and(|window| !window.is_minimized().unwrap_or(true))
    }

    #[cfg(windows)]
    async fn render(&self, url: &str) -> Result<Vec<u8>, anyhow::Error> {
        let label = format!("preview-{}", self.count.fetch_add(1, Ordering::Relaxed));
        super::preview_capture::PreviewCapture::open(&self.handle, label, url)?
            .picture()
            .await
    }

    #[cfg(not(windows))]
    async fn render(&self, _url: &str) -> Result<Vec<u8>, anyhow::Error> {
        let _ = self.count.load(Ordering::Relaxed);
        anyhow::bail!("previews are not made on this platform")
    }
}
