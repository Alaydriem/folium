use std::fs;
use std::path::PathBuf;
use std::sync::Barrier;
use std::thread;

use common::structs::RepoPath;
use folium_lib::services::outside::{OutsideBoard, OutsidePlace};
use tempfile::TempDir;

#[cfg(windows)]
use super::soil_logger::SoilLogger;

struct Disk {
    dir: TempDir,
}

impl Disk {
    fn new() -> Self {
        Self {
            dir: tempfile::tempdir().unwrap(),
        }
    }

    fn board(&self) -> OutsideBoard {
        OutsideBoard::new(self.dir.path().join("data"))
    }

    fn folder(&self, path: &str) -> PathBuf {
        let folder = self.dir.path().join(path);
        fs::create_dir_all(&folder).unwrap();
        folder
    }
}

#[test]
fn two_files_below_one_top_folder_share_a_place() {
    let disk = Disk::new();
    let repo = disk.folder("soil-logger");
    disk.folder("soil-logger/.git");
    let probe = disk.folder("soil-logger/docs").join("probe.md");
    let readme = repo.join("README.md");
    let board = disk.board();

    let (first, probe_path) = board.place_of(&probe).unwrap();
    let (second, readme_path) = board.place_of(&readme).unwrap();

    assert_eq!(first, second);
    assert_eq!(probe_path, RepoPath::new("docs/probe.md").unwrap());
    assert_eq!(readme_path, RepoPath::new("README.md").unwrap());
    assert_eq!(board.top(&first).unwrap(), Some(repo));
}

#[test]
fn the_id_of_a_place_says_that_it_is_outside() {
    let disk = Disk::new();
    let file = disk.folder("seeds").join("list.md");

    let (id, _) = disk.board().place_of(&file).unwrap();

    assert!(id.starts_with("outside:"));
    assert!(OutsideBoard::is_outside(&id));
    assert!(!OutsideBoard::is_outside(
        "9c7f1f0e-1111-2222-3333-444455556666"
    ));
}

#[test]
fn a_new_board_still_knows_the_place() {
    let disk = Disk::new();
    let folder = disk.folder("seeds");
    let (id, _) = disk.board().place_of(&folder.join("list.md")).unwrap();

    let again = disk.board();

    assert_eq!(again.top(&id).unwrap(), Some(folder.clone()));
    assert_eq!(again.place_of(&folder.join("list.md")).unwrap().0, id);
}

#[test]
fn the_2001st_place_removes_the_one_used_longest_ago() {
    let disk = Disk::new();
    // A full list as it is kept, with folders that need not be there.
    let ids: Vec<String> = (0..2000).map(|n| format!("outside:bed{n}")).collect();
    let places: Vec<OutsidePlace> = ids
        .iter()
        .map(|id| OutsidePlace {
            id: id.clone(),
            top: disk.dir.path().join(id.replace(':', "-")),
        })
        .collect();
    let list = serde_json::to_vec(&places).unwrap();
    fs::write(disk.folder("data").join("outside.json"), list).unwrap();
    let board = disk.board();
    // A use of the oldest one, so the second is now the one used longest ago.
    board.top(&ids[0]).unwrap();

    let file = disk.folder("seeds").join("list.md");
    let (last, _) = board.place_of(&file).unwrap();

    let known = |id: &str| board.top(id).unwrap().is_some();
    assert!(!known(&ids[1]));
    assert!(known(&ids[0]));
    assert!(known(&ids[2]));
    assert!(known(&last));
}

#[test]
fn two_calls_at_the_same_moment_give_one_place() {
    let disk = Disk::new();
    let folder = disk.folder("seeds");
    let board = disk.board();
    let start = Barrier::new(2);
    let place = |name: &str| {
        start.wait();
        board.place_of(&folder.join(name)).unwrap().0
    };

    let (first, second) = thread::scope(|scope| {
        let other = scope.spawn(|| place("list.md"));
        (place("plan.md"), other.join().unwrap())
    });

    assert_eq!(first, second);
}

// A folder that is stored by the same text is taken with no look at the disk for the others.
#[cfg(windows)]
#[test]
fn a_stored_text_that_is_equal_wins_over_another_way_to_the_folder() {
    let disk = Disk::new();
    let folder = disk.folder("seeds");
    let door = disk.dir.path().join("door");
    SoilLogger::junction(&door, &folder);
    let places = [
        OutsidePlace {
            id: "outside:door".to_string(),
            top: door.clone(),
        },
        OutsidePlace {
            id: "outside:seeds".to_string(),
            top: folder.clone(),
        },
    ];
    let list = serde_json::to_vec(&places).unwrap();
    fs::write(disk.folder("data").join("outside.json"), list).unwrap();

    let placed = disk.board().place_of(&folder.join("list.md"));

    fs::remove_dir(&door).unwrap();
    assert_eq!(placed.unwrap().0, "outside:seeds");
}

#[test]
fn a_damaged_list_does_not_stop_the_next_file() {
    let disk = Disk::new();
    let data = disk.folder("data");
    fs::write(data.join("outside.json"), "{not json").unwrap();
    let file = disk.folder("seeds").join("list.md");
    let board = disk.board();

    let (id, _) = board.place_of(&file).unwrap();

    assert!(board.top(&id).unwrap().is_some());
}

#[cfg(windows)]
#[test]
fn a_file_behind_a_junction_that_leads_out_takes_the_top_of_the_real_file() {
    let disk = Disk::new();
    let written = disk.folder("soil-logger/docs");
    disk.folder("soil-logger/.git");
    let real = disk.folder("seed-repo");
    disk.folder("seed-repo/.git");
    let notes = disk.folder("seed-repo/notes");
    fs::write(notes.join("list.md"), "seeds\n").unwrap();
    let link = written.join("seeds");
    SoilLogger::junction(&link, &notes);
    let board = disk.board();

    let placed = board.place_of(&link.join("list.md"));

    fs::remove_dir(&link).unwrap();
    let (id, path) = placed.unwrap();
    assert_eq!(path, RepoPath::new("notes/list.md").unwrap());
    let top = board.top(&id).unwrap().unwrap();
    assert!(!top.to_string_lossy().starts_with(r"\\?\"));
    assert_eq!(
        fs::canonicalize(top).unwrap(),
        fs::canonicalize(real).unwrap()
    );
}
