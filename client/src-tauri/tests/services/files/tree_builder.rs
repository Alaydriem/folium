use std::time::Instant;

use common::structs::{EntryKind, RepoPath, TreeEntry};

use super::fixture::Fixture;

#[tokio::test]
async fn folders_come_first_and_hidden_things_are_not_listed() {
    let fixture = Fixture::new();
    for path in [
        "zeta.md",
        "Alpha.md",
        "page.html",
        "Books/b.md",
        "Books/Draft/c.md",
        "Books/map.png",
        "Books/.attachments/hidden.png",
        ".obsidian/settings.json",
        ".gitignore",
    ] {
        fixture.write(path, b"x");
    }

    let tree = fixture.files.tree(Fixture::REPO).await.unwrap();

    let rows: Vec<(&str, EntryKind, u32)> = tree
        .iter()
        .map(|entry| (entry.path.as_str(), entry.kind, entry.note_count))
        .collect();
    assert_eq!(
        rows,
        [
            ("Books", EntryKind::Folder, 2),
            ("Books/Draft", EntryKind::Folder, 1),
            ("Books/Draft/c.md", EntryKind::Note, 0),
            ("Books/b.md", EntryKind::Note, 0),
            ("Books/map.png", EntryKind::Image, 0),
            ("Alpha.md", EntryKind::Note, 0),
            ("page.html", EntryKind::Artifact, 0),
            ("zeta.md", EntryKind::Note, 0),
        ]
    );
    assert!(tree.iter().all(|entry| !entry.ignored));
}

#[tokio::test]
async fn files_that_git_ignores_are_marked() {
    let fixture = Fixture::new();
    git2::Repository::init(&fixture.root).unwrap();
    fixture.write(".gitignore", b"Drafts/\n*.tmp.md\n");
    fixture.write("Drafts/a.md", b"x");
    fixture.write("b.tmp.md", b"x");
    fixture.write("c.md", b"x");

    let tree = fixture.files.tree(Fixture::REPO).await.unwrap();

    let ignored: Vec<&str> = tree
        .iter()
        .filter(|entry| entry.ignored)
        .map(|entry: &TreeEntry| entry.path.as_str())
        .collect();
    assert_eq!(ignored, ["Drafts", "Drafts/a.md", "b.tmp.md"]);
}

#[tokio::test]
async fn a_tree_of_5000_files_is_quick() {
    let fixture = Fixture::new();
    git2::Repository::init(&fixture.root).unwrap();
    for folder in 0..100 {
        for note in 0..50 {
            fixture.write(&format!("Folder {folder}/Note {note}.md"), b"x");
        }
    }

    let start = Instant::now();
    let tree = fixture.files.tree(Fixture::REPO).await.unwrap();
    let taken = start.elapsed();

    println!("tree of 5000 files: {} ms", taken.as_millis());
    assert_eq!(tree.len(), 5100);
    // The limit is for a release build. A debug build runs beside many other tests.
    let limit = if cfg!(debug_assertions) { 2000 } else { 300 };
    assert!(taken.as_millis() < limit, "{taken:?}");
}

#[cfg(windows)]
#[tokio::test]
async fn a_folder_that_cannot_be_read_shows_as_empty() {
    use std::os::windows::fs::OpenOptionsExt;

    let fixture = Fixture::new();
    fixture.write("Locked/a.md", b"a");
    fixture.write("b.md", b"b");
    // Flag 0x02000000 opens a folder. No share mode stops every other reader.
    let held = std::fs::File::options()
        .read(true)
        .share_mode(0)
        .custom_flags(0x0200_0000)
        .open(fixture.on_disk("Locked"))
        .unwrap();

    let tree = fixture.files.tree(Fixture::REPO).await;
    drop(held);

    let paths: Vec<String> = tree.unwrap().into_iter().map(|row| row.path).collect();
    assert_eq!(paths, ["Locked", "b.md"]);
}

#[tokio::test]
async fn the_count_of_notes_is_that_of_the_tree() {
    let fixture = Fixture::new();
    for path in [
        "a.md",
        "B.MARKDOWN",
        "page.html",
        "Books/b.md",
        "Books/Draft/c.md",
        "Books/.attachments/hidden.md",
        ".obsidian/x.md",
    ] {
        fixture.write(path, b"x");
    }

    let tree = fixture.files.tree(Fixture::REPO).await.unwrap();
    let listed = tree
        .iter()
        .filter(|entry| entry.kind == EntryKind::Note)
        .count();

    let counted = fixture
        .files
        .count_notes(Fixture::REPO, None)
        .await
        .unwrap();
    for (folder, notes) in [
        ("Books", 2),
        ("Books/Draft", 1),
        ("None", 0),
        (".obsidian", 0),
    ] {
        let folder = RepoPath::new(folder).unwrap();
        let found = fixture.files.count_notes(Fixture::REPO, Some(folder)).await;
        assert_eq!(found.unwrap(), notes);
    }

    assert_eq!(counted, 4);
    assert_eq!(listed, 4);
}
