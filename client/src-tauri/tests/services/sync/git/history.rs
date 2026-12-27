use common::errors::SyncError;
use common::structs::FileChange;
use common::traits::SyncBackend;

use super::device::Device;
use super::sandbox::Sandbox;

#[test]
fn history_lists_versions_and_gives_their_bytes() {
    let sandbox = Sandbox::new(true);
    sandbox.seed(&[("a.md", b"first\n")]);
    let mut pc = sandbox.device("PC");
    pc.write("a.md", "second\r\n");
    pc.write("b.md", "new\r\n");
    pc.commit();

    let history = pc.backend.history(10).expect("history");

    assert_eq!(history.len(), 2);
    assert_eq!(history[0].device.as_deref(), Some("PC"));
    assert_eq!(history[0].message, "Update 2 files from PC");
    assert!(history[0].at_ms > 1_000_000_000_000);
    let changes: Vec<(&str, FileChange)> = history[0]
        .files
        .iter()
        .map(|f| (f.path.as_str(), f.change))
        .collect();
    assert_eq!(
        changes,
        [("a.md", FileChange::Modified), ("b.md", FileChange::Added)]
    );
    assert_eq!(history[1].device, None);
    assert_eq!(pc.backend.history(1).expect("history").len(), 1);

    let old = pc.backend.file_at(&history[1].id, &Device::path("a.md"));
    assert_eq!(old.expect("old version"), b"first\r\n");
    assert_eq!(
        pc.backend.file_at(&history[1].id, &Device::path("b.md")),
        Err(SyncError::NotFound)
    );
}

#[test]
fn history_names_the_old_path_of_a_renamed_file() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("old.md", b"text that moves\n")]);
    let mut pc = sandbox.device("PC");
    std::fs::rename(pc.root.join("old.md"), pc.root.join("new.md")).expect("rename");
    pc.commit();

    let file = pc
        .backend
        .history(1)
        .expect("history")
        .remove(0)
        .files
        .remove(0);

    assert_eq!(file.change, FileChange::Renamed);
    assert_eq!(
        (file.path.as_str(), file.from.as_deref()),
        ("new.md", Some("old.md"))
    );
}
