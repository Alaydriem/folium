use std::fs;

use common::errors::SyncError;
use common::structs::{NoteVersion, NoteVersions, TextChange, VersionPart, VersionPlace};

use super::super::engine_app::EngineApp;
use super::device::Device;
use super::versions::Garden;

// Commits at minutes of the clock, with the device line that Folium writes.
struct Sitting {
    garden: Garden,
}

impl Sitting {
    const PATH: &'static str = "beds.md";

    fn new() -> Self {
        Self {
            garden: Garden::new(false),
        }
    }

    fn commit(&self, second: u64, device: Option<&str>) {
        let message = match device {
            Some(device) => format!("a change\n\nFolium-Device: {device}"),
            None => "a change".to_string(),
        };
        self.garden
            .sandbox
            .commit_with(&self.garden.root, Garden::START + second, &message);
    }

    fn save(&self, minute: u64, device: Option<&str>, text: &str) {
        self.garden.write(Self::PATH, text);
        self.commit(minute * 60, device);
    }

    fn at(minute: u64) -> u64 {
        (Garden::START + minute * 60) * 1000
    }

    fn read(&self) -> NoteVersions {
        self.garden.read(Self::PATH)
    }

    // The minute, the lines and whether it has older versions in it, of each row.
    fn rows(found: &NoteVersions) -> Vec<(u64, u32, bool)> {
        found
            .versions
            .iter()
            .map(|v| {
                let minute = (v.at_ms / 1000 - Garden::START) / 60;
                (minute, v.lines, v.since.is_some())
            })
            .collect()
    }

    // What the app answers for one row.
    async fn marks(
        &self,
        row: &NoteVersion,
        since: Option<VersionPlace>,
    ) -> Result<Vec<VersionPart>, anyhow::Error> {
        let data = self.garden.sandbox.path().join("app");
        let app = EngineApp::new(&data, &self.garden.root, |s| s.sync_on = false);
        let text = app
            .engine
            .note_version(
                EngineApp::REPO,
                Device::path(&row.path),
                Some(row.id.clone()),
                since,
            )
            .await?;
        Ok(text.parts)
    }
}

#[test]
fn versions_close_in_time_are_one_row() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "mint\n");
    repo.save(100, Some("Desk"), "mint\nsage\n");
    repo.save(106, Some("Desk"), "mint\nsage\nrue\n");
    repo.save(112, Some("Desk"), "mint\nsage\nrue\ndill\n");

    let found = repo.read();

    assert_eq!(Sitting::rows(&found), [(112, 3, true), (0, 1, false)]);
    assert_eq!(found.versions[0].at_ms, Sitting::at(112));
    assert_eq!(found.versions[1].since, None);
    let since = found.versions[0].since.as_ref().expect("since");
    assert_eq!(since.path, "beds.md");
    assert_ne!(since.id, found.versions[0].id);
}

#[test]
fn a_row_counts_only_the_lines_that_hold_something() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "mint\n");
    repo.save(100, Some("Desk"), "mint\n\nsage\n");
    repo.save(102, Some("Desk"), "mint\n\nsage\n\nrue\n");

    let found = repo.read();

    assert_eq!(Sitting::rows(&found), [(102, 2, true), (0, 1, false)]);
}

#[test]
fn ten_minutes_apart_is_a_new_row() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "mint\n");
    repo.save(10, Some("Desk"), "mint\nsage\n");
    repo.garden.write("beds.md", "mint\nsage\nrue\n");
    repo.commit(20 * 60 - 1, Some("Desk"));

    let found = repo.read();

    assert_eq!(Sitting::rows(&found), [(19, 2, true), (0, 1, false)]);
}

#[test]
fn another_device_starts_a_new_row() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "mint\n");
    repo.save(1, Some("Phone"), "mint\nsage\n");
    repo.save(2, Some("Desk"), "mint\nsage\nrue\n");

    let found = repo.read();

    assert_eq!(
        Sitting::rows(&found),
        [(2, 1, false), (1, 1, false), (0, 1, false)]
    );
}

#[test]
fn a_version_with_no_device_stays_alone() {
    let repo = Sitting::new();
    repo.save(0, None, "mint\n");
    repo.save(1, None, "mint\nsage\n");
    repo.save(2, Some("Desk"), "mint\nsage\nrue\n");

    let found = repo.read();

    assert_eq!(
        Sitting::rows(&found),
        [(2, 1, false), (1, 1, false), (0, 1, false)]
    );
}

#[test]
fn a_merge_does_not_join_two_sides() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "one\n\n\n\n\nfive\n");
    repo.garden.git(&["checkout", "-qb", "side"]);
    repo.save(101, Some("Desk"), "one\n\n\n\n\nchanged\n");
    repo.garden.git(&["checkout", "-q", "main"]);
    repo.save(102, Some("Desk"), "new\n\n\n\n\nfive\n");
    repo.garden
        .git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);

    let found = repo.read();

    assert_eq!(
        Sitting::rows(&found)[1..],
        [(102, 1, false), (101, 1, false), (0, 2, false)]
    );
    assert_eq!(found.versions[0].since, None);
}

#[test]
fn a_rename_alone_does_not_end_a_session() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "mint\n");
    repo.save(100, Some("Desk"), "mint\nsage\n");
    repo.garden.git(&["mv", "beds.md", "herbs.md"]);
    repo.commit(101 * 60, Some("Desk"));
    repo.garden.write("herbs.md", "mint\nsage\nrue\n");
    repo.commit(102 * 60, Some("Desk"));

    let found = repo.garden.read("herbs.md");

    assert_eq!(Sitting::rows(&found), [(102, 2, true), (0, 1, false)]);
    let since = found.versions[0].since.as_ref().expect("since");
    assert_eq!(since.path, "beds.md");
}

#[tokio::test]
async fn the_marks_of_a_row_show_the_whole_session() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "Water the mint.\n");
    repo.save(100, Some("Desk"), "Water the sage.\n");
    repo.save(105, Some("Desk"), "Water the sage.\nThen rest.\n");
    let row = repo.read().versions[0].clone();

    let parts = repo.marks(&row, row.since.clone()).await.expect("marks");

    assert_eq!(
        parts,
        [
            Garden::part(TextChange::Same, "Water the "),
            Garden::part(TextChange::Removed, "mint"),
            Garden::part(TextChange::Added, "sage.\nThen rest"),
            Garden::part(TextChange::Same, ".\n"),
        ]
    );
}

#[tokio::test]
async fn a_since_that_is_no_older_version_is_not_found() {
    let repo = Sitting::new();
    repo.garden.write("tools.md", "a spade\n");
    repo.commit(0, Some("Desk"));
    let other = repo.garden.read("tools.md").versions[0].id.clone();
    repo.save(100, Some("Desk"), "mint\n");
    repo.save(200, Some("Desk"), "mint\nsage\n");
    let found = repo.read();
    let (newest, older) = (&found.versions[0], &found.versions[1]);
    let place = |id: &str| VersionPlace {
        id: id.to_string(),
        path: "beds.md".to_string(),
    };

    for (row, since) in [
        (newest, place("0123456789012345678901234567890123456789")),
        (newest, place("no id")),
        (newest, place(&other)),
        (newest, place(&newest.id)),
        (older, place(&newest.id)),
    ] {
        let id = since.id.clone();
        let refused = repo.marks(row, Some(since)).await.expect_err("refused");

        assert!(
            matches!(refused.downcast_ref(), Some(SyncError::NotFound)),
            "{id}: {refused}"
        );
    }
}

#[test]
fn a_session_with_the_first_version_is_first() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "mint\n");
    repo.save(5, Some("Desk"), "mint\nsage\n");

    let found = repo.read();

    assert_eq!(Sitting::rows(&found), [(5, 2, true)]);
    assert!(found.versions[0].first);
}

// A version that is brought back has an old text. It starts a row, so the text that it
// replaced stays in the history.
#[test]
fn a_return_to_the_text_before_starts_a_row() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "mint\n");
    repo.save(100, Some("Desk"), "mint\nsage\n");
    repo.save(101, Some("Desk"), "mint\n");

    let found = repo.read();

    assert_eq!(
        Sitting::rows(&found),
        [(101, 1, false), (100, 1, false), (0, 1, false)]
    );
}

#[test]
fn a_return_to_an_older_text_starts_a_row() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "mint\n");
    repo.save(50, Some("Desk"), "mint\nrue\n");
    repo.save(100, Some("Desk"), "mint\nrue\nsage\n");
    repo.save(101, Some("Desk"), "mint\n");

    let found = repo.read();
    let first_page = Garden::read_in(&repo.garden.root, "beds.md", 1);

    assert_eq!(
        Sitting::rows(&found),
        [
            (101, 2, false),
            (100, 1, false),
            (50, 1, false),
            (0, 1, false)
        ]
    );
    assert_eq!(first_page.versions[..], found.versions[..1]);
    assert!(first_page.more);
}

#[test]
fn typing_after_a_return_joins_its_row() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "mint\n");
    repo.save(100, Some("Desk"), "mint\nsage\n");
    repo.save(101, Some("Desk"), "mint\n");
    repo.save(103, Some("Desk"), "mint\ndill\n");

    let found = repo.read();

    assert_eq!(
        Sitting::rows(&found),
        [(103, 1, true), (100, 1, false), (0, 1, false)]
    );
}

#[tokio::test]
async fn undo_of_a_return_keeps_both_texts_each_with_its_marks() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "mint\n");
    repo.save(100, Some("Desk"), "mint\nsage\n");
    repo.save(101, Some("Desk"), "mint\n");
    repo.save(102, Some("Desk"), "mint\nsage\n");

    let found = repo.read();

    assert_eq!(
        Sitting::rows(&found),
        [
            (102, 1, false),
            (101, 1, false),
            (100, 1, false),
            (0, 1, false)
        ]
    );
    let changes = [TextChange::Added, TextChange::Removed, TextChange::Added];
    for (row, change) in found.versions.iter().zip(changes) {
        let parts = repo.marks(row, row.since.clone()).await.expect("marks");
        assert_eq!(
            parts,
            [
                Garden::part(TextChange::Same, "mint\n"),
                Garden::part(change, "sage\n"),
            ]
        );
    }
}

#[test]
fn the_limit_counts_rows() {
    let repo = Sitting::new();
    let mut text = String::new();
    // Three sessions of three versions each.
    for minute in [0, 1, 2, 100, 101, 102, 200, 201, 202] {
        text.push_str(&format!("minute {minute}\n"));
        fs::write(repo.garden.root.join("beds.md"), &text).expect("write");
        repo.commit(minute * 60, Some("Desk"));
    }

    let two = Garden::read_in(&repo.garden.root, "beds.md", 2);
    let three = Garden::read_in(&repo.garden.root, "beds.md", 3);

    assert_eq!(Sitting::rows(&two), [(202, 3, true), (102, 3, true)]);
    assert!(two.more);
    assert_eq!(
        Sitting::rows(&three),
        [(202, 3, true), (102, 3, true), (2, 3, true)]
    );
    assert!(!three.more);
    assert!(three.versions[2].first);
}

#[test]
fn a_merge_is_a_row_of_its_own() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "one\n\n\n\n\nfive\n");
    repo.garden.git(&["checkout", "-qb", "side"]);
    repo.save(50, Some("Phone"), "one\n\n\n\n\nchanged\n");
    repo.garden.git(&["checkout", "-q", "main"]);
    repo.save(100, Some("Desk"), "new\n\n\n\n\nfive\n");
    repo.save(102, Some("Desk"), "newer\n\n\n\n\nfive\n");
    repo.garden
        .git(&["merge", "-q", "--no-ff", "--no-commit", "side"]);
    repo.commit(103 * 60, Some("Desk"));
    repo.save(104, Some("Desk"), "newest\n\n\n\n\nchanged\n");

    let found = repo.read();

    assert_eq!(
        Sitting::rows(&found),
        [
            (104, 1, false),
            (103, 1, false),
            (102, 1, true),
            (50, 1, false),
            (0, 2, false)
        ]
    );
}

#[test]
fn a_merge_that_left_the_note_alone_does_not_end_a_session() {
    let repo = Sitting::new();
    repo.save(0, Some("Desk"), "mint\n");
    repo.garden.git(&["checkout", "-qb", "side"]);
    repo.garden.write("tools.md", "a spade\n");
    repo.commit(50 * 60, Some("Phone"));
    repo.garden.git(&["checkout", "-q", "main"]);
    repo.save(100, Some("Desk"), "mint\nsage\n");
    repo.garden
        .git(&["merge", "-q", "--no-ff", "--no-commit", "side"]);
    repo.commit(101 * 60, Some("Desk"));
    repo.save(102, Some("Desk"), "mint\nsage\nrue\n");

    let found = repo.read();

    assert_eq!(Sitting::rows(&found), [(102, 2, true), (0, 1, false)]);
}
