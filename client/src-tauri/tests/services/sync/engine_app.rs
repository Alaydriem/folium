use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use common::structs::{
    AppEvent, ChangeSource, ConflictAnswer, DeletionAnswer, DeletionQuestion, Repo, RepoChanged,
    RepoPath, RepoSettings, SyncState,
};
use folium_lib::SyncCore;
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::events::EventBus;
use folium_lib::host::{MemoryHost, SyncHostType};
use folium_lib::services::files::FileService;
use folium_lib::services::read_notes::ReadNotes;
use folium_lib::services::repos::RepoService;
use folium_lib::services::sync::{SyncEngine, Unsent};
use folium_lib::services::trash::TrashService;
use tokio_util::sync::CancellationToken;

// The app of one device, with one repo, in a folder of the sandbox.
pub struct EngineApp {
    pub events: EventBus,
    pub repos: Arc<RepoService>,
    pub trash: Arc<TrashService>,
    pub files: Arc<FileService>,
    pub read_notes: Arc<ReadNotes>,
    pub engine: Arc<SyncEngine>,
    pub shutdown: CancellationToken,
    pub tokens: Arc<TokenStore>,
    host: Arc<SyncHostType>,
}

impl EngineApp {
    pub const REPO: &'static str = "test";
    const WAIT: Duration = Duration::from_secs(10);

    // Writes the repo list as the app keeps it, with sync on for the branch `main`.
    pub fn new(data: &Path, root: &Path, change: impl FnOnce(&mut RepoSettings)) -> Self {
        let mut settings = RepoSettings {
            sync_on: true,
            sync_branch: Some("main".to_string()),
            ..RepoSettings::default()
        };
        change(&mut settings);
        let repos = vec![Repo {
            id: Self::REPO.to_string(),
            name: "Test".to_string(),
            root: root.to_string_lossy().into_owned(),
            missing: false,
            settings,
        }];
        fs::create_dir_all(data).expect("data");
        fs::write(data.join("repos.json"), serde_json::to_vec(&repos).unwrap()).expect("list");
        fs::write(
            data.join("settings.json"),
            br#"{"device_name":"PC","show_marks":false,"author_name":null,"author_email":null}"#,
        )
        .expect("settings");
        Self::open(data)
    }

    // The same app data again, as after a restart.
    pub fn open(data: &Path) -> Self {
        Self::open_with(data, TokenStore::memory())
    }

    pub fn open_with(data: &Path, tokens: TokenStore) -> Self {
        Self::on(data, tokens, SyncHostType::Memory(MemoryHost::new()))
    }

    pub fn on_a_computer(data: &Path) -> Self {
        Self::on(data, TokenStore::memory(), SyncHostType::None)
    }

    fn on(data: &Path, tokens: TokenStore, host: SyncHostType) -> Self {
        let paths = AppPaths::new(data.to_path_buf(), data.join("cache"));
        let core = SyncCore::new(paths, Arc::new(tokens), Arc::new(host));
        Self {
            events: core.events.clone(),
            repos: core.repos.clone(),
            trash: core.trash.clone(),
            files: core.files.clone(),
            read_notes: core.read_notes.clone(),
            engine: core.sync.clone(),
            shutdown: core.shutdown.clone(),
            tokens: core.tokens.clone(),
            host: core.host.clone(),
        }
    }

    // What Folium asked of the system, in order.
    pub fn calls(&self) -> Vec<String> {
        self.memory().calls()
    }

    // As `calls`, without the notices.
    pub fn time_calls(&self) -> Vec<String> {
        let mut calls = self.calls();
        calls.retain(|call| ["queue_retry", "begin_time", "end_time"].contains(&call.as_str()));
        calls
    }

    pub fn expire(&self) {
        self.memory().expire();
    }

    fn memory(&self) -> &MemoryHost {
        match &*self.host {
            SyncHostType::Memory(host) => host,
            SyncHostType::None => panic!("not the host of a test"),
        }
    }

    // As the switch of the device does it.
    pub async fn pause(&self, paused: bool) {
        let mut settings = self.repos.app_settings().await.expect("settings");
        settings.sync_paused = paused;
        self.repos.set_app_settings(settings).await.expect("save");
        self.engine.paused_changed().await;
    }

    pub async fn sync(&self) -> SyncState {
        self.engine.sync_now(Self::REPO).await.expect("sync")
    }

    pub async fn state(&self) -> SyncState {
        self.engine.state(Self::REPO).await.expect("state")
    }

    pub fn unsent(&self) -> Option<Unsent> {
        self.engine.unsent(Self::REPO)
    }

    // Starts the engine and waits for the end of its first sync.
    pub async fn started(&self) {
        self.engine.start().await;
        let started = Instant::now();
        while !matches!(
            self.state().await,
            SyncState::Idle { at_ms: Some(_), .. } | SyncState::Offline { .. }
        ) {
            assert!(started.elapsed() < Self::WAIT, "no first sync");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    // Writes a note as the editor does, and waits until the engine heard of it.
    pub async fn save(&self, root: &Path, path: &str, text: &str) {
        let before = self.unsent().map_or(0, |mark| mark.change);
        fs::write(root.join(path), text).expect("write");
        Self::tell_saved(&self.events, path);
        self.until(|mark| mark.is_some_and(|mark| mark.change > before))
            .await;
    }

    pub fn tell_saved(events: &EventBus, path: &str) {
        Self::tell(events, path, ChangeSource::Saved);
    }

    // As the watcher does it for a write of another program.
    pub fn tell_outside(events: &EventBus, path: &str) {
        Self::tell(events, path, ChangeSource::Outside);
    }

    fn tell(events: &EventBus, path: &str, source: ChangeSource) {
        events.publish(AppEvent::RepoChanged(RepoChanged {
            repo_id: Self::REPO.to_string(),
            paths: vec![path.to_string()],
            source,
        }));
    }

    pub async fn until(&self, wanted: impl Fn(Option<&Unsent>) -> bool) {
        let started = Instant::now();
        while !wanted(self.unsent().as_ref()) {
            assert!(started.elapsed() < Self::WAIT, "{:?}", self.unsent());
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    pub async fn answer(&self, answer: DeletionAnswer) -> SyncState {
        self.engine
            .answer_deletions(Self::REPO, answer)
            .await
            .expect("answer")
    }

    pub async fn resolve(&self, path: &str, answer: ConflictAnswer) -> SyncState {
        let path = RepoPath::new(path).expect("path");
        self.engine
            .answer_conflict(Self::REPO, path, answer)
            .await
            .expect("answer")
    }

    pub async fn trashed(&self) -> Vec<String> {
        let items = self.trash.list(Self::REPO).await.expect("trash");
        let mut paths: Vec<String> = items.into_iter().map(|item| item.path).collect();
        paths.sort();
        paths
    }

    pub fn question(state: &SyncState) -> DeletionQuestion {
        match state {
            SyncState::NeedsYou {
                deletions: Some(question),
                ..
            } => question.clone(),
            other => panic!("no question: {other:?}"),
        }
    }

    pub fn paused(state: &SyncState) -> String {
        match state {
            SyncState::Paused { reason } => reason.clone(),
            other => panic!("not paused: {other:?}"),
        }
    }

    pub fn idle(state: &SyncState) {
        assert!(
            matches!(state, SyncState::Idle { at_ms: Some(_), .. }),
            "{state:?}"
        );
    }

    // Every file below a repo folder but git's own, with its text.
    pub fn texts(root: &Path) -> Vec<(PathBuf, String)> {
        let mut texts: Vec<(PathBuf, String)> = walkdir::WalkDir::new(root)
            .into_iter()
            .filter_entry(|entry| entry.file_name() != ".git")
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_file())
            .map(|entry| {
                let relative = entry.path().strip_prefix(root).unwrap().to_path_buf();
                let text = fs::read_to_string(entry.path()).expect("text");
                (relative, text)
            })
            .collect();
        texts.sort();
        texts
    }
}

impl Drop for EngineApp {
    fn drop(&mut self) {
        self.shutdown.cancel();
    }
}
