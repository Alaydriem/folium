#[cfg(windows)]
use common::structs::sync::backend::Credentials;
#[cfg(windows)]
use common::traits::SyncBackend;
#[cfg(windows)]
use folium_lib::services::sync::SyncBackendType;

use super::sandbox::Sandbox;

#[test]
fn case_and_accent_variants_both_survive() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("start.md", b"start\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    // The second name of each pair: another letter case, and the accent as its own character.
    phone.write("note.md", "phone lower\n");
    phone.write("Sa\u{301}rien.md", "phone decomposed\n");
    phone.sync();
    pc.write("Note.md", "pc upper\n");
    pc.write("S\u{e1}rien.md", "pc composed\n");
    pc.sync();

    let mut texts: Vec<String> = pc.files("").iter().map(|f| pc.text(f)).collect();
    texts.sort();
    assert_eq!(
        texts,
        [
            "pc composed\n",
            "pc upper\n",
            "phone decomposed\n",
            "phone lower\n",
            "start\n"
        ]
    );
    assert_eq!(pc.text("Note.md"), "pc upper\n");
    let scan = pc.scan();
    assert!(scan.modified.is_empty() && scan.added.is_empty() && scan.deleted.is_empty());
}

#[test]
fn paths_longer_than_260_characters_sync() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("start.md", b"start\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    let folder = "a long folder name that goes on and on and on";
    let path = format!("{}note.md", format!("{folder}/").repeat(7));
    assert!(path.len() > 260);
    phone.write(&path, "deep\n");
    phone.sync();
    pc.sync();

    assert_eq!(pc.text(&path).trim_end(), "deep");
    assert_eq!(pc.status(), "");
    pc.write(&path, "deeper\n");
    pc.sync();
    phone.sync();
    assert_eq!(phone.text(&path).trim_end(), "deeper");
}

#[test]
fn accented_and_bracketed_names_round_trip() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("start.md", b"start\n")]);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    let names = ["S\u{e1}rien [draft] (1).md", "a \u{b7} b @ c.md", "[x].md"];
    for name in names {
        phone.write(name, name);
    }
    phone.sync();
    pc.sync();

    for name in names {
        assert_eq!(pc.text(name), name);
    }
    assert_eq!(pc.status(), "");
}

// A name that Windows cannot hold comes from a device that can.
#[cfg(windows)]
#[test]
fn a_name_this_system_cannot_hold_is_not_written_and_not_deleted() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("start.md", b"start\n")]);
    let mut pc = sandbox.device("PC");
    let other = sandbox.device("Phone");
    // The git program refuses such a name on Windows, so the tree is built by hand.
    let repo = git2::Repository::open(&other.root).expect("repo");
    let head = repo.head().and_then(|h| h.peel_to_commit()).expect("head");
    let tree = head.tree().expect("tree");
    let blob = tree.get_name("start.md").expect("entry").id();
    let mut builder = repo.treebuilder(Some(&tree)).expect("builder");
    builder.insert("a: b.md", blob, 0o100644).expect("insert");
    let tree = repo
        .find_tree(builder.write().expect("write"))
        .expect("tree");
    let who = repo.signature().expect("signature");
    repo.commit(Some("HEAD"), &who, &who, "odd name", &tree, &[&head])
        .expect("commit");
    other.git(&["push", "-q"]);

    let report = pc.sync();

    assert_eq!(report.skipped.len(), 1);
    assert!(pc.scan().deleted.is_empty());
    assert_eq!(pc.commit(), None);
    assert!(!pc.exists("a"));
}

// Two names that differ only in case can come in one clone, and Windows holds only one file.
#[cfg(windows)]
#[test]
fn a_clone_with_two_names_for_one_file_never_commits_one_over_the_other() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("start.md", b"start\n")]);
    let other = sandbox.device("Phone");
    let repo = git2::Repository::open(&other.root).expect("repo");
    let head = repo.head().and_then(|h| h.peel_to_commit()).expect("head");
    let mut builder = repo
        .treebuilder(Some(&head.tree().expect("tree")))
        .expect("builder");
    for (name, text) in [("Note.md", "upper\n"), ("note.md", "lower\n")] {
        let blob = repo.blob(text.as_bytes()).expect("blob");
        builder.insert(name, blob, 0o100644).expect("insert");
    }
    let tree = repo
        .find_tree(builder.write().expect("write"))
        .expect("tree");
    let who = repo.signature().expect("signature");
    repo.commit(Some("HEAD"), &who, &who, "both", &tree, &[&head])
        .expect("commit");
    other.git(&["push", "-q"]);

    let mut pc = sandbox.device("PC");
    let scan = pc.scan();

    assert_eq!(scan.skipped.len(), 2, "{scan:?}");
    assert!(scan.modified.is_empty() && scan.deleted.is_empty());
    assert_eq!(pc.commit(), None);
    // A commit of another file keeps both.
    pc.write("start.md", "changed\n");
    pc.commit().expect("a commit");
    let kept = pc.git(&["ls-tree", "--name-only", "HEAD"]);
    assert_eq!(kept, "Note.md\nnote.md\nstart.md\n");
}

// A backslash is a plain character of a name on another system. Here it would lead out of the
// folder.
#[cfg(windows)]
#[test]
fn a_clone_that_is_taken_back_removes_nothing_outside_its_folder() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("start.md", b"start\n")]);
    let other = sandbox.device("Phone");
    let repo = git2::Repository::open(&other.root).expect("repo");
    let head = repo.head().and_then(|h| h.peel_to_commit()).expect("head");
    let tree = head.tree().expect("tree");
    let blob = tree.get_name("start.md").expect("entry").id();
    let mut builder = repo.treebuilder(Some(&tree)).expect("builder");
    builder
        .insert("..\\victim.md", blob, 0o100644)
        .expect("insert");
    let tree = repo
        .find_tree(builder.write().expect("write"))
        .expect("tree");
    let who = repo.signature().expect("signature");
    repo.commit(Some("HEAD"), &who, &who, "odd name", &tree, &[&head])
        .expect("commit");
    other.git(&["push", "-q"]);
    let root = sandbox.path().join("cloned");
    let victim = sandbox.path().join("victim.md");
    std::fs::write(&victim, "mine").expect("write");
    SyncBackendType::clone_to(&sandbox.remote_url(), &root, Credentials::default()).expect("clone");

    SyncBackendType::take_back_clone(&root, false).expect("take back");

    assert_eq!(
        std::fs::read_to_string(&victim).expect("still there"),
        "mine"
    );
    assert!(!root.exists());
}
