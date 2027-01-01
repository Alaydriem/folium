use std::fs;

use common::errors::SyncError;
use common::structs::sync::backend::{PushResult, PushWatch, SkipReason};
use common::traits::SyncBackend;
use folium_lib::services::sync::BranchMove;
use git2::Repository;

use super::device::Device;
use super::sandbox::Sandbox;

struct Make;

impl Make {
    // A commit that the git program on Windows would refuse to make, pushed from a clone.
    fn odd_commit(other: &Device<'_>, files: &[(&str, &[u8])]) {
        let repo = Repository::open(&other.root).expect("repo");
        let head = repo.head().and_then(|h| h.peel_to_commit()).expect("head");
        let mut builder = repo
            .treebuilder(Some(&head.tree().expect("tree")))
            .expect("builder");
        for (name, bytes) in files {
            let blob = repo.blob(bytes).expect("blob");
            builder.insert(name, blob, 0o100644).expect("insert");
        }
        let tree = builder.write().expect("write");
        let tree = repo.find_tree(tree).expect("tree");
        let who = repo.signature().expect("signature");
        repo.commit(Some("HEAD"), &who, &who, "odd", &tree, &[&head])
            .expect("commit");
        other.git(&["push", "-q"]);
    }

    fn blob(pc: &Device<'_>, at: &str) -> String {
        pc.git(&["rev-parse", at]).trim().to_string()
    }

    // A journal as a stopped merge leaves it. A `None` side means no file.
    fn journal(pc: &Device<'_>, to: &str, path: &str, old: Option<&str>, new: Option<&str>) {
        let journal = serde_json::json!({
            "to": Self::blob(pc, to),
            "branch": "main",
            "device": "Phone",
            "seconds": 0,
            "entries": [{"path": path, "old": old, "new": new, "mode": 33188, "write": true}],
        });
        fs::write(
            pc.root.join(".git/folium-checkout.json"),
            journal.to_string(),
        )
        .expect("journal");
    }

    fn journal_left(pc: &Device<'_>) -> bool {
        pc.root.join(".git/folium-checkout.json").exists()
    }

    // Others may read, but not write, replace or delete.
    #[cfg(windows)]
    fn hold(path: std::path::PathBuf) -> fs::File {
        use std::os::windows::fs::OpenOptionsExt;
        fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(path)
            .expect("open")
    }

    // A junction needs no special right on Windows.
    fn link_folder(from: &std::path::Path, to: &std::path::Path) {
        #[cfg(windows)]
        {
            let made = std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J"])
                .arg(from)
                .arg(to)
                .output()
                .expect("mklink");
            assert!(made.status.success(), "{made:?}");
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(to, from).expect("link");
    }
}

#[cfg(windows)]
#[test]
fn an_incoming_name_that_windows_cannot_hold_does_not_stop_the_sync() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let other = sandbox.device("Phone");
    Make::odd_commit(&other, &[("What now?.md", b"why\n"), ("a.md", b"two\n")]);

    let report = pc.sync();

    assert_eq!(pc.text("a.md"), "two\n");
    let skipped: Vec<SkipReason> = report.skipped.iter().map(|s| s.reason).collect();
    assert_eq!(skipped, [SkipReason::BadName]);
    let scan = pc.scan();
    assert!(
        scan.deleted.is_empty() && scan.modified.is_empty(),
        "{scan:?}"
    );
    pc.write("a.md", "three\n");
    pc.sync();
    let kept = pc.git(&["ls-tree", "--name-only", "HEAD"]);
    assert!(kept.contains("What now?.md"), "{kept}");

    // The same name in a clone.
    let mut late = sandbox.device("Late");
    assert_eq!(late.text("a.md"), "three\n");
    let scan = late.scan();
    assert!(scan.deleted.is_empty(), "{scan:?}");
    assert_eq!(late.commit(), None);
}

#[test]
fn a_sparse_checkout_is_refused_before_anything_is_written() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("keep/a.md", b"a\n"), ("out/b.md", b"b\n")]);
    let mut pc = sandbox.device("PC");
    let head = pc.git(&["rev-parse", "HEAD"]);
    pc.git(&["sparse-checkout", "set", "keep"]);
    assert!(!pc.exists("out/b.md"));
    pc.reopen();

    assert_eq!(pc.backend.scan(), Err(SyncError::SparseCheckout));
    assert_eq!(
        pc.backend.commit("Update", "PC", &[]),
        Err(SyncError::SparseCheckout)
    );
    assert_eq!(pc.backend.fetch(), Err(SyncError::SparseCheckout));
    assert_eq!(pc.git(&["rev-parse", "HEAD"]), head);
}

#[test]
fn a_skip_worktree_file_is_never_a_deletion() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("b.md", b"b\n")]);
    let mut pc = sandbox.device("PC");
    pc.git(&["update-index", "--skip-worktree", "b.md"]);
    pc.remove("b.md");

    assert_eq!(pc.backend.scan(), Err(SyncError::SparseCheckout));
}

#[test]
fn an_incoming_change_of_line_ends_is_not_taken_for_an_edit() {
    for (first, second) in [("\n", "\r\n"), ("\r\n", "\n")] {
        let sandbox = Sandbox::new(true);
        // The other device stores the bytes as they are.
        let old = format!("one{first}two{first}");
        let new = format!("one{second}changed{second}");
        sandbox.seed(&[("start.md", b"start\n")]);
        let mut phone = sandbox.device("Phone");
        phone.git(&["config", "core.autocrlf", "false"]);
        phone.write("note.md", &old);
        phone.git(&["add", "-A"]);
        phone.git(&["commit", "-qm", "note"]);
        phone.git(&["push", "-q"]);
        let mut pc = sandbox.device("PC");
        phone.write("note.md", &new);
        phone.git(&["add", "-A"]);
        phone.git(&["commit", "-qm", "changed"]);
        phone.git(&["push", "-q"]);

        let report = pc.sync();

        assert!(report.conflicts.is_empty(), "{first:?}: {report:?}");
        assert_eq!(report.updated, [Device::path("note.md")], "{first:?}");
        assert_eq!(pc.text("note.md"), format!("one\r\nchanged\r\n"));
        assert_eq!(pc.files(""), ["note.md", "start.md"]);
        phone.reopen();
    }
}

#[test]
fn a_line_end_attribute_that_arrives_with_a_change_is_followed() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[
        (".gitattributes", b"*.md text eol=lf\n"),
        ("a.md", b"one\n"),
    ]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write(".gitattributes", "*.md text eol=crlf\n");
    phone.write("a.md", "two\n");
    phone.sync();

    pc.sync();

    assert_eq!(pc.text("a.md"), "two\r\n");
}

#[test]
fn a_merge_takes_the_commit_that_was_checked_and_no_later_one() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("b.md", b"b\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("c.md", "c\n");
    phone.sync();
    pc.backend.fetch().expect("fetch");
    let checked = pc.backend.incoming().expect("incoming").tip.expect("tip");
    phone.remove("a.md");
    phone.sync();
    // Another program fetches between the check and the merge.
    pc.git(&["fetch", "-q"]);

    pc.backend.merge("PC", &checked).expect("merge");

    assert_eq!(pc.text("a.md"), "a\n");
    assert_eq!(pc.text("c.md"), "c\n");
    let gone = "0123456789012345678901234567890123456789";
    assert_eq!(pc.backend.merge("PC", gone), Err(SyncError::RepoMoved));
}

#[test]
fn a_push_sends_the_commit_that_was_checked_and_no_later_one() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    pc.write("b.md", "b\n");
    pc.commit();
    let checked = pc.backend.outgoing().expect("outgoing").tip.expect("tip");
    pc.git(&["rm", "-q", "a.md"]);
    pc.git(&["commit", "-qm", "removed"]);

    assert_eq!(
        pc.backend.push(&checked, &PushWatch::silent()),
        Ok(PushResult::Pushed)
    );

    let remote = sandbox.git(&sandbox.remote(), &["rev-parse", "main"]);
    assert_eq!(remote.trim(), checked);
    let refs = pc.git(&["for-each-ref", "refs/folium"]);
    assert_eq!(refs, "");
}

#[test]
fn a_commit_without_a_fresh_scan_is_refused() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("b.md", b"b\n")]);
    let mut pc = sandbox.device("PC");
    assert_eq!(
        pc.backend.commit("Update", "PC", &[]),
        Err(SyncError::NotScanned)
    );
    pc.scan();
    pc.backend.commit("Update", "PC", &[]).expect("nothing");
    pc.remove("a.md");

    assert_eq!(
        pc.backend.commit("Update", "PC", &[]),
        Err(SyncError::NotScanned)
    );
    assert!(pc.git(&["ls-files"]).contains("a.md"));
}

#[cfg(windows)]
#[test]
fn retries_of_a_stopped_merge_make_no_more_copies() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"one\n"), ("b.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("a.md", "phone\n");
    phone.write("b.md", "phone\n");
    phone.sync();
    pc.backend.fetch().expect("fetch");
    let held = Make::hold(pc.root.join("b.md"));
    pc.try_merge().expect("merge");
    // Written already: what the person does with it now is theirs.
    pc.write("a.md", "one\n");
    for _ in 0..3 {
        pc.scan();
    }
    drop(held);

    let scan = pc.scan();

    assert_eq!(pc.text("a.md"), "one\n");
    assert_eq!(pc.text("b.md"), "phone\n");
    assert_eq!(pc.files(""), ["a.md", "b.md"]);
    assert_eq!(scan.modified, [Device::path("a.md")], "{scan:?}");
}

#[cfg(windows)]
#[test]
fn a_file_deleted_elsewhere_and_edited_here_while_it_waited_stays() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("c.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.remove("c.md");
    phone.sync();
    pc.backend.fetch().expect("fetch");
    let held = Make::hold(pc.root.join("c.md"));
    pc.try_merge().expect("merge");
    // While it waits it is not brought back.
    assert!(pc.scan().added.is_empty());
    drop(held);
    pc.write("c.md", "typed\n");

    let scan = pc.scan();

    assert_eq!(pc.text("c.md"), "typed\n");
    assert_eq!(scan.added, [Device::path("c.md")]);
}

#[test]
fn a_read_only_file_blocks_the_merge_before_it_starts() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"one\n"), ("b.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("a.md", "phone\n");
    phone.write("b.md", "phone\n");
    phone.sync();
    let file = pc.root.join("b.md");
    let mut permissions = fs::metadata(&file).expect("metadata").permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&file, permissions.clone()).expect("read only");
    let head = pc.git(&["rev-parse", "HEAD"]);

    let report = pc.merge();

    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    fs::set_permissions(&file, permissions).expect("writable");
    assert_eq!(report.blocked, [Device::path("b.md")]);
    assert_eq!(pc.git(&["rev-parse", "HEAD"]), head);
    assert_eq!(pc.text("a.md"), "one\n");
}

#[test]
fn a_file_that_git_stopped_tracking_and_ignores_leaves_the_commit() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("private.md", b"mine\n")]);
    let mut pc = sandbox.device("PC");
    pc.git(&["rm", "-q", "--cached", "private.md"]);
    pc.write(".gitignore", "private.md\n");

    let scan = pc.scan();

    let gone: Vec<(&str, bool)> = scan
        .deleted
        .iter()
        .map(|d| (d.path.as_str(), d.still_on_disk))
        .collect();
    assert_eq!(gone, [("private.md", true)]);
    pc.commit().expect("a commit");
    assert!(
        !pc.git(&["ls-tree", "--name-only", "HEAD"])
            .contains("private")
    );
    assert_eq!(pc.text("private.md"), "mine\n");
}

#[test]
fn history_reads_do_not_disturb_a_merge() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"one\n"), ("b.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    let first = Make::blob(&pc, "HEAD");
    let root = pc.root.clone();
    let done = std::sync::atomic::AtomicBool::new(false);
    std::thread::scope(|scope| {
        scope.spawn(|| {
            let reader = folium_lib::services::sync::SyncBackendType::open(&root).expect("open");
            while !done.load(std::sync::atomic::Ordering::SeqCst) {
                let bytes = reader.file_at(&first, &Device::path("a.md"));
                assert_eq!(bytes.expect("old version"), b"one\n");
            }
        });
        for i in 0..8 {
            let text = format!("phone {i}\n");
            phone.write("a.md", &text);
            phone.sync();
            pc.sync();
            assert_eq!(pc.text("a.md"), text);
        }
        done.store(true, std::sync::atomic::Ordering::SeqCst);
    });
}

#[test]
fn an_unreadable_journal_is_set_aside() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    fs::write(pc.root.join(".git/folium-checkout.json"), b"").expect("journal");

    let scan = pc.scan();

    assert!(scan.modified.is_empty(), "{scan:?}");
    assert!(!Make::journal_left(&pc));
    let kept = fs::read_dir(pc.root.join(".git"))
        .expect("git folder")
        .filter_map(Result::ok)
        .any(|e| {
            e.file_name()
                .to_string_lossy()
                .starts_with("folium-checkout.unreadable")
        });
    assert!(kept);
}

#[test]
fn a_journal_for_a_commit_the_branch_never_reached_writes_nothing() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"x\n")]);
    let mut pc = sandbox.device("PC");
    let new = Make::blob(&pc, "HEAD:a.md");
    pc.write("a.md", "old\n");
    let old = pc.git(&["hash-object", "-w", "a.md"]).trim().to_string();
    // Another history that holds the same text.
    let tree = Make::blob(&pc, "HEAD^{tree}");
    let side = pc.git(&["commit-tree", &tree, "-m", "side"]);
    pc.git(&["branch", "side", side.trim()]);
    Make::journal(&pc, "side", "a.md", Some(&old), Some(&new));

    let scan = pc.scan();

    assert_eq!(pc.text("a.md"), "old\n");
    assert_eq!(scan.modified, [Device::path("a.md")]);
    assert!(!Make::journal_left(&pc));
}

#[test]
fn a_journal_entry_that_a_later_commit_replaced_writes_nothing() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"v1\n")]);
    let mut pc = sandbox.device("PC");
    let v1 = Make::blob(&pc, "HEAD:a.md");
    for text in ["v2\n", "v3\n"] {
        pc.write("a.md", text);
        pc.commit();
    }
    let v2 = Make::blob(&pc, "HEAD~1:a.md");
    pc.write("a.md", "v1\n");
    Make::journal(&pc, "HEAD~1", "a.md", Some(&v1), Some(&v2));

    pc.scan();

    assert_eq!(pc.text("a.md"), "v1\n");
}

#[test]
fn a_file_edited_after_it_was_deleted_elsewhere_is_not_removed_by_a_retry() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("c.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let old = Make::blob(&pc, "HEAD:c.md");
    pc.git(&["rm", "-q", "c.md"]);
    pc.git(&["commit", "-qm", "removed"]);
    pc.write("c.md", "typed\n");
    Make::journal(&pc, "HEAD", "c.md", Some(&old), None);

    let scan = pc.scan();

    assert_eq!(pc.text("c.md"), "typed\n");
    assert_eq!(scan.added, [Device::path("c.md")]);
}

#[test]
fn a_journal_waits_while_another_branch_is_checked_out() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"one\n")]);
    let mut pc = sandbox.device("PC");
    let old = Make::blob(&pc, "HEAD:a.md");
    pc.git(&["branch", "other"]);
    pc.write("a.md", "two\n");
    pc.commit();
    let new = Make::blob(&pc, "HEAD:a.md");
    Make::journal(&pc, "HEAD", "a.md", Some(&old), Some(&new));
    pc.git(&["checkout", "-qf", "other"]);
    pc.scan();
    assert!(Make::journal_left(&pc));

    pc.git(&["checkout", "-q", "main"]);
    pc.write("a.md", "one\n");
    pc.scan();

    assert_eq!(pc.text("a.md"), "two\n");
}

#[test]
fn an_incoming_file_never_goes_through_a_folder_that_is_a_link() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("notes/new.md", "new\n");
    phone.sync();
    let outside = sandbox.path().join("outside");
    fs::create_dir_all(&outside).expect("outside");
    Make::link_folder(&pc.root.join("notes"), &outside);
    pc.backend.fetch().expect("fetch");

    let _ = pc.try_merge();

    assert!(!outside.join("new.md").exists());
}

#[test]
fn a_file_and_a_folder_of_one_name_from_two_sides_both_survive() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("thing/note.md", "in a folder\n");
    phone.sync();
    pc.write("thing", "a file\n");

    pc.sync();

    assert_eq!(pc.text("thing/note.md"), "in a folder\n");
    let texts: Vec<String> = pc.files("").iter().map(|f| pc.text(f)).collect();
    assert!(texts.contains(&"a file\n".to_string()), "{texts:?}");
}

#[cfg(windows)]
#[test]
fn edits_in_different_lines_of_a_waiting_file_are_merged_with_autocrlf() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("a.md", b"one\nmiddle\nend\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write("a.md", "phone\r\nmiddle\r\nend\r\n");
    phone.sync();
    pc.backend.fetch().expect("fetch");
    let held = Make::hold(pc.root.join("a.md"));
    pc.try_merge().expect("merge");
    drop(held);
    pc.write("a.md", "one\r\nmiddle\r\nmine\r\n");

    pc.scan();

    assert_eq!(pc.text("a.md"), "phone\r\nmiddle\r\nmine\r\n");
    assert_eq!(pc.files(""), ["a.md"]);
}

#[test]
fn a_layout_item_without_a_path_and_a_removed_key_are_merged_as_they_are() {
    let sandbox = Sandbox::new(false);
    let base = "{\"placed\":[{\"path\":\"a.md\",\"x\":1}],\"old\":1}\n";
    sandbox.seed(&[(".folium/graph.json", base.as_bytes())]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    phone.write(
        ".folium/graph.json",
        "{\"placed\":[{\"path\":\"a.md\",\"x\":1},{\"label\":\"kept\"}],\"old\":1}\n",
    );
    phone.sync();
    pc.write(
        ".folium/graph.json",
        "{\"placed\":[{\"path\":\"a.md\",\"x\":2}]}\n",
    );

    let report = pc.sync();

    assert!(report.conflicts.is_empty(), "{report:?}");
    let layout = pc.text(".folium/graph.json");
    assert!(layout.contains("kept"), "{layout}");
    assert!(!layout.contains("old"), "{layout}");
}

#[test]
fn a_branch_that_another_program_moved_is_not_moved_over() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    let started = Make::blob(&pc, "HEAD");
    pc.write("a.md", "by another program\n");
    pc.commit();
    let now = Make::blob(&pc, "HEAD");
    let repo = Repository::open(&pc.root).expect("repo");
    let id = |text: &str| git2::Oid::from_str(text).expect("id");

    let moved = BranchMove::advance(&repo, "main", Some(id(&started)), id(&started));

    assert_eq!(moved, Err(SyncError::RepoMoved));
    assert_eq!(Make::blob(&pc, "HEAD"), now);
}

#[test]
fn a_file_set_aside_for_a_check_is_never_committed() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    pc.write("notes/.folium-move-0a1b2c3d-b.md", "half way\n");
    pc.write(".folium-tmp-left.md", "half way\n");

    let scan = pc.scan();

    assert!(scan.added.is_empty(), "{scan:?}");
    assert_eq!(pc.commit(), None);
}
