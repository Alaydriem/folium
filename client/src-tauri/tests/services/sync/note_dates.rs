use std::fs::{self, File};
use std::time::{Duration, UNIX_EPOCH};

use common::structs::{NoteDates, RepoPath};

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;

// One committed note in an app with sync off.
struct Noted {
    sandbox: Sandbox,
    app: EngineApp,
}

impl Noted {
    const COMMITTED: u64 = 1_700_000_000;

    fn new() -> Self {
        let sandbox = Sandbox::new(false);
        let root = sandbox.path().join("repo");
        sandbox.git(sandbox.path(), &["init", "-q", "repo"]);
        fs::write(root.join("a.md"), "one\n").expect("write");
        sandbox.commit_at(&root, Self::COMMITTED);
        let app = EngineApp::new(&sandbox.path().join("app"), &root, |s| s.sync_on = false);
        Self { sandbox, app }
    }

    fn change_time(&self, path: &str, seconds: u64) {
        let file = File::options()
            .write(true)
            .open(self.sandbox.path().join("repo").join(path))
            .expect("open");
        file.set_modified(UNIX_EPOCH + Duration::from_secs(seconds))
            .expect("time");
    }

    async fn dates(&self, path: &str) -> NoteDates {
        let path = RepoPath::new(path).expect("path");
        self.app
            .engine
            .note_dates(EngineApp::REPO, path)
            .await
            .expect("dates")
    }
}

#[tokio::test]
async fn note_dates_take_the_earlier_time_of_a_clean_note() {
    let note = Noted::new();
    let committed = Noted::COMMITTED * 1000;

    // As after a clone, which writes the file later than its last change.
    note.change_time("a.md", Noted::COMMITTED + 500);
    assert_eq!(
        note.dates("a.md").await,
        NoteDates {
            created_ms: Some(committed),
            committed: true,
            updated_ms: committed,
        }
    );

    note.change_time("a.md", Noted::COMMITTED - 30);
    assert_eq!(note.dates("a.md").await.updated_ms, committed - 30_000);
}

#[tokio::test]
async fn note_dates_take_the_time_of_the_file_when_no_commit_has_its_text() {
    let note = Noted::new();
    let root = note.sandbox.path().join("repo");
    fs::write(root.join("a.md"), "changed text\n").expect("write");
    note.change_time("a.md", Noted::COMMITTED + 500);
    fs::write(root.join("new.md"), "new\n").expect("write");
    note.change_time("new.md", Noted::COMMITTED + 600);

    let changed = note.dates("a.md").await;
    assert_eq!(changed.updated_ms, (Noted::COMMITTED + 500) * 1000);
    assert!(changed.committed);
    assert_eq!(
        note.dates("new.md").await,
        NoteDates {
            created_ms: None,
            committed: false,
            updated_ms: (Noted::COMMITTED + 600) * 1000,
        }
    );
}

#[tokio::test]
async fn note_dates_do_not_wait_for_a_sync_that_writes() {
    let note = Noted::new();
    let lock = note.app.repos.write_lock(EngineApp::REPO);
    let _held = lock.lock_owned().await;

    let dates = tokio::time::timeout(Duration::from_secs(5), note.dates("a.md")).await;

    assert!(dates.expect("no wait").committed);
}
