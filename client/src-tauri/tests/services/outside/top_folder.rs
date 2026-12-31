use std::fs;
use std::path::{Path, PathBuf};

use folium_lib::services::outside::TopFolder;
use tempfile::TempDir;

struct Disk {
    dir: TempDir,
}

impl Disk {
    fn new() -> Self {
        Self {
            dir: tempfile::tempdir().unwrap(),
        }
    }

    fn folder(&self, path: &str) -> PathBuf {
        let folder = self.dir.path().join(path);
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    fn top(file: &Path, home: &Path) -> PathBuf {
        TopFolder::of(file, Some(home)).unwrap()
    }
}

#[test]
fn a_file_in_a_git_repo_has_the_repo_as_its_top() {
    let disk = Disk::new();
    let home = disk.folder("home");
    let repo = disk.folder("home/soil-logger");
    disk.folder("home/soil-logger/.git");
    let file = disk.folder("home/soil-logger/docs/api").join("probe.md");

    assert_eq!(Disk::top(&file, &home), repo);
}

// A worktree and a submodule have a file of this name, not a folder.
#[test]
fn a_git_file_marks_the_top_too() {
    let disk = Disk::new();
    let home = disk.folder("home");
    let repo = disk.folder("work/soil-logger");
    fs::write(repo.join(".git"), "gitdir: elsewhere").unwrap();
    let file = disk.folder("work/soil-logger/docs/api").join("probe.md");

    assert_eq!(Disk::top(&file, &home), repo);
}

#[test]
fn a_file_with_no_git_repo_has_its_own_folder_as_its_top() {
    let disk = Disk::new();
    let home = disk.folder("home");
    let folder = disk.folder("home/downloads/seeds");

    assert_eq!(Disk::top(&folder.join("list.md"), &home), folder);
}

#[test]
fn a_git_folder_in_the_home_folder_counts_as_none() {
    let disk = Disk::new();
    let home = disk.folder("home");
    disk.folder("home/.git");
    let folder = disk.folder("home/downloads/seeds");

    assert_eq!(Disk::top(&folder.join("list.md"), &home), folder);
}

#[test]
fn a_git_folder_above_the_home_folder_counts_as_none() {
    let disk = Disk::new();
    let home = disk.folder("users/sam");
    disk.folder("users/.git");
    let folder = disk.folder("users/sam/downloads");

    assert_eq!(Disk::top(&folder.join("list.md"), &home), folder);
}

#[test]
fn a_path_that_is_not_full_has_no_top() {
    assert_eq!(TopFolder::of(Path::new("docs/probe.md"), None), None);
}

#[test]
fn the_deepest_dot_folder_between_the_repo_and_the_file_is_the_top() {
    let disk = Disk::new();
    let home = disk.folder("home");
    disk.folder("home/soil-logger/.git");
    let claude = disk.folder("home/soil-logger/.claude");
    let cache = disk.folder("home/soil-logger/.claude/.cache");

    let file = disk
        .folder("home/soil-logger/.claude/plans")
        .join("water.md");
    assert_eq!(Disk::top(&file, &home), claude);
    assert_eq!(Disk::top(&claude.join("water.md"), &home), claude);
    assert_eq!(Disk::top(&cache.join("water.md"), &home), cache);
}

#[test]
fn the_attachments_and_the_git_folder_do_not_move_the_top() {
    let disk = Disk::new();
    let home = disk.folder("home");
    let repo = disk.folder("home/soil-logger");
    disk.folder("home/soil-logger/.git");

    for folder in [
        "home/soil-logger/docs/.attachments/water",
        "home/soil-logger/.git/notes",
        "home/soil-logger/.git/.notes",
    ] {
        let file = disk.folder(folder).join("water.md");
        assert_eq!(Disk::top(&file, &home), repo, "{folder}");
    }
}

#[test]
fn a_dot_folder_does_not_make_the_home_folder_reachable() {
    let disk = Disk::new();
    let home = disk.folder("home");
    disk.folder("home/.git");
    let folder = disk.folder("home/.claude/plans");

    assert_eq!(Disk::top(&folder.join("water.md"), &home), folder);
}
