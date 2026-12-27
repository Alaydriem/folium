use common::structs::sync::backend::SkipReason;
use common::traits::SyncBackend;

use super::device::Device;
use super::sandbox::Sandbox;

#[test]
fn merge_never_overwrites_an_unsynced_edit() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("note.md", b"one\n"), ("other.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("note.md", "from the phone\n");
    phone.write("other.md", "from the phone\n");
    phone.write("new.md", "from the phone\n");
    phone.sync();
    pc.commit();
    pc.backend.fetch().expect("fetch");
    pc.write("note.md", "typed after the commit\n");
    pc.write("new.md", "made after the commit\n");
    let head = pc.git(&["rev-parse", "HEAD"]);

    let report = pc.try_merge().expect("merge");

    assert_eq!(report.commit, None);
    let blocked: Vec<&str> = report.blocked.iter().map(|p| p.as_str()).collect();
    assert_eq!(blocked, ["new.md", "note.md"]);
    assert_eq!(pc.text("note.md"), "typed after the commit\n");
    assert_eq!(pc.text("new.md"), "made after the commit\n");
    assert_eq!(pc.text("other.md"), "one\r\n");
    assert_eq!(pc.git(&["rev-parse", "HEAD"]), head);

    pc.sync();
    assert_eq!(pc.text("note.md"), "typed after the commit\n");
    assert_eq!(pc.text("other.md").trim_end(), "from the phone");
    assert_eq!(pc.files("").len(), 5);
}

// A program that holds a file open makes its replacement fail, after the branch has moved.
#[cfg(windows)]
struct Held;

#[cfg(windows)]
impl Held {
    fn open(path: std::path::PathBuf) -> std::fs::File {
        use std::os::windows::fs::OpenOptionsExt;
        // Others may read, but not write, replace or delete.
        std::fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(path)
            .expect("open")
    }
}

#[cfg(windows)]
#[test]
fn a_merge_stopped_after_the_refs_is_finished_by_the_next_scan() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("a.md", b"one\n"), ("b.md", b"one\n"), ("c.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("a.md", "from the phone\n");
    phone.write("b.md", "from the phone\n");
    phone.remove("c.md");
    phone.write("d.md", "from the phone\n");
    phone.sync();
    pc.commit();
    pc.backend.fetch().expect("fetch");
    let old = pc.git(&["rev-parse", "HEAD"]);

    let held = Held::open(pc.root.join("b.md"));
    let report = pc.try_merge().expect("merge");
    let skipped: Vec<(&str, SkipReason)> = report
        .skipped
        .iter()
        .map(|s| (s.path.as_str(), s.reason))
        .collect();
    assert_eq!(skipped, [("b.md", SkipReason::NotWritten)]);
    assert_eq!(pc.text("a.md").trim_end(), "from the phone");
    // While it is held, a sync goes on and never commits the old text over the new one.
    pc.reopen();
    let waiting = pc.scan();
    assert!(waiting.modified.is_empty(), "{waiting:?}");
    assert_eq!(waiting.skipped.len(), 1, "{waiting:?}");
    assert_eq!(pc.commit(), None);
    drop(held);
    assert_ne!(pc.git(&["rev-parse", "HEAD"]), old);
    assert_eq!(pc.text("b.md"), "one\r\n");
    // As if the app had stopped before the index was written too.
    pc.git(&["reset", "-q", old.trim(), "--", "b.md"]);
    pc.reopen();

    let scan = pc.scan();

    assert!(scan.modified.is_empty(), "{scan:?}");
    assert!(scan.added.is_empty() && scan.deleted.is_empty(), "{scan:?}");
    assert_eq!(pc.text("a.md").trim_end(), "from the phone");
    assert_eq!(pc.text("b.md").trim_end(), "from the phone");
    assert_eq!(pc.text("d.md").trim_end(), "from the phone");
    assert!(!pc.exists("c.md"));
    assert_eq!(pc.status(), "");
    assert_eq!(pc.commit(), None);
}

#[cfg(windows)]
#[test]
fn an_edit_made_while_a_merge_was_stopped_is_kept_beside_the_incoming_text() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"one\n"), ("b.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("a.md", "from the phone\n");
    phone.write("b.md", "from the phone\n");
    phone.sync();
    pc.commit();
    pc.backend.fetch().expect("fetch");
    let held = Held::open(pc.root.join("b.md"));
    assert_eq!(pc.try_merge().expect("merge").skipped.len(), 1);
    drop(held);
    pc.write("b.md", "typed while it was stopped\n");
    pc.reopen();

    let scan = pc.scan();

    assert_eq!(scan.recovered.conflicts.len(), 1, "{scan:?}");
    assert_eq!(pc.text("b.md"), "typed while it was stopped\n");
    let texts: Vec<String> = pc.files("").iter().map(|f| pc.text(f)).collect();
    assert_eq!(
        texts.iter().filter(|t| *t == "from the phone\n").count(),
        2,
        "{texts:?}"
    );
}

#[test]
fn a_file_where_an_incoming_folder_goes_blocks_the_merge() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), (".gitignore", b"thing\n")]);
    let mut pc = sandbox.device("PC");
    let other = sandbox.device("Phone");
    other.write("thing/note.md", "theirs\n");
    other.git(&["add", "-f", "thing/note.md"]);
    other.git(&["commit", "-qm", "folder"]);
    other.git(&["push", "-q"]);
    pc.write("thing", "an ignored file of mine\n");
    let head = pc.git(&["rev-parse", "HEAD"]);

    let report = pc.merge();

    assert_eq!(report.commit, None);
    assert_eq!(report.blocked, [Device::path("thing/note.md")]);
    assert_eq!(pc.git(&["rev-parse", "HEAD"]), head);
    assert_eq!(pc.text("thing"), "an ignored file of mine\n");
}

#[test]
fn a_folder_can_become_a_file_and_a_name_can_change_its_case() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[
        ("thing/note.md", b"in a folder\n"),
        ("lower.md", b"same text\n"),
    ]);
    let mut pc = sandbox.device("PC");
    let other = sandbox.device("Phone");
    other.git(&["rm", "-rq", "thing"]);
    other.write("thing", "now a file\n");
    other.git(&["mv", "lower.md", "Lower.md"]);
    other.git(&["add", "-A"]);
    other.git(&["commit", "-qm", "reshape"]);
    other.git(&["push", "-q"]);

    let report = pc.sync();

    assert!(report.commit.is_some());
    assert_eq!(pc.text("thing"), "now a file\n");
    assert_eq!(pc.files(""), ["Lower.md", "thing"]);
    assert_eq!(pc.status(), "");
}
