use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use common::errors::SyncError;
use common::structs::{NoteVersion, NoteVersions, RepoPath, TextChange, VersionPart};
use common::traits::SyncBackend;
use folium_lib::services::sync::SyncBackendType;

use super::super::engine_app::EngineApp;
use super::device::Device;
use super::sandbox::Sandbox;

// One repo whose commits have times that the test sets.
pub(super) struct Garden {
    pub(super) sandbox: Sandbox,
    pub(super) root: PathBuf,
}

impl Garden {
    // Seconds of the clock. `DAY` keeps them apart.
    pub(super) const START: u64 = 1_700_000_000;
    const DAY: u64 = 86_400;

    pub(super) fn new(autocrlf: bool) -> Self {
        let sandbox = Sandbox::new(autocrlf);
        let root = sandbox.path().join("repo");
        sandbox.git(sandbox.path(), &["init", "-q", "repo"]);
        Self { sandbox, root }
    }

    pub(super) fn write(&self, path: &str, text: &str) {
        fs::write(self.root.join(path), text).expect("write");
    }

    pub(super) fn commit(&self, day: u64) {
        self.sandbox
            .commit_at(&self.root, Self::START + day * Self::DAY);
    }

    pub(super) fn git(&self, args: &[&str]) {
        self.sandbox.git(&self.root, args);
    }

    fn at(day: u64) -> u64 {
        (Self::START + day * Self::DAY) * 1000
    }

    pub(super) fn read_in(root: &Path, path: &str, limit: usize) -> NoteVersions {
        SyncBackendType::open(root)
            .expect("open")
            .versions(&Device::path(path), limit)
            .expect("versions")
    }

    pub(super) fn read(&self, path: &str) -> NoteVersions {
        Self::read_in(&self.root, path, 100)
    }

    // What the app answers for one version of a note.
    async fn marks(&self, path: &str, id: Option<&str>) -> Result<Vec<VersionPart>, anyhow::Error> {
        let data = self.sandbox.path().join("app");
        let app = EngineApp::new(&data, &self.root, |s| s.sync_on = false);
        let id = id.map(str::to_string);
        let text = app
            .engine
            .note_version(EngineApp::REPO, Device::path(path), id, None)
            .await?;
        Ok(text.parts)
    }

    pub(super) fn part(change: TextChange, text: &str) -> VersionPart {
        VersionPart {
            change,
            text: text.to_string(),
        }
    }

    // The time, the lines and whether it is the first, of each version.
    fn rows(versions: &NoteVersions) -> Vec<(u64, u32, bool)> {
        versions
            .versions
            .iter()
            .map(|v| (v.at_ms, v.lines, v.first))
            .collect()
    }

    fn paths(versions: &[NoteVersion]) -> Vec<&str> {
        versions.iter().map(|v| v.path.as_str()).collect()
    }
}

#[test]
fn lists_versions_newest_first() {
    let repo = Garden::new(false);
    repo.write("beds.md", "mint\n");
    repo.commit(1);
    repo.write("beds.md", "mint\nsage\n");
    repo.commit(2);
    repo.write("beds.md", "thyme\nsage\nrue\nchive");
    repo.commit(3);

    let found = repo.read("beds.md");

    assert_eq!(
        Garden::rows(&found),
        vec![
            (Garden::at(3), 3, false),
            (Garden::at(2), 1, false),
            (Garden::at(1), 1, true),
        ]
    );
    assert_eq!((found.more, found.cut, found.unkept), (false, false, None));
}

#[test]
fn counts_only_lines_that_hold_something() {
    let repo = Garden::new(false);
    repo.write("beds.md", "mint\n");
    repo.commit(1);
    repo.write("beds.md", "mint\n\nsage\n");
    repo.commit(2);
    repo.write("beds.md", "mint\n\n\n \t\nsage\n");
    repo.commit(3);

    assert_eq!(
        Garden::rows(&repo.read("beds.md")),
        vec![
            (Garden::at(3), 0, false),
            (Garden::at(2), 1, false),
            (Garden::at(1), 1, true),
        ]
    );

    repo.write("beds.md", "mint\n\n\n\nsage\n\nrue\n\n");

    assert_eq!(repo.read("beds.md").unkept.expect("unkept").lines, 1);
}

#[test]
fn follows_a_rename_to_the_old_name_of_the_versions() {
    let repo = Garden::new(false);
    repo.write(
        "old.md",
        "Water the mint in the north bed.\nThen the sage.\n",
    );
    repo.commit(1);
    fs::rename(repo.root.join("old.md"), repo.root.join("new.md")).expect("rename");
    repo.write(
        "new.md",
        "Water the mint in the north bed.\nThen the rue.\n",
    );
    repo.commit(2);

    let found = repo.read("new.md");

    assert_eq!(Garden::paths(&found.versions), vec!["new.md", "old.md"]);
    assert_eq!(
        Garden::rows(&found),
        vec![(Garden::at(2), 1, false), (Garden::at(1), 2, true)]
    );
}

#[test]
fn a_merge_shows_once_with_the_versions_of_both_sides() {
    let repo = Garden::new(false);
    repo.write("beds.md", "one\n\n\n\n\nfive\n");
    repo.commit(1);
    repo.git(&["checkout", "-qb", "side"]);
    repo.write("beds.md", "one\n\n\n\n\nchanged\n");
    repo.commit(3);
    repo.git(&["checkout", "-q", "main"]);
    repo.write("beds.md", "new\nnewer\n\n\n\n\nfive\n");
    repo.commit(2);
    repo.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);

    let found = repo.read("beds.md");

    // The merge is compared with the side that this device was on, so it adds one line.
    assert_eq!(found.versions.len(), 4, "{found:?}");
    assert_eq!(found.versions[0].lines, 1);
    assert_eq!(
        Garden::rows(&found)[1..],
        [
            (Garden::at(3), 1, false),
            (Garden::at(2), 2, false),
            (Garden::at(1), 2, true),
        ]
    );
}

#[test]
fn a_merge_of_a_rename_and_an_edit_keeps_the_versions_of_both_sides() {
    let repo = Garden::new(false);
    let text = "rows\nof\nbeans\nand\npeas\nby\nthe\nshed\n";
    repo.write("beans.md", text);
    repo.commit(1);
    repo.git(&["checkout", "-qb", "side"]);
    repo.git(&["mv", "beans.md", "pulses.md"]);
    repo.write("pulses.md", &text.replace("shed", "wall"));
    repo.commit(2);
    repo.git(&["checkout", "-q", "main"]);
    repo.write("beans.md", &text.replace("rows", "lines"));
    repo.commit(3);
    repo.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);

    let found = repo.read("pulses.md");

    let days: Vec<u64> = found.versions.iter().skip(1).map(|v| v.at_ms).collect();
    assert_eq!(days, [3, 2, 1].map(Garden::at), "{found:?}");
    assert_eq!(found.versions[1].path, "beans.md");
    assert_eq!(found.versions[2].path, "pulses.md");
}

#[test]
fn leaves_out_a_rename_that_changed_nothing() {
    let repo = Garden::new(false);
    repo.write("old.md", "mint\n");
    repo.commit(1);
    repo.write("old.md", "mint\nsage\n");
    repo.commit(2);
    repo.git(&["mv", "old.md", "new.md"]);
    repo.commit(3);

    let found = repo.read("new.md");

    assert_eq!(
        Garden::rows(&found),
        vec![(Garden::at(2), 1, false), (Garden::at(1), 1, true)]
    );
    assert_eq!(Garden::paths(&found.versions), vec!["old.md", "old.md"]);
}

#[tokio::test]
async fn marks_after_a_rename_compare_with_the_text_under_the_old_name() {
    let repo = Garden::new(false);
    repo.write(
        "old.md",
        "Water the mint in the north bed.\nThen the sage.\n",
    );
    repo.commit(1);
    fs::rename(repo.root.join("old.md"), repo.root.join("new.md")).expect("rename");
    repo.write(
        "new.md",
        "Water the mint in the north bed.\nThen the rue.\n",
    );
    repo.commit(2);
    let newest = &repo.read("new.md").versions[0];

    let parts = repo
        .marks(&newest.path, Some(&newest.id))
        .await
        .expect("marks");

    assert_eq!(
        parts,
        [
            Garden::part(
                TextChange::Same,
                "Water the mint in the north bed.\nThen the "
            ),
            Garden::part(TextChange::Removed, "sage"),
            Garden::part(TextChange::Added, "rue"),
            Garden::part(TextChange::Same, ".\n"),
        ]
    );
}

#[tokio::test]
async fn marks_with_no_id_compare_the_disk_with_the_newest_version() {
    let repo = Garden::new(false);
    repo.write("beds.md", "mint\n");
    repo.commit(1);
    repo.write("beds.md", "mint\r\nrue\r\n");

    let parts = repo.marks("beds.md", None).await.expect("marks");

    assert_eq!(
        parts,
        [
            Garden::part(TextChange::Same, "mint\n"),
            Garden::part(TextChange::Added, "rue\n"),
        ]
    );
}

#[tokio::test]
async fn the_first_version_has_no_marks() {
    let repo = Garden::new(false);
    fs::write(repo.root.join("beds.md"), b"mint \xff\n").expect("write");
    repo.commit(1);
    let first = &repo.read("beds.md").versions[0];

    let parts = repo.marks("beds.md", Some(&first.id)).await.expect("marks");

    assert_eq!(parts, [Garden::part(TextChange::Same, "mint \u{fffd}\n")]);
}

#[tokio::test]
async fn an_id_that_does_not_hold_the_note_is_not_found() {
    let repo = Garden::new(false);
    repo.write("tools.md", "a spade\n");
    repo.commit(1);
    let other = repo.read("tools.md").versions[0].id.clone();
    repo.write("beds.md", "mint\n");
    repo.commit(2);

    for id in [
        other.as_str(),
        "0123456789012345678901234567890123456789",
        "no id",
    ] {
        let refused = repo.marks("beds.md", Some(id)).await.expect_err("refused");

        assert!(
            matches!(refused.downcast_ref(), Some(SyncError::NotFound)),
            "{id}: {refused}"
        );
    }
}

#[test]
fn leaves_out_commits_of_other_notes() {
    let repo = Garden::new(false);
    repo.write("beds.md", "mint\n");
    repo.commit(1);
    repo.write("tools.md", "a spade\n");
    repo.commit(2);

    assert_eq!(
        Garden::rows(&repo.read("beds.md")),
        vec![(Garden::at(1), 1, true)]
    );
}

#[test]
fn tells_text_that_no_version_holds() {
    let repo = Garden::new(true);
    repo.write("beds.md", "mint\nsage\n");
    repo.commit(1);

    // A checkout with CRLF is the same text.
    repo.write("beds.md", "mint\r\nsage\r\n");
    assert_eq!(repo.read("beds.md").unkept, None);

    repo.write("beds.md", "mint\r\nrue\r\nchive\r\n");
    let unkept = repo.read("beds.md").unkept.expect("unkept");

    assert_eq!(unkept.lines, 2);
    assert!(unkept.at_ms > Garden::at(1), "{unkept:?}");
}

#[tokio::test]
async fn a_note_that_became_a_link_is_not_read() {
    let repo = Garden::new(false);
    repo.write("beds.md", "mint\n");
    repo.commit(1);
    let outside = repo.sandbox.path().join("outside.md");
    fs::write(&outside, "kept elsewhere\n").expect("write");
    let note = repo.root.join("beds.md");
    fs::remove_file(&note).expect("remove");
    // On Windows this needs Developer Mode.
    #[cfg(windows)]
    std::os::windows::fs::symlink_file(&outside, &note).expect("link");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&outside, &note).expect("link");

    let found = repo.read("beds.md");
    let refused = repo.marks("beds.md", None).await.expect_err("refused");

    assert_eq!((found.versions.len(), found.unkept), (1, None));
    assert!(
        matches!(refused.downcast_ref(), Some(SyncError::NotFound)),
        "{refused}"
    );
}

#[test]
fn counts_text_that_is_not_utf_8() {
    let repo = Garden::new(false);
    fs::write(repo.root.join("beds.md"), b"mint \xff\n").expect("write");
    repo.commit(1);

    assert_eq!(
        Garden::rows(&repo.read("beds.md")),
        vec![(Garden::at(1), 1, true)]
    );
}

#[test]
fn gives_more_when_the_limit_is_reached() {
    let repo = Garden::new(false);
    for day in 1..=3 {
        repo.write("beds.md", &format!("day {day}\n"));
        repo.commit(day);
    }

    let two = Garden::read_in(&repo.root, "beds.md", 2);
    let all = Garden::read_in(&repo.root, "beds.md", 3);

    assert_eq!(
        Garden::rows(&two),
        vec![(Garden::at(3), 1, false), (Garden::at(2), 1, false)]
    );
    assert!(two.more);
    assert_eq!((all.versions.len(), all.more), (3, false));
}

#[test]
fn a_child_stands_before_its_parent_when_their_times_are_equal() {
    let repo = Garden::new(false);
    repo.write("beds.md", "mint\n");
    repo.commit(1);
    repo.write("beds.md", "mint\nsage\nrue\n");
    repo.commit(1);

    let found = repo.read("beds.md");

    assert_eq!(
        Garden::rows(&found),
        vec![(Garden::at(1), 2, false), (Garden::at(1), 1, true)]
    );
}

#[test]
fn an_uncommitted_note_has_no_versions() {
    let repo = Garden::new(false);
    repo.write("beds.md", "mint\n");
    assert_eq!(repo.read("beds.md"), NoteVersions::default());

    repo.commit(1);
    repo.write("new.md", "sage\n");

    assert_eq!(repo.read("new.md"), NoteVersions::default());
}

#[test]
fn versions_of_a_cut_history_start_after_the_edge() {
    let repo = Garden::new(false);
    for (day, text) in [(1, "one\n"), (2, "two\n"), (3, "three\n")] {
        repo.write("beds.md", text);
        repo.commit(day);
    }
    let from = format!("file://{}", repo.root.to_string_lossy().replace('\\', "/"));
    let from = from.replace("file://C:", "file:///C:");
    repo.sandbox.git(
        repo.sandbox.path(),
        &["clone", "-q", "--depth", "2", &from, "cut"],
    );

    let found = Garden::read_in(&repo.sandbox.path().join("cut"), "beds.md", 100);

    assert_eq!(Garden::rows(&found), vec![(Garden::at(3), 1, false)]);
    assert!(found.cut);
}

#[tokio::test]
async fn versions_do_not_wait_for_a_sync_that_writes() {
    let repo = Garden::new(false);
    repo.write("beds.md", "mint\n");
    repo.commit(1);
    let app = EngineApp::new(&repo.sandbox.path().join("app"), &repo.root, |s| {
        s.sync_on = false
    });
    let lock = app.repos.write_lock(EngineApp::REPO);
    let _held = lock.lock_owned().await;
    let path = RepoPath::new("beds.md").expect("path");

    let found = tokio::time::timeout(
        Duration::from_secs(5),
        app.engine.note_versions(EngineApp::REPO, path, 100),
    )
    .await
    .expect("no wait")
    .expect("versions");

    assert_eq!(found.versions.len(), 1);
}
