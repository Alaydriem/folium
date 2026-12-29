use std::fs;
use std::path::PathBuf;

use common::structs::{AppEvent, BroughtBack, ChangeSource, NoteVersion, RepoChanged, RepoPath};

use super::engine_app::EngineApp;
use super::git::sandbox::Sandbox;

// One repo with sync off and a history whose times the test sets.
struct Shed {
    sandbox: Sandbox,
    root: PathBuf,
    app: EngineApp,
}

impl Shed {
    const START: u64 = 1_700_000_000;
    const DAY: u64 = 86_400;

    fn new(autocrlf: bool) -> Self {
        let sandbox = Sandbox::new(autocrlf);
        let root = sandbox.path().join("repo");
        sandbox.git(sandbox.path(), &["init", "-q", "repo"]);
        let app = EngineApp::new(&sandbox.path().join("app"), &root, |s| s.sync_on = false);
        Self { sandbox, root, app }
    }

    // A note with an old text in a version and a newer text in the version after it.
    fn with_two_versions(old: &[u8], new: &[u8]) -> Self {
        let shed = Self::new(false);
        shed.write("beds.md", old);
        shed.commit(1);
        shed.write("beds.md", new);
        shed.commit(2);
        shed
    }

    fn write(&self, path: &str, bytes: &[u8]) {
        fs::write(self.root.join(path), bytes).expect("write");
    }

    fn read(&self, path: &str) -> Vec<u8> {
        fs::read(self.root.join(path)).expect("read")
    }

    fn commit(&self, day: u64) {
        self.sandbox
            .commit_at(&self.root, Self::START + day * Self::DAY);
    }

    fn path(path: &str) -> RepoPath {
        RepoPath::new(path).expect("path")
    }

    async fn oldest(&self, path: &str) -> NoteVersion {
        let found = self
            .app
            .engine
            .note_versions(EngineApp::REPO, Self::path(path), 100)
            .await
            .expect("versions");
        found.versions.last().expect("a version").clone()
    }

    async fn bring_back(
        &self,
        path: &str,
        version: &NoteVersion,
    ) -> Result<BroughtBack, anyhow::Error> {
        self.app
            .engine
            .bring_back_version(
                EngineApp::REPO,
                Self::path(path),
                version.id.clone(),
                Self::path(&version.path),
            )
            .await
    }

    // Brings back a version and gives the id of the trash item with the replaced text.
    async fn replaced(&self, path: &str, version: &NoteVersion) -> String {
        let brought = self.bring_back(path, version).await.expect("brought back");
        brought.trash_id.expect("a copy in the trash")
    }

    async fn undo(&self, path: &str, version: &NoteVersion, trash_id: &str) -> bool {
        self.app
            .engine
            .undo_bring_back(
                EngineApp::REPO,
                Self::path(path),
                version.id.clone(),
                Self::path(&version.path),
                trash_id.to_string(),
            )
            .await
            .expect("undo")
    }

    async fn trash_ids(&self) -> Vec<String> {
        let items = self.app.trash.list(EngineApp::REPO).await.expect("trash");
        items.into_iter().map(|item| item.id).collect()
    }
}

#[tokio::test]
async fn brings_back_the_bytes_of_a_version() {
    let shed = Shed::new(true);
    shed.write("beds.md", b"mint\r\nsee [[Tools]]\r\n");
    shed.commit(1);
    shed.write("beds.md", b"thyme\r\n");
    shed.commit(2);
    let version = shed.oldest("beds.md").await;
    let mut events = shed.app.events.subscribe();

    shed.replaced("beds.md", &version).await;

    assert_eq!(shed.read("beds.md"), b"mint\r\nsee [[Tools]]\r\n");
    assert!(matches!(
        events.try_recv(),
        Ok(AppEvent::RepoChanged(RepoChanged { paths, source: ChangeSource::Action, .. }))
            if paths == ["beds.md"]
    ));
}

#[tokio::test]
async fn keeps_the_replaced_text_in_the_trash() {
    let shed = Shed::with_two_versions(b"mint\n", b"sage\n");
    let unkept = b"\xef\xbb\xbfsage\r\nrue \xff\n";
    shed.write("beds.md", unkept);
    let version = shed.oldest("beds.md").await;

    let trash_id = shed.replaced("beds.md", &version).await;

    let items = shed.app.trash.list(EngineApp::REPO).await.expect("trash");
    assert_eq!(items.len(), 1);
    assert_eq!(
        (items[0].id.as_str(), items[0].path.as_str(), items[0].size),
        (trash_id.as_str(), "beds.md", unkept.len() as u64)
    );
    let restored = shed.app.trash.restore(EngineApp::REPO, &trash_id).await;
    assert_eq!(restored.expect("restore"), "beds 2.md");
    assert_eq!(shed.read("beds 2.md"), unkept);
    assert_eq!(shed.read("beds.md"), b"mint\n");
}

#[tokio::test]
async fn brings_back_a_version_from_before_a_rename() {
    let shed = Shed::new(false);
    shed.write(
        "old.md",
        b"Water the mint in the north bed.\nThen the sage.\n",
    );
    shed.commit(1);
    fs::rename(shed.root.join("old.md"), shed.root.join("new.md")).expect("rename");
    shed.write(
        "new.md",
        b"Water the mint in the north bed.\nThen the rue.\n",
    );
    shed.commit(2);
    let version = shed.oldest("new.md").await;
    assert_eq!(version.path, "old.md");

    shed.replaced("new.md", &version).await;

    assert_eq!(
        shed.read("new.md"),
        b"Water the mint in the north bed.\nThen the sage.\n"
    );
    assert!(!shed.root.join("old.md").exists());
}

#[tokio::test]
async fn undo_gives_the_text_back() {
    let shed = Shed::with_two_versions(b"mint\n", b"sage\n");
    let typed = b"\xef\xbb\xbfsage\r\nrue \xff";
    shed.write("beds.md", typed);
    let version = shed.oldest("beds.md").await;
    let trash_id = shed.replaced("beds.md", &version).await;
    let mut events = shed.app.events.subscribe();

    assert!(shed.undo("beds.md", &version, &trash_id).await);

    assert_eq!(shed.read("beds.md"), typed);
    assert_eq!(shed.trash_ids().await, Vec::<String>::new());
    assert!(matches!(
        events.try_recv(),
        Ok(AppEvent::RepoChanged(RepoChanged { paths, source: ChangeSource::Action, .. }))
            if paths == ["beds.md"]
    ));
}

#[tokio::test]
async fn undo_leaves_newer_text_alone() {
    let shed = Shed::with_two_versions(b"mint\n", b"sage\n");
    let version = shed.oldest("beds.md").await;
    let trash_id = shed.replaced("beds.md", &version).await;
    assert_eq!(shed.read("beds.md"), b"mint\n");
    shed.write("beds.md", b"mint\nchive\n");

    assert!(!shed.undo("beds.md", &version, &trash_id).await);

    assert_eq!(shed.read("beds.md"), b"mint\nchive\n");
    assert_eq!(shed.trash_ids().await, [trash_id]);
}

#[tokio::test]
async fn undo_changes_nothing_when_the_note_or_the_item_is_gone() {
    let shed = Shed::with_two_versions(b"mint\n", b"sage\n");
    let version = shed.oldest("beds.md").await;
    let trash_id = shed.replaced("beds.md", &version).await;

    fs::remove_file(shed.root.join("beds.md")).expect("remove");
    assert!(!shed.undo("beds.md", &version, &trash_id).await);
    assert!(!shed.root.join("beds.md").exists());
    assert_eq!(shed.trash_ids().await, std::slice::from_ref(&trash_id));

    // The item of another note is not the item of this one.
    shed.write("beds.md", b"mint\n");
    shed.write("tools.md", b"a spade\n");
    let other = shed
        .app
        .trash
        .add(EngineApp::REPO, Shed::path("tools.md"))
        .await
        .expect("trash");
    assert!(!shed.undo("beds.md", &version, &other.id).await);

    shed.app
        .trash
        .restore(EngineApp::REPO, &trash_id)
        .await
        .expect("restore");
    assert!(!shed.undo("beds.md", &version, &trash_id).await);
    assert_eq!(shed.read("beds.md"), b"mint\n");
    assert_eq!(shed.trash_ids().await, [other.id]);
}

#[tokio::test]
async fn the_same_text_changes_nothing() {
    let shed = Shed::new(false);
    shed.write("beds.md", b"mint\n");
    shed.commit(1);
    let version = shed.oldest("beds.md").await;
    let mut events = shed.app.events.subscribe();

    let brought = shed.bring_back("beds.md", &version).await.expect("done");

    assert_eq!(brought, BroughtBack { trash_id: None });
    assert_eq!(shed.read("beds.md"), b"mint\n");
    assert_eq!(shed.trash_ids().await, Vec::<String>::new());
    assert!(events.try_recv().is_err());
}

#[tokio::test]
async fn a_note_that_is_gone_is_made_again() {
    let shed = Shed::with_two_versions(b"mint\n", b"sage\n");
    let version = shed.oldest("beds.md").await;
    fs::remove_file(shed.root.join("beds.md")).expect("remove");

    let brought = shed.bring_back("beds.md", &version).await.expect("done");

    assert_eq!(brought, BroughtBack { trash_id: None });
    assert_eq!(shed.read("beds.md"), b"mint\n");
    assert_eq!(shed.trash_ids().await, Vec::<String>::new());
}

#[tokio::test]
async fn a_read_only_note_is_not_changed() {
    let shed = Shed::with_two_versions(b"mint\n", b"sage\n");
    let version = shed.oldest("beds.md").await;
    let file = shed.root.join("beds.md");
    let permissions = fs::metadata(&file).expect("metadata").permissions();
    let mut read_only = permissions.clone();
    read_only.set_readonly(true);
    fs::set_permissions(&file, read_only).expect("read-only");

    let refused = shed.bring_back("beds.md", &version).await;

    fs::set_permissions(&file, permissions).expect("writable");
    assert_eq!(
        refused.expect_err("refused").to_string(),
        "the file is read-only"
    );
    assert_eq!(shed.read("beds.md"), b"sage\n");
    assert_eq!(shed.trash_ids().await, Vec::<String>::new());
}

#[tokio::test]
async fn the_note_is_not_changed_when_the_trash_takes_no_copy() {
    let shed = Shed::with_two_versions(b"mint\n", b"sage\n");
    let version = shed.oldest("beds.md").await;
    // A file where the folder of the trash belongs.
    fs::write(shed.sandbox.path().join("app/trash"), "").expect("block");

    let refused = shed.bring_back("beds.md", &version).await;

    assert!(refused.is_err(), "{refused:?}");
    assert_eq!(shed.read("beds.md"), b"sage\n");
}
