use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use common::request::AddRepo;
use common::structs::{Repo, RepoSettings};
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::events::EventBus;
use folium_lib::services::repos::RepoService;
use folium_lib::services::sync::RepoProvisioner;
use tempfile::TempDir;

// The data folder of an app, which a system can move to another place.
pub struct MovedApp {
    pub dir: TempDir,
    pub data: PathBuf,
}

impl MovedApp {
    pub fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("first");
        fs::create_dir_all(&data).unwrap();
        Self { dir, data }
    }

    // The service of an app that starts now.
    pub fn service(&self) -> Arc<RepoService> {
        let tokens = Arc::new(TokenStore::memory());
        RepoService::new_shared(
            AppPaths::new(self.data.clone(), self.dir.path().join("cache")),
            tokens.clone(),
            RepoProvisioner::new_shared(tokens),
            EventBus::new(),
        )
    }

    pub async fn add_own(&self) -> Repo {
        let request = AddRepo::New {
            root: None,
            name: None,
            dye: None,
            icon: None,
        };
        self.service().add(request).await.unwrap()
    }

    pub fn move_to(&mut self, name: &str) {
        let target = self.dir.path().join(name);
        fs::rename(&self.data, &target).unwrap();
        self.data = target;
    }

    pub fn write_list(&self, root: &str) {
        let repos = vec![Repo {
            id: "test".to_string(),
            name: "Garden".to_string(),
            root: root.to_string(),
            missing: false,
            settings: RepoSettings::default(),
        }];
        let bytes = serde_json::to_vec(&repos).unwrap();
        fs::write(self.data.join("repos.json"), bytes).unwrap();
    }

    pub fn text(&self, name: &str) -> String {
        fs::read_to_string(self.data.join(name)).unwrap()
    }
}
