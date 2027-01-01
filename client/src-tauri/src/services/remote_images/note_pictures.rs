use std::sync::Arc;

use super::{HttpsTransport, ImageTransport, RemoteImageService, Resolve, SystemResolver};
use crate::services::outside::OutsideBoard;
use crate::services::repos::RepoService;

// The web pictures of notes. A file outside a notebook can be from anyone, so its pictures follow
// the setting for external content.
pub struct NotePictures<R: Resolve = SystemResolver, T: ImageTransport = HttpsTransport> {
    repos: Arc<RepoService>,
    web: Arc<RemoteImageService<R, T>>,
}

impl<R: Resolve, T: ImageTransport> NotePictures<R, T> {
    pub fn new(repos: Arc<RepoService>, web: Arc<RemoteImageService<R, T>>) -> Self {
        Self { repos, web }
    }

    // Gives the image as a `data:` URL.
    pub async fn load(&self, repo_id: &str, url: &str) -> Result<String, anyhow::Error> {
        if OutsideBoard::is_outside(repo_id) && !self.repos.external_content() {
            anyhow::bail!("Web pictures are off for files outside a notebook");
        }
        self.web.load(url).await
    }
}
