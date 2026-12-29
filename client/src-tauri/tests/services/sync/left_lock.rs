use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use common::structs::SyncState;
use folium_lib::services::sync::SyncStep;

use super::engine_app::EngineApp;
use super::git::device::Device;
use super::git::sandbox::Sandbox;

const LOCKS: [&str; 5] = [
    "index.lock",
    "HEAD.lock",
    "refs/heads/main.lock",
    "refs/remotes/origin/main.lock",
    "refs/heads/deep/er.lock",
];

static BEGAN: AtomicBool = AtomicBool::new(false);

// A repo with an edit that waits, in the folder where Folium keeps its own.
struct Own<'a> {
    repo: Device<'a>,
    data: PathBuf,
}

impl<'a> Own<'a> {
    fn new(sandbox: &'a Sandbox) -> Self {
        Self::at(sandbox, "app/repos/one/PC")
    }

    fn at(sandbox: &'a Sandbox, folder: &str) -> Self {
        sandbox.seed(&[("a.md", b"a\n")]);
        let repo = sandbox.device(folder);
        let data = sandbox.path().join("app");
        drop(EngineApp::new(&data, &repo.root, |_| {}));
        repo.write("a.md", "a\nunsent\n");
        Self { repo, data }
    }

    fn lock(&self, name: &str) -> PathBuf {
        let lock = self.repo.root.join(".git").join(name);
        fs::create_dir_all(lock.parent().unwrap()).unwrap();
        fs::write(&lock, "").unwrap();
        lock
    }

    fn arrived(&self) -> bool {
        self.repo.git(&["fetch", "-q"]);
        self.repo.git(&["show", "origin/main:a.md"]) == "a\nunsent\n"
    }
}

#[tokio::test]
async fn a_left_lock_does_not_stop_the_first_sync() {
    for name in LOCKS {
        let sandbox = Sandbox::new(false);
        let own = Own::new(&sandbox);
        let lock = own.lock(name);

        let app = EngineApp::open(&own.data);
        EngineApp::idle(&app.sync().await);

        assert!(!lock.exists(), "{name}");
        assert!(own.arrived(), "{name}");
        assert_eq!(app.unsent(), None, "{name}");
    }
}

#[tokio::test]
async fn a_lock_outside_the_own_folder_or_on_a_computer_stays() {
    for (folder, computer) in [
        ("PC", false),
        ("app/other/PC", false),
        ("PC", true),
        ("app/repos/one/PC", true),
    ] {
        let sandbox = Sandbox::new(false);
        let own = Own::at(&sandbox, folder);
        let locks = LOCKS.map(|name| own.lock(name));

        let app = if computer {
            EngineApp::on_a_computer(&own.data)
        } else {
            EngineApp::open(&own.data)
        };
        let state = app.sync().await;

        assert!(
            EngineApp::paused(&state).starts_with("Another program is using this notebook."),
            "{folder}: {state:?}"
        );
        assert!(locks.iter().all(|lock| lock.exists()), "{folder}");
    }
}

#[tokio::test]
async fn a_lock_of_this_process_stays() {
    let sandbox = Sandbox::new(false);
    let own = Own::new(&sandbox);
    let app = EngineApp::open(&own.data);
    EngineApp::idle(&app.sync().await);
    let lock = own.lock("index.lock");

    EngineApp::paused(&app.sync().await);
    assert!(lock.exists());

    // The same folder as a new repo, which knows nothing of the first sync.
    app.engine.start().await;
    let repo = app.repos.get(EngineApp::REPO).await.unwrap();
    app.repos.remove(EngineApp::REPO).await.unwrap();
    tokio::time::sleep(Duration::from_millis(500)).await;
    let list = serde_json::to_vec(&vec![repo]).unwrap();
    fs::write(own.data.join("repos.json"), list).unwrap();
    EngineApp::paused(&app.sync().await);
    assert!(lock.exists());
}

#[tokio::test]
async fn the_locks_go_only_under_the_write_lock() {
    let sandbox = Sandbox::new(false);
    let own = Own::new(&sandbox);
    let lock = own.lock("index.lock");
    let app = EngineApp::open(&own.data);
    let held = app.repos.write_lock(EngineApp::REPO).lock_owned().await;
    let engine = app.engine.clone();
    let sync = tokio::spawn(async move { engine.sync_now(EngineApp::REPO).await.unwrap() });

    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(lock.exists());
    drop(held);

    EngineApp::idle(&sync.await.unwrap());
    assert!(!lock.exists());
}

// A folder of that name cannot be removed as a file.
#[tokio::test]
async fn a_lock_that_cannot_go_is_said_and_tried_again() {
    let sandbox = Sandbox::new(false);
    let own = Own::new(&sandbox);
    let lock = own.repo.root.join(".git/index.lock");
    fs::create_dir(&lock).unwrap();
    let app = EngineApp::open(&own.data);
    app.engine.set_step_probe(|step| {
        if step == SyncStep::Started {
            BEGAN.store(true, Ordering::SeqCst);
        }
    });
    app.engine.listen();
    app.save(&own.repo.root, "a.md", "a\nunsent\n").await;

    let state = app.sync().await;

    let SyncState::Failed { message, .. } = &state else {
        panic!("{state:?}");
    };
    assert!(
        message.starts_with("An earlier stop left a lock file"),
        "{message}"
    );
    assert!(!BEGAN.load(Ordering::SeqCst), "the sync began");
    assert!(
        app.unsent()
            .is_some_and(|mark| !mark.hold && mark.tries == 1)
    );

    fs::remove_dir(&lock).unwrap();
    EngineApp::idle(&app.sync().await);
    assert!(own.arrived());
}
