use std::path::PathBuf;
use std::sync::Arc;

use common::structs::{AppEvent, AppSettings, RepoPath};
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_curia::curia;
use tokio_util::sync::CancellationToken;

use crate::events::EventBus;
use crate::host::{OpenRequest, SyncHostType};
use crate::services::artifacts::{ArtifactService, ArtifactStorage};
use crate::services::files::FileService;
use crate::services::graph::GraphService;
use crate::services::links::LinkService;
use crate::services::look::LookService;
use crate::services::remote_images::RemoteImageService;
use crate::services::repos::RepoService;
use crate::services::search::SearchService;
use crate::services::sync::SyncEngine;
use crate::services::trash::TrashService;
use crate::sync_core::SyncCore;
use crate::system_opener::SystemOpener;

// Not behind one lock: a long sync must not stop a save. Each service guards its own state.
pub struct AppState {
    pub repos: Arc<RepoService>,
    pub files: Arc<FileService>,
    pub trash: Arc<TrashService>,
    pub links: Arc<LinkService>,
    pub search: Arc<SearchService>,
    pub graph: Arc<GraphService>,
    pub look: Arc<LookService>,
    pub sync: Arc<SyncEngine>,
    pub artifacts: Arc<ArtifactService>,
    pub remote_images: Arc<RemoteImageService>,
    pub opener: SystemOpener,
    pub host: Arc<SyncHostType>,
    events: EventBus,
    shutdown: CancellationToken,
}

impl AppState {
    pub fn new(handle: AppHandle, core: Arc<SyncCore>, opener: SystemOpener) -> Self {
        let SyncCore {
            paths,
            events,
            repos,
            trash,
            files,
            sync,
            host,
            shutdown,
            ..
        } = &*core;
        OpenRequest::listen(events.clone());
        // A rename takes the stored data of artifacts along, so links has it too.
        let storage = ArtifactStorage::new_shared(
            paths.data_dir.join("artifact_storage"),
            ArtifactStorage::DELAY,
        );
        let links = LinkService::new_shared(
            repos.clone(),
            files.clone(),
            events.clone(),
            shutdown.child_token(),
            storage.clone(),
            paths.data_dir.clone(),
        );
        let search = SearchService::new_shared(repos.clone(), links.clone());
        let graph = GraphService::new_shared(repos.clone(), links.clone(), events.clone());
        let look = LookService::new_shared(repos.clone(), events.clone());
        let artifacts = ArtifactService::new_shared(
            handle,
            paths.clone(),
            repos.clone(),
            files.clone(),
            storage,
        );
        let remote_images = RemoteImageService::new_shared();

        Self {
            repos: repos.clone(),
            files: files.clone(),
            trash: trash.clone(),
            links,
            search,
            graph,
            look,
            sync: sync.clone(),
            artifacts,
            remote_images,
            opener,
            host: host.clone(),
            events: events.clone(),
            shutdown: shutdown.clone(),
        }
    }

    // Must run inside the async runtime, because a service can spawn tasks here.
    pub async fn start(&self) {
        // First, so that no save goes without its mark while the notes are read.
        self.sync.listen();
        // Before the list is used, so that no clone of this run is older.
        self.repos.sweep_clones().await;
        self.files.start().await;
        self.links.start().await;
        self.artifacts.sweep().await;
        self.sync.start().await;
    }

    // The network block of the window follows the setting at once.
    pub async fn set_app_settings(
        &self,
        settings: AppSettings,
        window: &WebviewWindow,
    ) -> Result<AppSettings, anyhow::Error> {
        let saved = self.repos.set_app_settings(settings).await?;
        self.artifacts
            .apply_platform_block(window, saved.external_content);
        Ok(saved)
    }

    // None names the repo folder itself.
    pub async fn local_path(
        &self,
        repo_id: &str,
        path: Option<RepoPath>,
    ) -> Result<PathBuf, anyhow::Error> {
        match path {
            Some(path) => self.files.absolute(repo_id, path).await,
            None => self.repos.root(repo_id),
        }
    }

    pub fn resumed(&self) {
        curia::info!("the app came back");
        self.sync.came_back();
        self.events.publish(AppEvent::Resumed);
    }

    // Saves what waits in memory, because the app can end without a word from here on.
    pub fn backgrounded(&self) {
        self.artifacts.flush();
    }

    // A phone took the app from the screen.
    pub fn left(&self) {
        self.backgrounded();
        self.sync.leave();
    }

    pub async fn stop(&self) {
        // First, so that a slow sync cannot cost the last writes.
        self.artifacts.flush();
        self.shutdown.cancel();
        self.sync.stop().await;
    }
}
