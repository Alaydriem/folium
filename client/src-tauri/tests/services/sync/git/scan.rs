use std::io::Write;
use std::path::Path;

use rayon::prelude::*;

use common::structs::sync::backend::{DeletedFile, SkipReason};
use common::traits::SyncBackend;

use super::device::Device;
use super::sandbox::Sandbox;

struct Many;

impl Many {
    fn notes(count: usize) -> Vec<(String, String)> {
        (0..count)
            .map(|i| (format!("bulk/note {i:04}.md"), format!("note number {i}\n")))
            .collect()
    }

    fn seed(sandbox: &Sandbox, count: usize) {
        let notes = Self::notes(count);
        let files: Vec<(&str, &[u8])> = notes
            .iter()
            .map(|(p, t)| (p.as_str(), t.as_bytes()))
            .collect();
        sandbox.seed(&files);
    }

    // Thousands of notes committed in a clone of the empty remote. The git program would take
    // a minute: the files are written in parallel, and their objects go into one pack.
    fn committed(pc: &mut Device<'_>, count: usize) {
        std::fs::create_dir_all(pc.root.join("bulk")).expect("folder");
        let notes = Self::notes(count);
        notes.par_iter().for_each(|(path, text)| {
            std::fs::write(pc.root.join(path), text).expect("note");
            // Windows checks a new file at its first read; here that happens in parallel.
            std::fs::read(pc.root.join(path)).expect("note");
        });

        let repo = git2::Repository::open(&pc.root).expect("repo");
        let odb = repo.odb().expect("objects");
        let memory = odb.add_new_mempack_backend(1000).expect("memory");
        let mut index = repo.index().expect("index");
        for (path, _) in &notes {
            index.add_path(Path::new(path)).expect("add");
        }
        index.write().expect("index");
        let tree = repo
            .find_tree(index.write_tree().expect("tree"))
            .expect("tree");
        let who = repo.signature().expect("signature");
        repo.commit(Some("HEAD"), &who, &who, "seed", &tree, &[])
            .expect("commit");
        let mut pack = git2::Buf::new();
        memory.dump(&repo, &mut pack).expect("pack");
        let mut writer = odb.packwriter().expect("writer");
        writer.write_all(&pack).expect("write");
        writer.commit().expect("pack");
        pc.reopen();
    }
}

#[test]
fn deletions_are_counted_out_and_in() {
    let sandbox = Sandbox::new(true);
    Many::seed(&sandbox, 50);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    for (path, _) in Many::notes(25) {
        pc.remove(&path);
    }

    let scan = pc.scan();
    assert_eq!(scan.tracked, 50);
    assert_eq!(scan.deleted.len(), 25);
    assert!(scan.deleted.iter().all(|d| !d.still_on_disk));
    assert!(scan.renamed.is_empty());

    pc.sync();
    phone.backend.fetch().expect("fetch");
    let incoming = phone.backend.incoming().expect("incoming");
    assert_eq!(incoming.tracked, 50);
    assert_eq!(incoming.deleted.len(), 25);
    assert_eq!(incoming.commits, 1);
}

#[test]
fn a_renamed_folder_of_forty_files_is_not_a_deletion() {
    let sandbox = Sandbox::new(true);
    Many::seed(&sandbox, 40);
    let mut pc = sandbox.device("PC");
    let mut phone = sandbox.device("Phone");
    std::fs::rename(pc.root.join("bulk"), pc.root.join("moved")).expect("rename");

    let scan = pc.scan();
    assert_eq!(scan.renamed.len(), 40);
    assert!(scan.deleted.is_empty() && scan.added.is_empty(), "{scan:?}");

    pc.sync();
    phone.backend.fetch().expect("fetch");
    let incoming = phone.backend.incoming().expect("incoming");
    assert_eq!(incoming.renamed.len(), 40);
    assert!(incoming.deleted.is_empty());
    phone.sync();
    assert!(!phone.exists("bulk"));
    assert_eq!(phone.files("moved").len(), 40);
    assert_eq!(phone.status(), "");
}

#[test]
fn a_deleted_file_that_is_still_in_an_ignored_folder_is_marked() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("note.md", b"text\n"), (".gitignore", b"archive/\n")]);
    let mut pc = sandbox.device("PC");
    pc.write("archive/note.md", "text\n");
    pc.remove("note.md");

    assert_eq!(
        pc.scan().deleted,
        [DeletedFile {
            path: Device::path("note.md"),
            still_on_disk: true
        }]
    );
}

#[test]
fn ignored_files_are_not_scanned_or_committed() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[(".gitignore", b"private/\n")]);
    let mut pc = sandbox.device("PC");
    pc.write("private/secret.md", "secret\n");
    pc.write("open.md", "open\n");

    assert_eq!(pc.scan().added, [Device::path("open.md")]);
    pc.commit();
    assert_eq!(pc.git(&["ls-files"]), ".gitignore\nopen.md\n");
}

#[test]
fn a_commit_holds_only_what_the_last_scan_saw() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n"), ("b.md", b"b\n")]);
    let mut pc = sandbox.device("PC");
    pc.write("a.md", "changed\n");
    pc.scan();
    // Deleted after the safety check could look at it.
    pc.remove("b.md");

    pc.backend.commit("Update", "PC", &[]).expect("commit");

    assert_eq!(pc.git(&["ls-files"]), "a.md\nb.md\n");
    assert_eq!(pc.scan().deleted.len(), 1);
}

#[test]
fn a_file_with_a_git_filter_is_left_alone() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[(".gitattributes", b"*.bin filter=lfs -text\n")]);
    let mut pc = sandbox.device("PC");
    pc.write("large.bin", b"the real content, not a pointer");

    let scan = pc.scan();

    assert!(scan.added.is_empty());
    assert_eq!(scan.skipped.len(), 1);
    assert_eq!(scan.skipped[0].reason, SkipReason::Filtered);
    assert_eq!(pc.commit(), None);
    assert_eq!(pc.text("large.bin"), "the real content, not a pointer");
}

#[test]
fn a_folder_with_its_own_git_repo_is_left_alone() {
    let sandbox = Sandbox::new(false);
    sandbox.seed(&[("a.md", b"a\n")]);
    let mut pc = sandbox.device("PC");
    pc.write("inner/x.md", "x\n");
    sandbox.git(&pc.root.join("inner"), &["init", "-q"]);

    let scan = pc.scan();

    assert_eq!(scan.skipped[0].reason, SkipReason::NestedRepo);
    assert_eq!(pc.commit(), None);
}

// The engine scans every 30 seconds.
#[test]
fn a_scan_of_seven_thousand_files_is_fast() {
    let sandbox = Sandbox::new(true);
    let mut pc = sandbox.device("PC");
    Many::committed(&mut pc, 7000);
    let first = std::time::Instant::now();
    pc.scan();
    let first = first.elapsed();
    let again = std::time::Instant::now();
    let scan = pc.scan();
    let again = again.elapsed();
    let report = format!("scan of 7000 files: first {first:?}, again {again:?}\n");
    println!("{report}");
    if let Ok(out) = std::env::var("FOLIUM_SCAN_REPORT") {
        std::fs::write(out, report).expect("report");
    }

    assert_eq!(scan.tracked, 7000);
    assert!(scan.modified.is_empty());
    assert!(again.as_secs() < 5, "{again:?}");
}
