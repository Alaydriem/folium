use std::path::PathBuf;
use std::sync::Arc;

use chrono::Local;
use common::response::{LinkAnswer, OpenedFile};
use common::structs::{AppEvent, AppSettings, RepoPath};
#[cfg(desktop)]
use tauri::Manager;
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_curia::curia;
use tokio_util::sync::CancellationToken;

use crate::events::EventBus;
use crate::host::{FileRequest, LinkRequest, OpenRequest, SyncHostType};
use crate::services::artifacts::{ArtifactService, ArtifactStorage};
use crate::services::files::FileService;
use crate::services::graph::GraphService;
use crate::services::links::{FoliumLinkFinder, LinkService};
use crate::services::look::LookService;
use crate::services::outside::{OutsideFinder, OutsideWatcher};
use crate::services::read_notes::ReadNotes;
use crate::services::relay::{RelayService, RelayTimes};
use crate::services::remote_images::{NotePictures, RemoteImageService};
use crate::services::reports::{FrontWatch, ReportService, SendTimes, UsageListener};
use crate::services::repos::RepoService;
use crate::services::search::SearchService;
use crate::services::sync::SyncEngine;
use crate::services::trash::TrashService;
use crate::sync_core::SyncCore;
use crate::system_opener::SystemOpener;
#[cfg(desktop)]
use crate::tray::{LoginEntry, LoginItem, LoginStart};

// Not behind one lock: a long sync must not stop a save. Each service guards its own state.
pub struct AppState {
    pub repos: Arc<RepoService>,
    pub files: Arc<FileService>,
    pub read_notes: Arc<ReadNotes>,
    pub trash: Arc<TrashService>,
    pub links: Arc<LinkService>,
    pub search: Arc<SearchService>,
    pub graph: Arc<GraphService>,
    pub look: Arc<LookService>,
    pub outside: Arc<OutsideWatcher>,
    pub sync: Arc<SyncEngine>,
    pub relay: Arc<RelayService>,
    pub artifacts: Arc<ArtifactService>,
    pub pictures: NotePictures,
    pub opener: SystemOpener,
    pub host: Arc<SyncHostType>,
    events: EventBus,
    front: FrontWatch,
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
            read_notes,
            sync,
            host,
            shutdown,
            tokens,
            ..
        } = &*core;
        OpenRequest::listen(events.clone());
        LinkRequest::listen(events.clone());
        FileRequest::listen(events.clone());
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
            read_notes.clone(),
        );
        let search = SearchService::new_shared(repos.clone(), links.clone(), files.clone());
        let graph = GraphService::new_shared(repos.clone(), links.clone(), events.clone());
        let look = LookService::new_shared(repos.clone(), events.clone());
        let artifacts = ArtifactService::new_shared(
            handle,
            paths.clone(),
            repos.clone(),
            files.clone(),
            storage,
        );
        let pictures = NotePictures::new(repos.clone(), RemoteImageService::new_shared());
        let outside =
            OutsideWatcher::new_shared(repos.clone(), events.clone(), shutdown.child_token());

        let relay = RelayService::new_shared(
            repos.clone(),
            sync.clone(),
            tokens.clone(),
            events.clone(),
            shutdown.child_token(),
            RelayTimes::default(),
        );

        Self {
            relay,
            repos: repos.clone(),
            files: files.clone(),
            read_notes: read_notes.clone(),
            trash: trash.clone(),
            links,
            search,
            graph,
            look,
            outside,
            sync: sync.clone(),
            artifacts,
            pictures,
            opener,
            host: host.clone(),
            events: events.clone(),
            front: FrontWatch::new(),
            shutdown: shutdown.clone(),
        }
    }

    // Must run inside the async runtime, because a service can spawn tasks here.
    pub async fn start(&self) {
        // First, so that no save goes without its mark while the notes are read.
        self.sync.listen();
        self.send_reports().await;
        // Its first round waits, and it hears the changes from here on.
        let ahead = self
            .artifacts
            .ahead(self.events.clone(), self.shutdown.child_token());
        tokio::spawn(ahead.run());
        // Before the list is used, so that no clone of this run is older.
        self.repos.sweep_clones().await;
        self.repos.settle_backup().await;
        self.files.start().await;
        self.links.start().await;
        // After the links, which finish a rename that was cut off.
        self.read_notes.start().await;
        self.artifacts.sweep().await;
        self.sync.start().await;
        // A phone that was started unseen waits for its screen.
        self.relay.screen(self.sync.surface().is_some()).await;
        // A phone says nothing when it starts on the screen. A window says when it gets the focus.
        if self.host.is_phone() && self.sync.surface().is_some() {
            self.front.set(true);
        }
    }

    // Only the process with the window sends. The saved switches come first, so that nothing
    // goes out against them.
    async fn send_reports(&self) {
        let Some(reports) = ReportService::installed() else {
            return;
        };
        if let Ok(settings) = self.repos.app_settings().await {
            reports.follow(&settings);
        }
        let listener = UsageListener::new(reports.clone(), self.events.subscribe());
        tokio::spawn(listener.run(self.shutdown.child_token()));
        tokio::spawn(self.front.follow(
            reports.clone(),
            FrontWatch::AGAIN,
            || Local::now().date_naive(),
            self.shutdown.child_token(),
        ));
        tokio::spawn(reports.run(SendTimes::default(), self.shutdown.child_token()));
    }

    // The network block of the window follows the setting at once.
    pub async fn set_app_settings(
        &self,
        settings: AppSettings,
        window: &WebviewWindow,
    ) -> Result<AppSettings, anyhow::Error> {
        let paused = self.repos.sync_paused();
        let wanted = settings.clone();
        let save = async {
            // First, so that a setting is kept only when the system took it.
            #[cfg(desktop)]
            LoginStart::new(&LoginEntry::of(window.app_handle()))
                .follow(settings.start_with_system)?;
            self.repos.set_app_settings(settings).await
        };
        let saved = match ReportService::installed() {
            Some(reports) => reports.change(&wanted, save).await?,
            None => save.await?,
        };
        // "Share" counts the day on which it was pressed.
        self.front.look();
        if saved.sync_paused != paused {
            self.sync.paused_changed().await;
            self.relay.paused_changed().await;
        }
        self.artifacts
            .apply_platform_block(window, saved.external_content);
        Ok(saved)
    }

    // Whether Folium starts at a sign-in is what the system says, not what the file says.
    pub async fn app_settings(&self, app: &AppHandle) -> Result<AppSettings, anyhow::Error> {
        #[allow(unused_mut)]
        let mut settings = self.repos.app_settings().await?;
        #[cfg(desktop)]
        {
            settings.start_with_system = LoginEntry::of(app).is_on().unwrap_or(false);
        }
        #[cfg(mobile)]
        let _ = app;
        Ok(settings)
    }

    // None when no link waits.
    pub async fn take_open_link(&self) -> Result<Option<LinkAnswer>, anyhow::Error> {
        match LinkRequest::take() {
            Some(link) => self.find_link(&link).await.map(Some),
            None => Ok(None),
        }
    }

    pub async fn find_link(&self, link: &str) -> Result<LinkAnswer, anyhow::Error> {
        FoliumLinkFinder::new(self.repos.clone(), self.look.clone())
            .find(link)
            .await
    }

    // The files that wait, each one once.
    pub async fn take_open_files(&self) -> Vec<OpenedFile> {
        let finder = OutsideFinder::new(self.repos.clone());
        let mut opened = Vec::new();
        for file in FileRequest::take() {
            match finder.find(&file).await {
                Ok(found) => opened.push(found),
                Err(_) => {
                    curia::warn!("a file of the system was not opened");
                    let name = OutsideFinder::name_of(&file);
                    opened.push(OpenedFile::Failed { name });
                }
            }
        }
        opened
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

    // The window is in front.
    pub fn resumed(&self) {
        self.came_back();
        self.front.set(true);
    }

    // The person is back. A window that was shown with no focus is not in front yet.
    pub fn came_back(&self) {
        curia::info!("the app came back");
        self.sync.came_back();
        self.events.publish(AppEvent::Resumed);
        self.follow_screen(true);
    }

    // Saves what waits in memory, because the app can end without a word from here on.
    pub fn backgrounded(&self) {
        self.artifacts.flush();
        self.front.set(false);
    }

    // A phone took the app from the screen.
    pub fn left(&self) {
        self.backgrounded();
        self.sync.leave();
        self.follow_screen(false);
    }

    // Only a phone lets go of the sync server when Folium is not on the screen.
    fn follow_screen(&self, on: bool) {
        if self.host.is_phone() {
            tauri::async_runtime::spawn(self.relay.screen(on));
        }
    }

    pub async fn stop(&self) {
        // First, so that a slow sync cannot cost the last writes.
        self.artifacts.flush();
        // Before the cancel below: the engine makes the last versions, and then cancels the
        // token that all services share.
        self.sync.stop().await;
        self.shutdown.cancel();
        // After the last writes, so that their stamps are kept for the next start.
        self.read_notes.stop().await;
        self.relay.stop().await;
    }
}
