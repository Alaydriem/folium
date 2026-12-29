use std::fs;
use std::path::PathBuf;
use std::time::Duration;

use common::request::AddRepo;
use common::structs::{Repo, SyncState};

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;

// A folder of notes with no git, added as a person adds it, with a name for its versions.
struct Alone {
    sandbox: Sandbox,
    app: EngineApp,
    root: PathBuf,
    repo: Repo,
}

impl Alone {
    async fn new() -> Self {
        let sandbox = Sandbox::new(false);
        let root = sandbox.path().join("garden");
        fs::create_dir_all(&root).expect("folder");
        let app = EngineApp::open(&sandbox.path().join("app"));
        let mut settings = app.repos.app_settings().await.expect("settings");
        settings.author_name = Some("Tester".to_string());
        settings.author_email = Some("tester@example.invalid".to_string());
        app.repos.set_app_settings(settings).await.expect("author");
        let repo = app
            .repos
            .add(AddRepo::New {
                root: Some(root.to_string_lossy().into_owned()),
                name: None,
                dye: None,
                icon: None,
            })
            .await
            .expect("add");
        Self {
            sandbox,
            app,
            root,
            repo,
        }
    }

    async fn write(&self, path: &str, text: &str) -> SyncState {
        fs::write(self.root.join(path), text).expect("write");
        self.sync().await
    }

    async fn sync(&self) -> SyncState {
        self.app.engine.sync_now(&self.repo.id).await.expect("sync")
    }

    async fn versions(&self) -> usize {
        let history = self.app.engine.history(&self.repo.id).await;
        history.expect("history").len()
    }
}

#[tokio::test]
async fn a_notebook_with_no_address_keeps_versions() {
    let notes = Alone::new().await;

    let state = notes.write("Beans.md", "Sow in May.\n").await;

    assert_eq!(notes.versions().await, 1);
    assert!(
        matches!(
            state,
            SyncState::Idle {
                at_ms: Some(_),
                local: true
            }
        ),
        "{state:?}"
    );
    assert_eq!(notes.app.engine.unsent(&notes.repo.id), None);
}

#[tokio::test]
async fn a_new_notebook_is_only_on_this_device_before_a_run() {
    let notes = Alone::new().await;

    let state = notes.app.engine.state(&notes.repo.id).await.expect("state");

    assert_eq!(
        state,
        SyncState::Idle {
            at_ms: None,
            local: true
        }
    );
}

#[tokio::test]
async fn a_stored_time_does_not_hide_that_a_notebook_is_only_here() {
    let sandbox = Sandbox::new(false);
    let root = sandbox.path().join("shed");
    sandbox.git(sandbox.path(), &["init", "-q", "shed"]);
    let data = sandbox.path().join("app");
    let app = EngineApp::new(&data, &root, |_| {});
    // As a sync of an earlier version left it.
    fs::create_dir_all(data.join("sync")).expect("folder");
    let record = data.join("sync").join(format!("{}.json", EngineApp::REPO));
    fs::write(record, br#"{"last_ok_ms":1700000000000}"#).expect("record");

    let state = app.state().await;

    assert_eq!(
        state,
        SyncState::Idle {
            at_ms: Some(1_700_000_000_000),
            local: true
        }
    );
}

#[tokio::test]
async fn a_listed_notebook_keeps_its_switch() {
    let sandbox = Sandbox::new(false);
    let root = sandbox.path().join("shed");
    sandbox.git(sandbox.path(), &["init", "-q", "shed"]);
    fs::write(root.join("Tools.md"), "A spade.\n").expect("write");
    let app = EngineApp::new(&sandbox.path().join("app"), &root, |s| {
        s.sync_on = false;
        s.sync_branch = None;
    });

    app.engine.start().await;
    assert_eq!(app.sync().await, SyncState::Off);
    tokio::time::sleep(Duration::from_millis(300)).await;

    let kept = app.repos.get(EngineApp::REPO).await.expect("repo");
    assert!(!kept.settings.sync_on);
    assert_eq!(kept.settings.sync_branch, None);
    assert_eq!(sandbox.git(&root, &["rev-list", "--all"]), "");
}

#[tokio::test]
async fn an_address_later_sends_the_versions() {
    let notes = Alone::new().await;
    notes.write("Beans.md", "Sow in May.\n").await;
    notes.write("Beans.md", "Sow in June.\n").await;

    notes
        .app
        .engine
        .set_address(&notes.repo.id, &notes.sandbox.remote_url())
        .await
        .expect("address");
    let before = notes.app.engine.state(&notes.repo.id).await.expect("state");
    assert_eq!(
        before,
        SyncState::Idle {
            at_ms: None,
            local: false
        }
    );
    let state = notes.sync().await;

    let settings = notes
        .app
        .repos
        .get(&notes.repo.id)
        .await
        .expect("repo")
        .settings;
    assert!(settings.sync_on);
    assert_eq!(settings.sync_branch.as_deref(), Some("main"));
    let server = notes.sandbox.remote();
    let sent = notes.sandbox.git(&server, &["rev-list", "--count", "main"]);
    assert_eq!(sent.trim(), "2");
    assert!(
        matches!(
            state,
            SyncState::Idle {
                at_ms: Some(_),
                local: false
            }
        ),
        "{state:?}"
    );
}
