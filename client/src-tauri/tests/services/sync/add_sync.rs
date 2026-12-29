use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use common::request::AddRepo;
use common::structs::Repo;
use folium_lib::SyncCore;
use folium_lib::app_paths::AppPaths;
use folium_lib::credentials::TokenStore;
use folium_lib::host::SyncHostType;

use super::git::sandbox::Sandbox;

// The app of one device, and folders that can be added to it.
struct Added;

impl Added {
    fn app(sandbox: &Sandbox) -> SyncCore {
        let paths = AppPaths::new(sandbox.path().join("data"), sandbox.path().join("cache"));
        SyncCore::new(
            paths,
            Arc::new(TokenStore::memory()),
            Arc::new(SyncHostType::None),
        )
    }

    // A clone that another program made, so it has a remote.
    fn with_remote(sandbox: &Sandbox, name: &str) -> PathBuf {
        sandbox.git(
            sandbox.path(),
            &["clone", "-q", &sandbox.remote_url(), name],
        );
        sandbox.path().join(name)
    }

    async fn open(app: &SyncCore, root: &Path, sync: bool) -> Repo {
        app.repos
            .add(AddRepo::Open {
                root: root.to_string_lossy().into_owned(),
                sync,
                make: false,
            })
            .await
            .expect("add")
    }
}

#[tokio::test]
async fn an_opened_folder_with_a_remote_starts_with_sync_on() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let app = Added::app(&sandbox);

    let repo = Added::open(&app, &Added::with_remote(&sandbox, "one"), true).await;

    assert!(repo.settings.sync_on);
    assert_eq!(repo.settings.sync_branch.as_deref(), Some("main"));
}

#[tokio::test]
async fn a_repo_with_no_remote_keeps_versions_whatever_was_chosen() {
    let sandbox = Sandbox::new(false);
    let app = Added::app(&sandbox);
    let plain = sandbox.path().join("plain");
    sandbox.git(sandbox.path(), &["init", "-q", "plain"]);

    let opened = Added::open(&app, &plain, false).await;
    let made = app
        .repos
        .add(AddRepo::New {
            root: None,
            name: None,
            dye: None,
            icon: None,
        })
        .await
        .expect("new");

    for repo in [opened, made] {
        assert!(repo.settings.sync_on, "{}", repo.root);
        assert_eq!(repo.settings.sync_branch.as_deref(), Some("main"));
    }
}

#[tokio::test]
async fn a_repo_with_no_branch_checked_out_stays_off() {
    let sandbox = Sandbox::new(false);
    let app = Added::app(&sandbox);
    let root = sandbox.path().join("plain");
    sandbox.git(sandbox.path(), &["init", "-q", "plain"]);
    fs::write(root.join("a.md"), "a\n").expect("write");
    sandbox.commit_at(&root, 1_700_000_000);
    sandbox.git(&root, &["checkout", "-q", "--detach"]);

    let repo = Added::open(&app, &root, true).await;

    assert!(!repo.settings.sync_on);
    assert_eq!(repo.settings.sync_branch, None);
}

#[tokio::test]
async fn an_opened_folder_stays_off_when_the_switch_was_off() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let app = Added::app(&sandbox);

    let repo = Added::open(&app, &Added::with_remote(&sandbox, "one"), false).await;

    assert!(!repo.settings.sync_on);
}

#[tokio::test]
async fn a_saved_off_stays_off() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let old = Added::open(
        &Added::app(&sandbox),
        &Added::with_remote(&sandbox, "old"),
        false,
    )
    .await;

    // The next start, and one more repo with sync.
    let app = Added::app(&sandbox);
    app.sync.start().await;
    Added::open(&app, &Added::with_remote(&sandbox, "two"), true).await;

    let kept = app.repos.get(&old.id).await.unwrap();
    assert_eq!(kept.settings, old.settings);
    assert!(!kept.settings.sync_on);
    app.shutdown.cancel();
}

#[tokio::test]
async fn a_list_that_says_nothing_about_sync_loads_with_sync_off() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let app = Added::app(&sandbox);
    Added::open(&app, &Added::with_remote(&sandbox, "one"), false).await;
    let list = sandbox.path().join("data/repos.json");
    let mut saved: serde_json::Value = serde_json::from_slice(&fs::read(&list).unwrap()).unwrap();
    saved[0]["settings"]
        .as_object_mut()
        .unwrap()
        .remove("sync_on");
    fs::write(&list, serde_json::to_vec(&saved).unwrap()).unwrap();

    let repos = app.repos.list().await.expect("the list loads");

    assert_eq!(repos.len(), 1);
    assert!(!repos[0].settings.sync_on);
}
