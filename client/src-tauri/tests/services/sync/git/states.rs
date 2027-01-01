use common::errors::SyncError;
use common::structs::sync::backend::{Author, BusyState, PushResult, PushWatch};
use common::traits::SyncBackend;
use folium_lib::services::sync::SyncBackendType;

use super::sandbox::Sandbox;

#[test]
fn a_lock_from_another_program_stops_every_write_and_stays() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("b.md", "b\n");
    phone.sync();
    pc.write("a.md", "changed\n");
    pc.scan();
    pc.backend.fetch().expect("fetch");
    pc.write(".git/index.lock", "");

    let busy = Err(SyncError::Busy(BusyState::IndexLocked));
    assert_eq!(pc.backend.commit("Update", "PC", &[]), busy);
    assert_eq!(
        pc.try_merge().map(|_| ()),
        Err(SyncError::Busy(BusyState::IndexLocked))
    );
    assert_eq!(
        pc.backend.lock_state().expect("state").busy,
        Some(BusyState::IndexLocked)
    );
    assert!(pc.exists(".git/index.lock"));
    assert!(!pc.exists("b.md"));
}

#[test]
fn a_merge_in_progress_is_left_alone() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let head = pc.git(&["rev-parse", "HEAD"]);
    pc.write(".git/MERGE_HEAD", head);
    pc.write("a.md", "half merged\n");

    assert_eq!(
        pc.backend.lock_state().expect("state").busy,
        Some(BusyState::Merge)
    );
    pc.scan();
    assert_eq!(
        pc.backend.commit("Update", "PC", &[]),
        Err(SyncError::Busy(BusyState::Merge))
    );
    assert_eq!(pc.text("a.md"), "half merged\n");
}

#[test]
fn a_detached_head_and_another_branch_are_reported() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    assert_eq!(
        pc.backend.lock_state().expect("state").branch.as_deref(),
        Some("main")
    );
    pc.git(&["checkout", "-qb", "side"]);
    assert_eq!(
        pc.backend.lock_state().expect("state").branch.as_deref(),
        Some("side")
    );
    pc.git(&["checkout", "-q", "--detach"]);
    pc.write("a.md", "changed\n");
    pc.scan();

    assert_eq!(pc.backend.lock_state().expect("state").branch, None);
    assert_eq!(
        pc.backend.commit("Update", "PC", &[]),
        Err(SyncError::Detached)
    );
}

#[test]
fn a_new_local_repo_commits_and_has_no_remote() {
    let sandbox = Sandbox::new(true);
    let root = sandbox.path().join("local");
    let mut backend = SyncBackendType::init(&root).expect("init");
    let state = backend.lock_state().expect("state");
    assert!(state.unborn && !state.has_remote && !state.has_upstream);
    assert_eq!(state.branch.as_deref(), Some("main"));
    assert!(backend.history(10).expect("history").is_empty());
    backend.scan().expect("scan");
    assert_eq!(backend.commit("Update", "PC", &[]), Ok(None));
    std::fs::write(root.join("a.md"), "a\n").expect("write");
    backend.scan().expect("scan");

    assert!(
        backend
            .commit("Update", "PC", &[])
            .expect("commit")
            .is_some()
    );
    backend.fetch().expect("fetch");
    assert_eq!(backend.incoming().expect("incoming").tip, None);
    let tip = backend.outgoing().expect("outgoing").tip.expect("a commit");
    assert_eq!(
        backend.push(&tip, &PushWatch::silent()),
        Ok(PushResult::NoRemote)
    );
}

#[test]
fn a_first_push_to_an_empty_remote_sets_the_upstream() {
    let sandbox = Sandbox::new(false);
    let mut pc = sandbox.device("PC");
    assert!(pc.backend.lock_state().expect("state").unborn);
    pc.write("a.md", "a\n");
    pc.sync();

    assert!(pc.backend.lock_state().expect("state").has_upstream);
    assert_eq!(
        pc.git(&["rev-parse", "HEAD"]),
        pc.git(&["rev-parse", "origin/main"])
    );
}

#[test]
fn a_missing_author_is_asked_for() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    std::fs::write(
        sandbox.path().join("home/.gitconfig"),
        "[core]\n\tautocrlf = false\n",
    )
    .expect("config");
    pc.reopen();
    pc.write("a.md", "changed\n");
    pc.scan();

    assert_eq!(
        pc.backend.commit("Update", "PC", &[]),
        Err(SyncError::AuthorMissing)
    );
    pc.backend.set_author(Some(Author {
        name: "Asked".into(),
        email: "asked@example.invalid".into(),
    }));
    pc.scan();
    assert!(
        pc.backend
            .commit("Update", "PC", &[])
            .expect("commit")
            .is_some()
    );
}

#[test]
fn a_folder_that_is_not_a_repo_or_not_empty_is_refused() {
    let sandbox = Sandbox::new(false);
    assert_eq!(
        SyncBackendType::open(&sandbox.path().join("home")).err(),
        Some(SyncError::NotARepo)
    );
    let cloned = SyncBackendType::clone_to(
        &sandbox.remote_url(),
        &sandbox.path().join("home"),
        Default::default(),
    );
    assert_eq!(cloned.err(), Some(SyncError::NotEmpty));
    assert!(sandbox.path().join("home/.gitconfig").exists());
}
