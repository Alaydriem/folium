use std::future::Future;

// Takes a picture of one page.
pub trait PreviewRenderer: Send + Sync {
    // False while no picture must be taken, for example when the app is in the background.
    fn ready(&self) -> bool;

    // The page at `url` as a JPEG picture.
    fn render(&self, url: &str) -> impl Future<Output = Result<Vec<u8>, anyhow::Error>> + Send;
}
