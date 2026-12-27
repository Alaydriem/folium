use std::path::Path;

use common::structs::RepoPath;
use common::traits::SyncBackend;
use folium_lib::services::sync::SyncBackendType;
use walkdir::WalkDir;

use super::sandbox::Sandbox;

struct GitFolder;

impl GitFolder {
    // Every file under .git with its bytes.
    fn contents(root: &Path) -> Vec<(String, Vec<u8>)> {
        WalkDir::new(root.join(".git"))
            .sort_by_file_name()
            .into_iter()
            .map(|e| e.expect("entry"))
            .filter(|e| e.file_type().is_file())
            .map(|e| {
                (
                    e.path().to_string_lossy().into_owned(),
                    std::fs::read(e.path()).expect("read"),
                )
            })
            .collect()
    }
}

// A repo with sync off is only looked at.
#[test]
fn opening_and_reading_a_repo_writes_nothing_in_git() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[
        ("a.md", b"a\n"),
        ("b.md", b"b\n"),
        (".gitignore", b"docs/\n"),
    ]);
    let root = sandbox.path().join("plain");
    sandbox.git(
        sandbox.path(),
        &["clone", "-q", &sandbox.remote_url(), "plain"],
    );
    sandbox.git(&root, &["rm", "-q", "a.md"]);
    sandbox.git(&root, &["commit", "-qm", "removed"]);
    std::fs::create_dir_all(root.join("docs")).expect("docs");
    std::fs::write(root.join("docs/plan.md"), "plan\n").expect("hidden");
    // Same name as the deleted file, other content: looked at, and not stored.
    std::fs::write(root.join("docs/a.md"), "not the same\n").expect("other");
    let before = GitFolder::contents(&root);

    let backend = SyncBackendType::open(&root).expect("open");
    backend.lock_state().expect("state");
    backend.history(10).expect("history");
    let path = RepoPath::new("b.md").expect("path");
    backend.file_history(&path, None).expect("file history");
    assert_eq!(backend.hidden().expect("hidden").len(), 1);
    assert_eq!(backend.outgoing().expect("outgoing").deleted.len(), 1);
    backend.incoming().expect("incoming");

    assert!(
        before == GitFolder::contents(&root),
        "a file in .git changed"
    );
}

// libgit2 stops at 260 characters on Windows unless it is told otherwise.
#[test]
fn hidden_notes_with_long_paths_are_listed_before_any_write() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[(".gitignore", b"docs/\n")]);
    let root = sandbox.path().join("plain");
    sandbox.git(
        sandbox.path(),
        &["clone", "-q", &sandbox.remote_url(), "plain"],
    );
    let folder = format!(
        "docs/{}",
        "a long folder name that goes on and on/".repeat(8)
    );
    std::fs::create_dir_all(root.join(&folder)).expect("folders");
    std::fs::write(root.join(&folder).join("deep.md"), "deep\n").expect("note");

    let backend = SyncBackendType::open(&root).expect("open");

    assert_eq!(backend.hidden().expect("hidden").len(), 1);
    assert!(!root.join(".git/folium-app.config").exists());
}
