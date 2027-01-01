use std::fs;
use std::path::{Path, PathBuf};

use common::structs::{HistoryChange, HistoryEntry, RepoPath, TextChange};

use super::super::engine_app::EngineApp;
use super::sandbox::Sandbox;

// One repo with sync off. Each commit of the test stands for one sync.
struct Shed {
    sandbox: Sandbox,
    root: PathBuf,
    app: EngineApp,
}

impl Shed {
    const START: u64 = 1_700_000_000;

    fn new() -> Self {
        let sandbox = Sandbox::new(false);
        let root = sandbox.path().join("repo");
        sandbox.git(sandbox.path(), &["init", "-q", "repo"]);
        let app = EngineApp::new(&sandbox.path().join("app"), &root, |s| s.sync_on = false);
        Self { sandbox, root, app }
    }

    fn write(&self, path: &str, text: &str) {
        fs::write(self.root.join(path), text).expect("write");
    }

    fn read(&self, path: &str) -> String {
        fs::read_to_string(self.root.join(path)).expect("read")
    }

    fn rename(&self, from: &str, to: &str) {
        fs::rename(self.root.join(from), self.root.join(to)).expect("rename");
    }

    fn commit(&self, day: u64) {
        self.commit_in(&self.root, day);
    }

    fn commit_in(&self, folder: &Path, day: u64) {
        self.sandbox.commit_at(folder, Self::START + day * 86_400);
    }

    fn path(path: &str) -> RepoPath {
        RepoPath::new(path).expect("path")
    }

    // Newest first.
    async fn syncs(&self) -> Vec<HistoryEntry> {
        let history = self.app.engine.history(EngineApp::REPO).await;
        history.expect("history")
    }

    async fn ask(&self, id: &str, path: &str) -> Result<HistoryChange, anyhow::Error> {
        self.app
            .engine
            .history_change(EngineApp::REPO, id, Self::path(path))
            .await
    }

    // The change of a file in the newest sync.
    async fn change(&self, path: &str) -> HistoryChange {
        let id = self.syncs().await[0].id.clone();
        self.ask(&id, path).await.expect("change")
    }

    fn parts(change: &HistoryChange) -> Vec<(TextChange, &str)> {
        let text = change.text.as_ref().expect("a text");
        text.parts
            .iter()
            .map(|part| (part.change, part.text.as_str()))
            .collect()
    }

    // Brings back the version before a sync and gives the id of the trash item.
    async fn bring_back(&self, path: &str, change: &HistoryChange) -> String {
        let before = change.before.as_ref().expect("a version before");
        let brought = self
            .app
            .engine
            .bring_back_version(
                EngineApp::REPO,
                Self::path(path),
                before.id.clone(),
                Self::path(&before.path),
            )
            .await
            .expect("brought back");
        brought.trash_id.expect("a copy in the trash")
    }

    async fn undo(&self, path: &str, change: &HistoryChange, trash_id: &str) -> bool {
        let before = change.before.as_ref().expect("a version before");
        self.app
            .engine
            .undo_bring_back(
                EngineApp::REPO,
                Self::path(path),
                before.id.clone(),
                Self::path(&before.path),
                trash_id.to_string(),
            )
            .await
            .expect("undo")
    }
}

#[tokio::test]
async fn gives_the_words_that_one_sync_changed() {
    let shed = Shed::new();
    shed.write("beds.md", "Water the mint daily.\n");
    shed.commit(1);
    shed.write("beds.md", "Water the mint at dusk.\n");
    shed.commit(2);
    shed.write("tools.md", "a spade\n");
    shed.commit(3);
    let syncs = shed.syncs().await;

    // Not the newest sync: the file on disk and later syncs do not count.
    let change = shed.ask(&syncs[1].id, "beds.md").await.expect("change");

    assert_eq!(
        Shed::parts(&change),
        [
            (TextChange::Same, "Water the mint "),
            (TextChange::Removed, "daily"),
            (TextChange::Added, "at dusk"),
            (TextChange::Same, ".\n"),
        ]
    );
    let before = change.before.expect("before");
    assert_eq!(
        (before.id, before.path.as_str()),
        (syncs[2].id.clone(), "beds.md")
    );
    assert_eq!(
        (change.after.id, change.after.path.as_str()),
        (syncs[1].id.clone(), "beds.md")
    );
    assert!(change.present);
}

#[tokio::test]
async fn a_new_note_has_no_before() {
    let shed = Shed::new();
    shed.write("tools.md", "a spade\n");
    shed.commit(1);
    shed.write("beds.md", "mint and sage\n");
    shed.commit(2);

    let change = shed.change("beds.md").await;

    assert_eq!(change.before, None);
    assert_eq!(
        Shed::parts(&change),
        [(TextChange::Added, "mint and sage\n")]
    );

    // Also in the first sync of all, and for a note that is gone by now.
    fs::remove_file(shed.root.join("tools.md")).expect("remove");
    let first = shed.syncs().await[1].id.clone();
    let change = shed.ask(&first, "tools.md").await.expect("change");
    assert_eq!(change.before, None);
    assert_eq!(Shed::parts(&change), [(TextChange::Added, "a spade\n")]);
    assert!(!change.present);
}

#[tokio::test]
async fn a_renamed_note_compares_with_its_old_name() {
    let shed = Shed::new();
    shed.write(
        "old.md",
        "Water the mint in the north bed.\nThen the sage.\n",
    );
    shed.commit(1);
    shed.rename("old.md", "new.md");
    shed.write(
        "new.md",
        "Water the mint in the north bed.\nThen the rue.\n",
    );
    shed.commit(2);

    let change = shed.change("new.md").await;

    assert_eq!(change.before.as_ref().expect("before").path, "old.md");
    assert_eq!(change.after.path, "new.md");
    assert_eq!(
        Shed::parts(&change),
        [
            (
                TextChange::Same,
                "Water the mint in the north bed.\nThen the "
            ),
            (TextChange::Removed, "sage"),
            (TextChange::Added, "rue"),
            (TextChange::Same, ".\n"),
        ]
    );
}

#[tokio::test]
async fn a_page_gives_places_and_no_text() {
    let shed = Shed::new();
    shed.write("plan.html", "<p>mint</p>\n");
    shed.commit(1);
    shed.write("plan.html", "<p>sage</p>\n");
    shed.commit(2);
    let syncs = shed.syncs().await;

    let change = shed.change("plan.html").await;

    assert_eq!(change.text, None);
    let before = change.before.expect("before");
    assert_eq!(
        (before.id, before.path.as_str()),
        (syncs[1].id.clone(), "plan.html")
    );
    assert_eq!(change.after.id, syncs[0].id);
    assert!(change.present);
}

#[tokio::test]
async fn counts_lines_of_the_first_five_notes() {
    let shed = Shed::new();
    let large = "a line of the long list\n".repeat(50_000);
    shed.write("a.md", "mint\nsage\n");
    shed.write("c.html", "<p>mint</p>\n");
    shed.write("d.md", &large);
    shed.write("e.md", "a text that moves to another name\n");
    shed.write("f.md", "rue\n");
    shed.commit(1);
    shed.write("a.md", "thyme\nchive\n");
    shed.write("b.md", "a new note\n");
    shed.write("c.html", "<p>sage</p>\n");
    shed.write("d.md", &format!("{large}one more\n"));
    shed.rename("e.md", "e2.md");
    shed.write("f.md", "dill\n");
    shed.commit(2);

    let syncs = shed.syncs().await;

    let lines: Vec<(&str, Option<u32>)> = syncs[0]
        .files
        .iter()
        .map(|file| (file.path.as_str(), file.lines))
        .collect();
    assert_eq!(
        lines,
        [
            ("a.md", Some(2)),
            // Added.
            ("b.md", None),
            // Not a note.
            ("c.html", None),
            // Larger than 1 MB.
            ("d.md", None),
            // Renamed with the same text.
            ("e2.md", Some(0)),
            // The sixth file.
            ("f.md", None),
        ]
    );
}

#[tokio::test]
async fn a_rename_with_the_same_content_has_0_lines_for_every_file() {
    let shed = Shed::new();
    for name in ["a1.md", "a2.md", "a3.md", "a4.md", "a5.md"] {
        shed.write(name, &format!("{name}\n"));
    }
    shed.write("p.png", "not really a picture\n");
    shed.write("r.html", "<p>a page that gets a new name</p>\n");
    shed.write("t.md", "a note that gets a new name\n");
    shed.write("v.md", "one bed of mint\none bed of sage\none of rue\n");
    shed.commit(1);
    for name in ["a1.md", "a2.md", "a3.md", "a4.md", "a5.md"] {
        shed.write(name, "new words\n");
    }
    shed.rename("p.png", "q.png");
    shed.rename("r.html", "s.html");
    shed.rename("t.md", "u.md");
    shed.rename("v.md", "w.md");
    shed.write("w.md", "one bed of mint\none bed of sage\none of dill\n");
    shed.commit(2);

    let syncs = shed.syncs().await;

    let renamed: Vec<(&str, Option<u32>)> = syncs[0].files[5..]
        .iter()
        .map(|file| (file.path.as_str(), file.lines))
        .collect();
    assert_eq!(
        renamed,
        [
            ("q.png", Some(0)),
            ("s.html", Some(0)),
            ("u.md", Some(0)),
            // Changed too, and past the first five.
            ("w.md", None),
        ]
    );
}

#[tokio::test]
async fn brings_back_the_note_from_before_the_sync() {
    let shed = Shed::new();
    shed.write(
        "old.md",
        "Water the mint in the north bed.\nThen the sage.\n",
    );
    shed.commit(1);
    shed.rename("old.md", "new.md");
    shed.write(
        "new.md",
        "Water the mint in the north bed.\nThen the rue.\n",
    );
    shed.commit(2);
    let change = shed.change("new.md").await;

    shed.bring_back("new.md", &change).await;

    assert_eq!(
        shed.read("new.md"),
        "Water the mint in the north bed.\nThen the sage.\n"
    );
    assert!(!shed.root.join("old.md").exists());
}

#[tokio::test]
async fn brings_back_a_page() {
    let shed = Shed::new();
    shed.write("plan.html", "<p>mint</p>\n");
    shed.commit(1);
    shed.write("plan.html", "<p>sage</p>\n");
    shed.commit(2);
    let change = shed.change("plan.html").await;

    let trash_id = shed.bring_back("plan.html", &change).await;

    assert_eq!(shed.read("plan.html"), "<p>mint</p>\n");
    assert!(shed.undo("plan.html", &change, &trash_id).await);
    assert_eq!(shed.read("plan.html"), "<p>sage</p>\n");
}

#[tokio::test]
async fn an_unknown_sync_is_an_error() {
    let shed = Shed::new();
    shed.write("beds.md", "mint\n");
    shed.write("tools.md", "a spade\n");
    shed.commit(1);
    fs::remove_file(shed.root.join("tools.md")).expect("remove");
    shed.write("beds.md", "sage\n");
    shed.commit(2);
    let syncs = shed.syncs().await;
    let unknown = "0123456789012345678901234567890123456789";

    for (id, path) in [
        (unknown, "beds.md"),
        ("not an id", "beds.md"),
        // A file that the sync does not hold, and one that it deleted.
        (syncs[0].id.as_str(), "plan.html"),
        (syncs[0].id.as_str(), "tools.md"),
    ] {
        let refused = shed.ask(id, path).await;

        assert_eq!(
            refused.expect_err(path).to_string(),
            "This change of the file was not found."
        );
    }
}

#[tokio::test]
async fn a_sync_whose_parent_is_not_here_has_no_before() {
    let shed = Shed::new();
    let full = shed.sandbox.path().join("full");
    shed.sandbox
        .git(shed.sandbox.path(), &["init", "-q", "full"]);
    fs::write(full.join("beds.md"), "mint\n").expect("write");
    shed.commit_in(&full, 1);
    fs::write(full.join("beds.md"), "sage\n").expect("write");
    shed.commit_in(&full, 2);
    // The folder of the notebook takes only the newest commit.
    fs::remove_dir_all(&shed.root).expect("empty");
    let url = format!("file:///{}", full.to_string_lossy().replace('\\', "/"));
    shed.sandbox.git(
        shed.sandbox.path(),
        &["clone", "-q", "--depth", "1", &url, "repo"],
    );

    let change = shed.change("beds.md").await;

    assert_eq!(change.before, None);
    assert!(change.present);
}

// A blank line is not counted, and 0 would say that only the name changed.
#[tokio::test]
async fn a_renamed_note_with_another_content_has_no_0_lines() {
    let shed = Shed::new();
    shed.write("v.md", "one bed of mint\none bed of sage\none of rue\n");
    shed.commit(1);
    shed.rename("v.md", "w.md");
    shed.write("w.md", "one bed of mint\n\none bed of sage\none of rue\n");
    shed.commit(2);

    let syncs = shed.syncs().await;

    let file = &syncs[0].files[0];
    assert_eq!(
        (file.path.as_str(), file.from.as_deref()),
        ("w.md", Some("v.md"))
    );
    assert_eq!(file.lines, None);
}
