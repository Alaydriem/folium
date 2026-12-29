use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use common::structs::{RelayState, Repo, RepoSettings, SyncState};
use folium_lib::services::relay::{RelayChannel, RelayService, RelayTimes};
use folium_server::App;

use super::super::sync::engine_app::EngineApp;

// One device: the app with its repo, and its connection to the sync server.
pub struct RelayDevice {
    pub app: EngineApp,
    pub relay: Arc<RelayService>,
}

impl RelayDevice {
    pub const WAIT: Duration = Duration::from_secs(5);

    pub fn times() -> RelayTimes {
        RelayTimes {
            first_wait: Duration::from_millis(50),
            longest_wait: Duration::from_millis(200),
            ring_gap: Duration::from_millis(300),
            ..RelayTimes::default()
        }
    }

    pub fn new(app: EngineApp, times: RelayTimes) -> Self {
        let relay = RelayService::new_shared(
            app.repos.clone(),
            app.engine.clone(),
            app.tokens.clone(),
            app.events.clone(),
            app.shutdown.child_token(),
            times,
        );
        Self { app, relay }
    }

    pub async fn started(data: &Path, root: &Path, times: RelayTimes) -> Self {
        let app = EngineApp::new(data, root, |_| {});
        app.started().await;
        Self::new(app, times)
    }

    pub fn invite(server: &App) -> String {
        server
            .invites()
            .invite(SystemTime::now())
            .expect("invite")
            .1
            .to_string()
    }

    pub async fn joined(&self, address: &str, code: &str) {
        self.relay.join(address, code).await.expect("join");
        self.until("connected", || {
            self.relay.state().state == RelayState::Connected
        })
        .await;
    }

    pub async fn until(&self, what: &str, done: impl Fn() -> bool) {
        let started = Instant::now();
        while !done() {
            assert!(started.elapsed() < Self::WAIT, "no {what}");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    // The channel of the repo in this folder, whose origin is a folder too.
    pub fn channel(root: &Path, address: &str) -> String {
        let first = RelayChannel::first_commit(root).expect("a first commit");
        RelayChannel::of(&first, address)
    }

    // Writes the repo list again with one repo more, with sync on.
    pub fn add_repo(data: &Path, id: &str, root: &Path) {
        let list = data.join("repos.json");
        let mut repos: Vec<Repo> =
            serde_json::from_slice(&fs::read(&list).expect("list")).expect("repos");
        repos.push(Repo {
            id: id.to_string(),
            name: id.to_string(),
            root: root.to_string_lossy().into_owned(),
            missing: false,
            settings: RepoSettings {
                sync_on: true,
                sync_branch: Some("main".to_string()),
                ..RepoSettings::default()
            },
        });
        fs::write(list, serde_json::to_vec(&repos).expect("json")).expect("list");
    }

    pub async fn synced(&self, repo_id: &str) {
        let started = Instant::now();
        while !matches!(
            self.app.engine.state(repo_id).await,
            Ok(SyncState::Idle { at_ms: Some(_), .. })
        ) {
            assert!(started.elapsed() < Self::WAIT, "no first sync of {repo_id}");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }
}
