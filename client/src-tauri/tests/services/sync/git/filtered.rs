use common::errors::SyncError;
use common::traits::SyncBackend;

use super::device::Device;
use super::sandbox::Sandbox;

struct Lfs;

impl Lfs {
    fn seed(sandbox: &Sandbox) {
        sandbox.seed(&[
            (".gitattributes", b"*.bin filter=lfs -text\n"),
            ("big.bin", b"pointer one\n"),
            ("note.md", b"one\n"),
        ]);
    }
}

#[test]
fn an_incoming_change_to_a_filtered_file_is_refused_before_anything_changes() {
    for change in ["edit", "delete", "add"] {
        let sandbox = Sandbox::new(false);
        Lfs::seed(&sandbox);
        let mut pc = sandbox.device("PC");
        let other = sandbox.device("Phone");
        // The file as LFS leaves it on disk, not as git stores it.
        pc.write("big.bin", "the real content\n");
        let path = match change {
            "edit" => {
                other.write("big.bin", "pointer two\n");
                "big.bin"
            }
            "delete" => {
                other.remove("big.bin");
                "big.bin"
            }
            _ => {
                other.write("new.bin", "pointer new\n");
                "new.bin"
            }
        };
        other.write("note.md", "theirs\n");
        other.git(&["add", "-A"]);
        other.git(&["commit", "-qm", "theirs"]);
        other.git(&["push", "-q"]);
        pc.commit();
        pc.backend.fetch().expect("fetch");
        let head = pc.git(&["rev-parse", "HEAD"]);
        let index = pc.git(&["ls-files", "-s"]);

        let refused = pc.try_merge();

        assert_eq!(
            refused,
            Err(SyncError::FilteredFiles {
                paths: vec![Device::path(path)]
            }),
            "{change}"
        );
        assert_eq!(pc.git(&["rev-parse", "HEAD"]), head);
        assert_eq!(pc.git(&["ls-files", "-s"]), index);
        assert_eq!(pc.text("note.md"), "one\n");
        assert_eq!(pc.text("big.bin"), "the real content\n");
        assert!(!pc.exists(".git/folium-checkout.json"));
    }
}

#[test]
fn a_repo_with_filtered_files_still_takes_other_changes() {
    let sandbox = Sandbox::new(false);
    Lfs::seed(&sandbox);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    pc.write("big.bin", "the real content\n");
    phone.write("note.md", "theirs\n");
    phone.sync();

    let report = pc.sync();

    assert!(report.commit.is_some());
    assert_eq!(pc.text("note.md"), "theirs\n");
    assert_eq!(pc.text("big.bin"), "the real content\n");
}
