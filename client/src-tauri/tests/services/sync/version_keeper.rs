use std::fs;
use std::path::PathBuf;

use common::structs::sync::backend::OutsideChange;
use common::structs::{
    AppEvent, BroughtBack, ChangeSource, NoteVersion, OldTextBack, RepoChanged, RepoPath,
    TextChange, VersionPart,
};
use folium_lib::services::files::SourceText;
use git2::build::TreeUpdateBuilder;
use git2::{FileMode, Repository, Signature};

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

    // Puts one more entry over the newest commit. git2 makes a link with no right to make one.
    fn commit_entry(&self, entries: &[(&str, &[u8], FileMode)]) -> String {
        let git = Repository::open(&self.root).expect("repo");
        let head = git.head().expect("head").peel_to_commit().expect("commit");
        let mut update = TreeUpdateBuilder::new();
        for (path, bytes, mode) in entries {
            update.upsert(*path, git.blob(bytes).expect("blob"), *mode);
        }
        let tree = update
            .create_updated(&git, &head.tree().expect("tree"))
            .expect("new tree");
        let tree = git.find_tree(tree).expect("find");
        let time = git2::Time::new((Self::START + 5 * Self::DAY) as i64, 0);
        let by = Signature::new("Tester", "tester@example.invalid", &time).expect("by");
        git.commit(Some("HEAD"), &by, &by, "a sync", &tree, &[&head])
            .expect("commit")
            .to_string()
    }

    async fn bring_back_from(
        &self,
        path: &str,
        id: &str,
        version_path: &str,
    ) -> Result<BroughtBack, anyhow::Error> {
        self.app
            .engine
            .bring_back_version(
                EngineApp::REPO,
                Self::path(path),
                id.to_string(),
                Self::path(version_path),
            )
            .await
    }

    // Nothing was written and nothing went to the trash.
    async fn refused_as_not_there(&self, id: &str, version_path: &str) {
        let refused = self.bring_back_from("beds.md", id, version_path).await;

        assert_eq!(
            refused.expect_err("refused").to_string(),
            "the file is not in that version"
        );
        assert_eq!(self.read("beds.md"), b"sage\n");
        assert_eq!(self.trash_ids().await, Vec::<String>::new());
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

impl Shed {
    // A note that was read as `read` and that another program then changed to `now`.
    async fn changed_since_read(read: &[u8], now: &[u8]) -> Self {
        let shed = Self::new(false);
        shed.write("beds.md", read);
        shed.app
            .read_notes
            .left(EngineApp::REPO, Self::path("beds.md"))
            .await;
        shed.write("beds.md", now);
        shed.app
            .read_notes
            .arrived(
                EngineApp::REPO,
                &[OutsideChange {
                    path: Self::path("beds.md"),
                    at_ms: 1,
                    before: None,
                    before_text: None,
                }],
            )
            .await;
        assert!(shed.marked("beds.md").await);
        shed
    }

    async fn heard(&self, path: &str, source: ChangeSource) {
        let event = AppEvent::RepoChanged(RepoChanged {
            repo_id: EngineApp::REPO.to_string(),
            paths: vec![path.to_string()],
            source,
        });
        self.app.read_notes.heard(&event).await;
    }

    async fn refused_for_a_deleted_note(&self) {
        let refused = self.take_back("beds.md").await;

        assert_eq!(
            refused.expect_err("refused").to_string(),
            "This note has no change to take back."
        );
        assert!(!self.root.join("beds.md").exists());
        assert_eq!(self.trash_ids().await, Vec::<String>::new());
    }

    async fn marked(&self, path: &str) -> bool {
        self.app
            .read_notes
            .opened(EngineApp::REPO, Self::path(path))
            .await
            .expect("opened")
            .is_some()
    }

    async fn kept_text(&self, path: &str) -> Option<Vec<u8>> {
        self.app
            .read_notes
            .text(EngineApp::REPO, Self::path(path))
            .await
            .expect("kept text")
    }

    async fn take_back(&self, path: &str) -> Result<OldTextBack, anyhow::Error> {
        self.app
            .engine
            .bring_back_read_text(EngineApp::REPO, Self::path(path))
            .await
    }

    async fn undo_read(&self, path: &str, back: &OldTextBack) -> bool {
        self.app
            .engine
            .undo_read_text(
                EngineApp::REPO,
                Self::path(path),
                back.version.clone(),
                back.trash_id.clone().unwrap_or_default(),
            )
            .await
            .expect("undo")
    }
}

#[tokio::test]
async fn brings_back_the_text_that_was_read() {
    let read = b"\xef\xbb\xbfmint\r\nsee [[Tools]]\r\n";
    let shed = Shed::changed_since_read(read, b"thyme\n").await;
    let mut events = shed.app.events.subscribe();

    let back = shed.take_back("beds.md").await.expect("brought back");

    assert_eq!(shed.read("beds.md"), read);
    assert_eq!(back.version, SourceText::version_of(read));
    assert!(matches!(
        events.try_recv(),
        Ok(AppEvent::RepoChanged(RepoChanged { paths, source: ChangeSource::Action, .. }))
            if paths == ["beds.md"]
    ));
}

#[tokio::test]
async fn the_replaced_text_is_in_the_trash() {
    let newer = b"sage\r\nrue \xff\n";
    let shed = Shed::changed_since_read(b"mint\n", newer).await;

    let back = shed.take_back("beds.md").await.expect("brought back");

    let trash_id = back.trash_id.expect("a copy in the trash");
    assert_eq!(shed.trash_ids().await, std::slice::from_ref(&trash_id));
    let restored = shed.app.trash.restore(EngineApp::REPO, &trash_id).await;
    assert_eq!(restored.expect("restore"), "beds 2.md");
    assert_eq!(shed.read("beds 2.md"), newer);
}

#[tokio::test]
async fn the_mark_ends_with_it() {
    let shed = Shed::changed_since_read(b"mint\n", b"sage\n").await;
    // With no listener, only the bring back itself can end the mark.
    shed.app.shutdown.cancel();
    shed.app.read_notes.stop().await;

    shed.take_back("beds.md").await.expect("brought back");
    shed.write("beds.md", b"mint\nchive\n");
    shed.heard("beds.md", ChangeSource::Saved).await;

    assert!(!shed.marked("beds.md").await);
    assert_eq!(
        shed.kept_text("beds.md").await.as_deref(),
        Some(&b"mint\nchive\n"[..])
    );
}

#[tokio::test]
async fn with_no_mark_nothing_is_brought_back() {
    let shed = Shed::changed_since_read(b"mint\n", b"sage\n").await;
    shed.app
        .read_notes
        .left(EngineApp::REPO, Shed::path("beds.md"))
        .await;
    // Newer than the kept text, as an old page would not know.
    shed.write("beds.md", b"sage\nchive\n");

    let refused = shed.take_back("beds.md").await;

    assert_eq!(
        refused.expect_err("refused").to_string(),
        "This note has no change to take back."
    );
    assert_eq!(shed.read("beds.md"), b"sage\nchive\n");
    assert_eq!(shed.trash_ids().await, Vec::<String>::new());
}

#[tokio::test]
async fn a_note_deleted_but_not_heard_of_is_not_made_again() {
    let shed = Shed::changed_since_read(b"mint\n", b"sage\n").await;
    fs::remove_file(shed.root.join("beds.md")).expect("remove");

    shed.refused_for_a_deleted_note().await;
}

#[tokio::test]
async fn a_note_whose_delete_was_heard_is_not_made_again() {
    let shed = Shed::changed_since_read(b"mint\n", b"sage\n").await;
    fs::remove_file(shed.root.join("beds.md")).expect("remove");
    shed.heard("beds.md", ChangeSource::Outside).await;

    shed.refused_for_a_deleted_note().await;
}

#[tokio::test]
async fn undo_gives_the_newer_text_back() {
    let newer = b"\xef\xbb\xbfsage\r\nrue";
    let shed = Shed::changed_since_read(b"mint\n", newer).await;
    let back = shed.take_back("beds.md").await.expect("brought back");

    assert!(shed.undo_read("beds.md", &back).await);

    assert_eq!(shed.read("beds.md"), newer);
    assert_eq!(shed.trash_ids().await, Vec::<String>::new());
    // The person has seen the change, so it is what was read.
    assert!(!shed.marked("beds.md").await);
    assert_eq!(shed.kept_text("beds.md").await.as_deref(), Some(&newer[..]));
}

#[tokio::test]
async fn undo_leaves_typed_words_alone() {
    let shed = Shed::changed_since_read(b"mint\n", b"sage\n").await;
    let back = shed.take_back("beds.md").await.expect("brought back");
    // The event of the write is taken in first, so that it does not meet the typed words.
    shed.app.read_notes.settle().await;
    shed.write("beds.md", b"mint\nchive\n");

    assert!(!shed.undo_read("beds.md", &back).await);

    assert_eq!(shed.read("beds.md"), b"mint\nchive\n");
    assert_eq!(shed.trash_ids().await, [back.trash_id.expect("a copy")]);
    assert_eq!(
        shed.kept_text("beds.md").await.as_deref(),
        Some(&b"mint\n"[..])
    );
}

#[tokio::test]
async fn gives_the_words_that_changed_since_the_note_was_read() {
    let shed = Shed::changed_since_read(b"mint\n", b"sage\r\n").await;

    let text = shed
        .app
        .engine
        .note_change_text(EngineApp::REPO, Shed::path("beds.md"))
        .await
        .expect("the change");

    let part = |change, text: &str| VersionPart {
        change,
        text: text.to_string(),
    };
    assert_eq!(
        text.parts,
        [
            part(TextChange::Removed, "mint"),
            part(TextChange::Added, "sage"),
            part(TextChange::Same, "\n"),
        ]
    );
}

#[tokio::test]
async fn a_note_that_was_never_read_has_no_change_text() {
    let shed = Shed::new(false);
    shed.write("beds.md", b"mint\n");

    let refused = shed
        .app
        .engine
        .note_change_text(EngineApp::REPO, Shed::path("beds.md"))
        .await;

    assert_eq!(
        refused.expect_err("refused").to_string(),
        "There is no earlier text of this note."
    );
}

#[tokio::test]
async fn a_version_that_is_a_link_is_not_brought_back() {
    let shed = Shed::with_two_versions(b"mint\n", b"sage\n");
    let version = shed.oldest("beds.md").await;
    fs::write(shed.sandbox.path().join("secret.md"), "of the disk").expect("secret");
    let linked = shed.commit_entry(&[("beds.md", b"../secret.md", FileMode::Link)]);

    shed.refused_as_not_there(&linked, "beds.md").await;

    // A normal version of the same note still comes back, once the newest sync holds the note
    // as a file again.
    shed.commit_entry(&[("beds.md", b"sage\n", FileMode::Blob)]);
    shed.replaced("beds.md", &version).await;
    assert_eq!(shed.read("beds.md"), b"mint\n");
}

#[tokio::test]
async fn a_version_behind_a_linked_folder_is_not_brought_back() {
    let shed = Shed::with_two_versions(b"mint\n", b"sage\n");
    let outside = shed.sandbox.path().join("outside");
    fs::create_dir_all(&outside).expect("folder");
    fs::write(outside.join("plan.md"), "of the disk").expect("secret");
    let linked = shed.commit_entry(&[("beds", b"../outside", FileMode::Link)]);

    shed.refused_as_not_there(&linked, "beds/plan.md").await;
}

#[tokio::test]
async fn a_name_that_differs_only_in_case_is_not_taken_along() {
    let shed = Shed::new(false);
    shed.sandbox
        .git(&shed.root, &["config", "core.ignorecase", "true"]);
    shed.write("beds.md", b"sage\n");
    shed.commit(1);
    let id = shed.commit_entry(&[
        ("Herbs.md", b"asked for\n", FileMode::Blob),
        ("herbs.md", b"the other one\n", FileMode::Blob),
    ]);

    for (copy, asked, text) in [
        ("first.md", "Herbs.md", "asked for\n"),
        ("second.md", "herbs.md", "the other one\n"),
    ] {
        shed.bring_back_from(copy, &id, asked).await.expect(asked);
        assert_eq!(shed.read(copy), text.as_bytes(), "{asked}");
    }
}
