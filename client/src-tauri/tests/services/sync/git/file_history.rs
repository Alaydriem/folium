use std::fs;
use std::path::PathBuf;

use common::structs::sync::backend::FileHistory;
use common::traits::SyncBackend;
use folium_lib::services::sync::SyncBackendType;

use super::device::Device;
use super::sandbox::Sandbox;

// One repo whose commits have times that the test sets.
struct Dated {
    sandbox: Sandbox,
    root: PathBuf,
}

impl Dated {
    // Seconds of the clock. `DAY` keeps them apart.
    const START: u64 = 1_700_000_000;
    const DAY: u64 = 86_400;

    fn new(autocrlf: bool) -> Self {
        let sandbox = Sandbox::new(autocrlf);
        let root = sandbox.path().join("repo");
        sandbox.git(sandbox.path(), &["init", "-q", "repo"]);
        Self { sandbox, root }
    }

    fn write(&self, path: &str, text: &str) {
        fs::write(self.root.join(path), text).expect("write");
    }

    fn commit(&self, day: u64) {
        self.sandbox
            .commit_at(&self.root, Self::START + day * Self::DAY);
    }

    fn git(&self, args: &[&str]) {
        self.sandbox.git(&self.root, args);
    }

    fn at(day: u64) -> Option<u64> {
        Some((Self::START + day * Self::DAY) * 1000)
    }

    fn read(&self, path: &str) -> FileHistory {
        self.read_with(path, None)
    }

    fn read_with(&self, path: &str, known: Option<&FileHistory>) -> FileHistory {
        SyncBackendType::open(&self.root)
            .expect("open")
            .file_history(&Device::path(path), known)
            .expect("history")
    }

    fn days(history: &FileHistory) -> (Option<u64>, Option<u64>, bool) {
        (history.first_ms, history.last_ms, history.dirty)
    }
}

#[test]
fn file_history_gives_the_first_and_the_last_commit_of_the_file() {
    let repo = Dated::new(false);
    for (day, text) in [(1, "one\n"), (2, "two\n"), (3, "three\n")] {
        repo.write("a.md", text);
        repo.commit(day);
    }
    repo.write("b.md", "another note\n");
    repo.commit(4);

    let history = repo.read("a.md");

    assert_eq!(Dated::days(&history), (Dated::at(1), Dated::at(3), false));
    assert!(history.tip.is_some());
}

#[test]
fn file_history_is_empty_for_a_file_with_no_commit() {
    let repo = Dated::new(false);
    repo.write("a.md", "one\n");
    assert_eq!(repo.read("a.md"), {
        FileHistory {
            dirty: true,
            ..FileHistory::default()
        }
    });

    repo.commit(1);
    repo.write("b.md", "two\n");

    assert_eq!(Dated::days(&repo.read("b.md")), (None, None, true));
}

#[test]
fn file_history_follows_a_rename_once_it_is_committed() {
    let repo = Dated::new(false);
    repo.write("old.md", "Water the mint in the north bed.\n");
    repo.commit(1);
    fs::rename(repo.root.join("old.md"), repo.root.join("new.md")).expect("rename");

    assert_eq!(Dated::days(&repo.read("new.md")), (None, None, true));

    repo.commit(5);

    assert_eq!(
        Dated::days(&repo.read("new.md")),
        (Dated::at(1), Dated::at(5), false)
    );
}

#[test]
fn file_history_looks_at_both_sides_of_a_merge() {
    let repo = Dated::new(false);
    repo.write("a.md", "one\n\n\n\n\nfive\n");
    repo.commit(1);
    repo.git(&["checkout", "-qb", "side"]);
    repo.write("a.md", "one\n\n\n\n\nchanged\n");
    repo.commit(3);
    repo.git(&["checkout", "-q", "main"]);
    repo.write("a.md", "changed\n\n\n\n\nfive\n");
    repo.commit(2);
    repo.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);

    // The merge itself holds a text that neither side has, so it is a change of the file.
    let history = repo.read("a.md");

    assert_eq!(history.first_ms, Dated::at(1));
    assert!(history.last_ms >= Dated::at(3), "{history:?}");
}

#[test]
fn file_history_leaves_out_a_merge_that_takes_the_file_from_one_side() {
    let repo = Dated::new(false);
    repo.write("a.md", "one\n");
    repo.commit(1);
    repo.git(&["checkout", "-qb", "side"]);
    repo.write("a.md", "two\n");
    repo.commit(2);
    repo.git(&["checkout", "-q", "main"]);
    repo.write("b.md", "another note\n");
    repo.commit(3);
    repo.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);

    assert_eq!(repo.read("a.md").last_ms, Dated::at(2));
}

#[test]
fn file_history_tells_a_changed_file_from_one_with_other_line_ends() {
    let repo = Dated::new(true);
    repo.write("a.md", "one\ntwo\n");
    repo.commit(1);

    repo.write("a.md", "one\r\ntwo\r\n");
    assert!(!repo.read("a.md").dirty);

    repo.write("a.md", "one\r\nthree\r\n");
    assert!(repo.read("a.md").dirty);
}

#[test]
fn file_history_does_not_guess_the_first_commit_of_a_cut_history() {
    let repo = Dated::new(false);
    for (day, text) in [(1, "one\n"), (2, "two\n")] {
        repo.write("a.md", text);
        repo.commit(day);
    }
    let from = format!("file://{}", repo.root.to_string_lossy().replace('\\', "/"));
    let from = from.replace("file://C:", "file:///C:");
    repo.sandbox.git(
        repo.sandbox.path(),
        &["clone", "-q", "--depth", "1", &from, "cut"],
    );

    let history = SyncBackendType::open(&repo.sandbox.path().join("cut"))
        .expect("open")
        .file_history(&Device::path("a.md"), None)
        .expect("history");

    assert_eq!(Dated::days(&history), (None, Dated::at(2), false));
}

#[test]
fn file_history_uses_an_earlier_answer_only_for_the_same_commit() {
    let repo = Dated::new(false);
    repo.write("a.md", "one\n");
    repo.commit(1);
    let mut known = repo.read("a.md");
    // A time that no commit has shows whether the answer was used.
    known.first_ms = Some(7);

    repo.write("a.md", "two\n");
    let same = repo.read_with("a.md", Some(&known));
    assert_eq!((same.first_ms, same.dirty), (Some(7), true));

    repo.commit(2);
    let later = repo.read_with("a.md", Some(&known));
    assert_eq!(Dated::days(&later), (Dated::at(1), Dated::at(2), false));
}
