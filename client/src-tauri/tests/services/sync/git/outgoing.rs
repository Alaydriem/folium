use common::structs::sync::backend::IncomingChanges;
use common::traits::SyncBackend;
use folium_lib::services::sync::SyncBackendType;

use super::device::Device;
use super::sandbox::Sandbox;

struct Octarine;

impl Octarine {
    // Another program commits with git, and Folium only finds the commit.
    fn commits_removal(pc: &Device<'_>, path: &str) {
        pc.git(&["rm", "-q", path]);
        pc.git(&["commit", "-qm", "removed by another program"]);
    }

    fn deleted(changes: &IncomingChanges) -> Vec<&str> {
        changes.deleted.iter().map(|d| d.path.as_str()).collect()
    }
}

#[test]
fn committed_deletions_are_listed_after_later_commits() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("a.md", b"a\n"), ("b.md", b"b\n"), ("c.md", b"c\n")]);
    let mut pc = sandbox.device("PC");
    assert_eq!(pc.backend.outgoing().expect("outgoing"), {
        IncomingChanges {
            tip: Some(pc.git(&["rev-parse", "HEAD"]).trim().to_string()),
            tracked: 3,
            ..IncomingChanges::default()
        }
    });
    Octarine::commits_removal(&pc, "a.md");
    Octarine::commits_removal(&pc, "b.md");
    pc.write("d.md", "d\n");
    pc.commit();

    let changes = pc.backend.outgoing().expect("outgoing");

    assert_eq!(Octarine::deleted(&changes), ["a.md", "b.md"]);
    assert_eq!(changes.added, [Device::path("d.md")]);
    assert_eq!((changes.commits, changes.tracked), (3, 3));
    assert!(!changes.first_push);
}

#[test]
fn deletions_that_came_in_through_a_merge_commit_are_listed() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("b.md", b"b\n")]);
    let mut pc = sandbox.device("PC");
    pc.git(&["checkout", "-qb", "side"]);
    Octarine::commits_removal(&pc, "a.md");
    pc.git(&["checkout", "-q", "main"]);
    pc.write("c.md", "c\n");
    pc.commit();
    pc.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);
    pc.reopen();

    let changes = pc.backend.outgoing().expect("outgoing");

    assert_eq!(Octarine::deleted(&changes), ["a.md"]);
}

#[test]
fn a_new_branch_is_compared_with_a_branch_the_remote_has() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("b.md", b"b\n")]);
    let mut pc = sandbox.device("PC");
    pc.git(&["checkout", "-qb", "side"]);
    Octarine::commits_removal(&pc, "a.md");
    pc.reopen();

    let changes = pc.backend.outgoing().expect("outgoing");

    assert!(changes.first_push);
    assert_eq!(Octarine::deleted(&changes), ["a.md"]);
    assert_eq!((changes.commits, changes.tracked), (1, 2));
}

#[test]
fn a_first_push_to_an_empty_remote_is_told_apart_from_nothing_to_send() {
    let sandbox = Sandbox::new(false);
    let mut pc = sandbox.device("PC");
    // No commit yet.
    assert_eq!(pc.backend.outgoing(), Ok(IncomingChanges::default()));
    pc.write("a.md", "a\n");
    pc.commit();

    let changes = pc.backend.outgoing().expect("outgoing");

    assert!(changes.first_push);
    assert_eq!(changes.added, [Device::path("a.md")]);
    assert_eq!((changes.commits, changes.tracked), (1, 0));
    pc.push();
    assert_eq!(pc.backend.outgoing().expect("outgoing").commits, 0);
}

#[test]
fn a_repo_with_no_remote_has_nothing_to_send() {
    let sandbox = Sandbox::new(false);
    let root = sandbox.path().join("local");
    let mut backend = SyncBackendType::init(&root).expect("init");
    std::fs::write(root.join("a.md"), "a\n").expect("write");
    backend.scan().expect("scan");
    backend.commit("Update", "PC", &[]).expect("commit");

    let changes = backend.outgoing().expect("outgoing");
    assert!(changes.tip.is_some());
    assert_eq!((changes.commits, changes.deleted.len()), (0, 0));
}
