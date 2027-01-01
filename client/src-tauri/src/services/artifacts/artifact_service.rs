use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use super::{
    ArtifactListing, ArtifactProtocol, ArtifactStorage, PlatformBlock, PreviewAhead,
    PreviewService, PreviewWindow,
};
use crate::app_paths::AppPaths;
use crate::events::EventBus;
use crate::services::files::{FileService, TreeBuilder};
use crate::services::repos::RepoService;
use common::response::ArtifactAccess;
use common::structs::{ArtifactItem, EntryKind, RepoPath, VersionPlace};
use tauri::http::{Request, Response};
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_curia::curia;
use tokio_util::sync::CancellationToken;

pub struct ArtifactService {
    repos: Arc<RepoService>,
    files: Arc<FileService>,
    protocol: Arc<ArtifactProtocol>,
    storage: Arc<ArtifactStorage>,
    previews: Arc<PreviewService<PreviewWindow>>,
    // The setting as it was when the window was made.
    window_external: AtomicBool,
}

impl ArtifactService {
    pub fn new(
        handle: AppHandle,
        paths: AppPaths,
        repos: Arc<RepoService>,
        files: Arc<FileService>,
        storage: Arc<ArtifactStorage>,
    ) -> Self {
        let protocol = ArtifactProtocol::new_shared(repos.clone());
        // No picture is taken on Linux.
        let previews = Arc::new(PreviewService::new(
            paths.cache_dir.join("previews"),
            PreviewWindow::new(handle),
            cfg!(any(
                windows,
                target_os = "android",
                target_os = "macos",
                target_os = "ios"
            )),
        ));
        Self {
            window_external: AtomicBool::new(false),
            protocol,
            storage,
            previews,
            repos,
            files,
        }
    }

    pub fn new_shared(
        handle: AppHandle,
        paths: AppPaths,
        repos: Arc<RepoService>,
        files: Arc<FileService>,
        storage: Arc<ArtifactStorage>,
    ) -> Arc<Self> {
        Arc::new(Self::new(handle, paths, repos, files, storage))
    }

    // The work that makes the pictures before a list asks for them. The app runs it.
    pub fn ahead(
        &self,
        events: EventBus,
        shutdown: CancellationToken,
    ) -> PreviewAhead<PreviewWindow> {
        PreviewAhead::new(
            self.repos.clone(),
            self.protocol.clone(),
            self.previews.clone(),
            events,
            shutdown,
        )
    }

    pub async fn list(&self, repo_id: &str) -> Result<Vec<ArtifactItem>, anyhow::Error> {
        let root = self.repos.root(repo_id)?;
        let previews = self.previews.clone();
        let protocol = self.protocol.clone();
        let storage = self.storage.clone();
        let repo_id = repo_id.to_string();
        tokio::task::spawn_blocking(move || {
            let mut items = ArtifactListing::of(&root)?;
            Self::count_missing(&storage, &repo_id, &root);
            let pages: Vec<RepoPath> = items
                .iter()
                .filter_map(|item| {
                    let path = RepoPath::new(&item.path).ok()?;
                    previews
                        .pictured(item.kind, &path.to_path(&root))
                        .then_some(path)
                })
                .collect();
            previews.sweep(&repo_id, &pages);
            for item in &mut items {
                let path = RepoPath::new(&item.path)?;
                // A small picture is its own preview, and a PDF file has none.
                (item.preview, item.waits) = match item.kind {
                    EntryKind::Image => {
                        let own = protocol.file_url(&repo_id, &path).ok();
                        previews.shown(&repo_id, &path, &path.to_path(&root), own)
                    }
                    EntryKind::Artifact => (
                        previews.cached(&repo_id, &path, &path.to_path(&root)),
                        false,
                    ),
                    _ => (None, false),
                };
            }
            Ok(items)
        })
        .await?
    }

    // Ages the stored data of pages that are gone, in every repo. The app calls it at its start,
    // so that the days count also when no list is shown.
    pub async fn sweep(&self) {
        let repos = match self.repos.list().await {
            Ok(repos) => repos,
            Err(e) => {
                curia::warn!("could not list the repos", { "error": e.to_string() });
                return;
            }
        };
        for repo in repos {
            let Ok(root) = self.repos.root(&repo.id) else {
                continue;
            };
            let storage = self.storage.clone();
            let swept = tokio::task::spawn_blocking(move || {
                Self::count_missing(&storage, &repo.id, &root);
            });
            if let Err(e) = swept.await {
                curia::warn!("could not age old storage", { "error": e.to_string() });
            }
        }
    }

    // The address of the picture of a page or of a large picture file, which is taken now when
    // none is kept. For a picture file that needs no copy, the file's own. An error says that no
    // copy of a large picture will be made.
    pub async fn preview(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<Option<String>, anyhow::Error> {
        let file = self.files.absolute(repo_id, path.clone()).await?;
        if TreeBuilder::kind(path.as_str()) != EntryKind::Image {
            let url = self.protocol.preview_url(repo_id, &path)?;
            return Ok(self.previews.ask(repo_id, &path, &file, &url).await);
        }
        let own = self.protocol.file_url(repo_id, &path)?;
        let previews = self.previews.clone();
        let (id, asked, at) = (repo_id.to_string(), path.clone(), file.clone());
        let (shown, waits) =
            tokio::task::spawn_blocking(move || previews.shown(&id, &asked, &at, Some(own)))
                .await?;
        if !waits {
            return match shown {
                Some(address) => Ok(Some(address)),
                None => Err(anyhow::anyhow!("no copy of the picture can be made")),
            };
        }
        let url = self.protocol.copy_url(repo_id, &path)?;
        let made = self.previews.ask(repo_id, &path, &file, &url).await;
        if made.is_none() {
            let previews = self.previews.clone();
            let id = repo_id.to_string();
            if tokio::task::spawn_blocking(move || previews.gave_up(&id, &path, &file)).await? {
                anyhow::bail!("no copy of the picture can be made");
            }
        }
        Ok(made)
    }

    pub async fn access(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<ArtifactAccess, anyhow::Error> {
        let protocol = self.protocol.clone();
        let id = repo_id.to_string();
        let mut access = tokio::task::spawn_blocking(move || protocol.access(&id, &path)).await??;
        access.restart = self.window_differs(access.external);
        Ok(access)
    }

    // As `access`, for a page as one sync of a notebook holds it.
    pub async fn past_access(
        &self,
        repo_id: &str,
        place: VersionPlace,
    ) -> Result<ArtifactAccess, anyhow::Error> {
        let protocol = self.protocol.clone();
        let id = repo_id.to_string();
        let mut access =
            tokio::task::spawn_blocking(move || protocol.past_access(&id, &place)).await??;
        access.restart = self.window_differs(access.external);
        Ok(access)
    }

    // The address of the picture of an old page. None when no picture can be made.
    pub async fn past_picture(
        &self,
        repo_id: &str,
        place: VersionPlace,
    ) -> Result<Option<String>, anyhow::Error> {
        if !self.previews.takes() {
            return Ok(None);
        }
        let protocol = self.protocol.clone();
        let (id, asked) = (repo_id.to_string(), place.clone());
        let url = tokio::task::spawn_blocking(move || protocol.past_preview_url(&id, &asked));
        let Some(url) = url.await?? else {
            return Ok(None);
        };
        Ok(self.previews.past(repo_id, &place, &url).await)
    }

    pub async fn storage_get(
        &self,
        repo_id: &str,
        path: RepoPath,
        key: String,
    ) -> Result<Option<String>, anyhow::Error> {
        self.stored(repo_id, move |storage, repo_id| {
            storage.get(repo_id, &path, &key)
        })
        .await
    }

    // A value of None removes the key.
    pub async fn storage_set(
        &self,
        repo_id: &str,
        path: RepoPath,
        key: String,
        value: Option<String>,
    ) -> Result<(), anyhow::Error> {
        self.stored(repo_id, move |storage, repo_id| {
            storage.set(repo_id, &path, key, value)
        })
        .await
    }

    // Every key and value, for the page's storage to be full before its scripts run.
    pub async fn storage_all(
        &self,
        repo_id: &str,
        path: RepoPath,
    ) -> Result<BTreeMap<String, String>, anyhow::Error> {
        self.stored(repo_id, move |storage, repo_id| storage.all(repo_id, &path))
            .await
    }

    pub async fn storage_clear(&self, repo_id: &str, path: RepoPath) -> Result<(), anyhow::Error> {
        self.stored(repo_id, move |storage, repo_id| {
            storage.clear(repo_id, &path)
        })
        .await
    }

    // Writes the storage that waits. The app calls it before it exits.
    pub fn flush(&self) {
        self.storage.flush();
    }

    // The address at which the page can show an image of the repo.
    pub async fn file_url(&self, repo_id: &str, path: RepoPath) -> Result<String, anyhow::Error> {
        self.protocol.file_url(repo_id, &path)
    }

    // Answers the artifact protocol. It runs on a blocking thread.
    pub fn serve(&self, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
        self.previews
            .serve(request)
            .unwrap_or_else(|| self.protocol.serve(request))
    }

    // The network block of the platforms that set it on the window, as the setting says.
    pub fn apply_platform_block(&self, window: &WebviewWindow, external: bool) {
        PlatformBlock::apply(window, external);
    }

    // What the setting was when the window was made.
    pub fn made_window(&self, external: bool) {
        self.window_external.store(external, Ordering::SeqCst);
        self.protocol.hold(cfg!(windows) && !external);
    }

    // The block of a Windows window cannot change while the window lives.
    pub fn restart_needed(&self) -> bool {
        self.window_differs(self.repos.external_content())
    }

    fn window_differs(&self, external: bool) -> bool {
        cfg!(windows) && self.window_external.load(Ordering::SeqCst) != external
    }

    // Old data that cannot go now stops nothing.
    fn count_missing(storage: &ArtifactStorage, repo_id: &str, root: &Path) {
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |since| since.as_millis() as u64);
        if let Err(e) = storage.sweep(repo_id, root, now_ms) {
            curia::warn!("could not age old storage", {
                "repo_id": repo_id,
                "error": e.to_string(),
            });
        }
    }

    // Storage work reads and writes the disk, so it runs on a blocking thread.
    async fn stored<T: Send + 'static>(
        &self,
        repo_id: &str,
        action: impl FnOnce(&Arc<ArtifactStorage>, &str) -> Result<T, anyhow::Error> + Send + 'static,
    ) -> Result<T, anyhow::Error> {
        let storage = self.storage.clone();
        let repo_id = repo_id.to_string();
        tokio::task::spawn_blocking(move || action(&storage, &repo_id)).await?
    }
}
