use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use common::request::SaveRequest;
use common::response::SaveOutcome;
use common::structs::{Repo, RepoPath, RepoSettings, TextEdit};
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::events::EventBus;
use folium_lib::services::files::FileService;
use folium_lib::services::repos::RepoService;
use folium_lib::services::sync::RepoProvisioner;
use folium_lib::services::trash::TrashService;
use tempfile::TempDir;
use tokio_util::sync::CancellationToken;

// One repo in a temporary folder, with the services that work on it.
pub struct Fixture {
    pub dir: TempDir,
    pub root: PathBuf,
    pub data: PathBuf,
    pub events: EventBus,
    pub repos: Arc<RepoService>,
    pub tokens: Arc<TokenStore>,
    pub trash: Arc<TrashService>,
    pub files: Arc<FileService>,
    pub shutdown: CancellationToken,
}

impl Fixture {
    pub const REPO: &'static str = "test";

    pub fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("repo");
        let data = dir.path().join("data");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&data).unwrap();

        // The repo list as the app keeps it, so no test needs a git repo to add one.
        let repos = vec![Repo {
            id: Self::REPO.to_string(),
            name: "Test".to_string(),
            root: root.to_string_lossy().into_owned(),
            missing: false,
            settings: RepoSettings::default(),
        }];
        fs::write(data.join("repos.json"), serde_json::to_vec(&repos).unwrap()).unwrap();

        let paths = AppPaths::new(data.clone(), dir.path().join("cache"));
        let events = EventBus::new();
        let tokens = Arc::new(TokenStore::memory());
        let repos = RepoService::new_shared(
            paths.clone(),
            tokens.clone(),
            RepoProvisioner::new_shared(tokens.clone()),
            events.clone(),
        );
        let trash = TrashService::new_shared(paths, repos.clone(), events.clone());
        let shutdown = CancellationToken::new();
        let files = FileService::new_shared(
            repos.clone(),
            trash.clone(),
            events.clone(),
            shutdown.clone(),
        );

        Self {
            dir,
            root,
            data,
            events,
            repos,
            tokens,
            trash,
            files,
            shutdown,
        }
    }

    pub fn path(path: &str) -> RepoPath {
        RepoPath::new(path).unwrap()
    }

    pub fn on_disk(&self, path: &str) -> PathBuf {
        Self::path(path).to_path(&self.root)
    }

    pub fn write(&self, path: &str, bytes: &[u8]) {
        let file = self.on_disk(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, bytes).unwrap();
    }

    pub fn read(&self, path: &str) -> Vec<u8> {
        fs::read(self.on_disk(path)).unwrap()
    }

    pub fn edit(from: u32, to: u32, insert: &str) -> TextEdit {
        TextEdit {
            from,
            to,
            insert: insert.to_string(),
        }
    }

    // An edit of the first place where `old` stands in the document text.
    pub fn replace(text: &str, old: &str, new: &str) -> TextEdit {
        let at = text.find(old).unwrap();
        let from = text[..at].encode_utf16().count() as u32;
        Self::edit(from, from + old.encode_utf16().count() as u32, new)
    }

    pub async fn save(
        &self,
        path: &str,
        edits: Vec<TextEdit>,
    ) -> Result<SaveOutcome, anyhow::Error> {
        let document = self.files.open(Self::REPO, Self::path(path)).await?;
        self.save_from(path, document.version, edits).await
    }

    pub async fn save_from(
        &self,
        path: &str,
        base_version: String,
        edits: Vec<TextEdit>,
    ) -> Result<SaveOutcome, anyhow::Error> {
        let request = SaveRequest {
            path: Self::path(path),
            base_version,
            edits,
        };
        self.files.save(Self::REPO, request).await
    }

    pub async fn text(&self, path: &str) -> String {
        let document = self.files.open(Self::REPO, Self::path(path)).await;
        document.unwrap().text
    }

    // Every file name below the repo root, in order.
    pub fn names(&self) -> Vec<String> {
        let mut names: Vec<String> = walkdir::WalkDir::new(&self.root)
            .into_iter()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_file())
            .map(|entry| {
                let relative = entry.path().strip_prefix(&self.root).unwrap();
                relative.to_string_lossy().replace('\\', "/")
            })
            .collect();
        names.sort();
        names
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        self.shutdown.cancel();
    }
}
