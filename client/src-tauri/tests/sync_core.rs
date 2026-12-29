use std::fs;
use std::sync::Arc;
use std::time::Duration;

use common::structs::{AppEvent, Repo, RepoSettings, SyncState};
use folium_lib::SyncCore;
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::host::SyncHostType;
use tempfile::TempDir;

struct Device {
    dir: TempDir,
}

impl Device {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("repo");
        fs::create_dir_all(&root).unwrap();
        let repos = vec![Repo {
            id: "test".to_string(),
            name: "Test".to_string(),
            root: root.to_string_lossy().into_owned(),
            missing: false,
            settings: RepoSettings {
                sync_on: true,
                ..RepoSettings::default()
            },
        }];
        fs::write(
            dir.path().join("repos.json"),
            serde_json::to_vec(&repos).unwrap(),
        )
        .unwrap();
        Self { dir }
    }

    fn core(&self) -> SyncCore {
        SyncCore::new(
            AppPaths::new(self.dir.path().to_path_buf(), self.dir.path().join("cache")),
            Arc::new(TokenStore::memory()),
            Arc::new(SyncHostType::None),
        )
    }

    fn write(&self, path: &str) {
        fs::write(self.dir.path().join("repo").join(path), "text\n").unwrap();
    }
}

#[tokio::test]
async fn a_background_run_and_the_window_share_one_core() {
    let device = Device::new();
    let failed = SyncCore::shared(|| Err(anyhow::anyhow!("no folder yet")));
    assert!(failed.is_err());

    let background = SyncCore::shared(|| Ok(device.core())).unwrap();
    let window = SyncCore::shared(|| panic!("a second core")).unwrap();

    assert!(Arc::ptr_eq(&background, &window));
    assert!(Arc::ptr_eq(
        &background.repos.write_lock("test"),
        &window.repos.write_lock("test")
    ));
}

#[tokio::test]
async fn the_core_alone_starts_no_timer_and_no_watcher() {
    let device = Device::new();
    let core = device.core();
    let mut events = core.events.subscribe();

    device.write("a.md");
    tokio::time::sleep(Duration::from_secs(1)).await;

    assert!(events.try_recv().is_err());
    assert_eq!(
        core.sync.state("test").await.unwrap(),
        SyncState::Idle {
            at_ms: None,
            local: false
        }
    );

    // The same change is seen as soon as the window starts the watchers.
    core.files.start().await;
    device.write("b.md");
    let event = tokio::time::timeout(Duration::from_secs(10), events.recv()).await;
    assert!(
        matches!(event, Ok(Ok(AppEvent::RepoChanged(_)))),
        "{event:?}"
    );
    core.shutdown.cancel();
}
