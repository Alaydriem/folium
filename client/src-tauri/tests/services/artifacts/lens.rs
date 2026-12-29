use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use common::errors::RendererLost;
use folium_lib::services::artifacts::PreviewRenderer;

use super::camera::Camera;

// Counts in place of a webview.
pub struct Lens(pub Arc<Camera>);

impl PreviewRenderer for Lens {
    fn ready(&self) -> bool {
        !self.0.away.load(Ordering::SeqCst)
    }

    async fn render(&self, url: &str) -> Result<Vec<u8>, anyhow::Error> {
        let open = self.0.open.fetch_add(1, Ordering::SeqCst) + 1;
        self.0.most.fetch_max(open, Ordering::SeqCst);
        if self.0.hung.load(Ordering::SeqCst) {
            std::future::pending::<()>().await;
        }
        tokio::time::sleep(Duration::from_millis(30)).await;
        if let Some(file) = self.0.rewrites.lock().unwrap().take() {
            std::fs::write(file, b"<h1>written during the picture</h1>")?;
        }
        self.0.open.fetch_sub(1, Ordering::SeqCst);
        self.0.taken.fetch_add(1, Ordering::SeqCst);
        self.0.order.lock().unwrap().push(url.to_string());
        let breaks = self.0.breaks.lock().unwrap().clone();
        if !breaks.is_empty() && url.contains(&breaks) {
            anyhow::bail!("broken");
        }
        if self.0.lost.load(Ordering::SeqCst) {
            return Err(RendererLost.into());
        }
        if self.0.broken.load(Ordering::SeqCst) {
            anyhow::bail!("broken");
        }
        Ok(format!("picture of {url}").into_bytes())
    }
}
