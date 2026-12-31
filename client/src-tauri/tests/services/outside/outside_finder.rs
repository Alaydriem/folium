use std::fs;
use std::path::{Path, PathBuf};

use common::response::{LinkPlace, OpenedFile};
use common::structs::{EntryKind, Repo, RepoSettings};
use folium_lib::host::{FileDoor, FileRequest};
use folium_lib::services::outside::{OutsideBoard, OutsideFinder};

use super::soil_logger::SoilLogger;
use crate::services::files::fixture::Fixture;

// The notebook of the fixture, with a note, and files that the system hands over.
struct Finder {
    fixture: Fixture,
    finder: OutsideFinder,
}

impl Finder {
    const NOTE: &'static str = "Beds/Tomatoes.md";

    fn new() -> Self {
        let fixture = Fixture::new();
        fixture.write(Self::NOTE, b"# Tomatoes\n");
        let finder = OutsideFinder::new(fixture.repos.clone());
        Self { fixture, finder }
    }

    async fn place(&self, file: &Path) -> LinkPlace {
        match self.finder.find(file).await.unwrap() {
            OpenedFile::Found { place } => place,
            gone => panic!("{gone:?}"),
        }
    }

    // A second notebook, written into the list as the app keeps it.
    fn add_notebook(&self, id: &str, root: &Path) {
        let list = self.fixture.data.join("repos.json");
        let mut repos: Vec<Repo> = serde_json::from_slice(&fs::read(&list).unwrap()).unwrap();
        repos.push(Repo {
            id: id.to_string(),
            name: id.to_string(),
            root: root.to_string_lossy().into_owned(),
            missing: false,
            settings: RepoSettings::default(),
        });
        fs::write(list, serde_json::to_vec(&repos).unwrap()).unwrap();
    }

    fn assert_note(&self, place: &LinkPlace) {
        assert_eq!(place.repo_id, Fixture::REPO);
        assert_eq!(place.path, Self::NOTE);
        assert_eq!(place.kind, EntryKind::Note);
        assert!(place.modified_ms > 0);
    }
}

#[tokio::test]
async fn a_file_in_a_notebook_is_the_note_of_the_notebook() {
    let found = Finder::new();

    let place = found.place(&found.fixture.on_disk(Finder::NOTE)).await;

    found.assert_note(&place);
}

#[cfg(windows)]
#[tokio::test]
async fn a_junction_into_a_notebook_gives_the_note_of_the_notebook() {
    let found = Finder::new();
    let door = found.fixture.dir.path().join("door");
    SoilLogger::junction(&door, &found.fixture.root);

    let place = found.place(&door.join("Beds").join("Tomatoes.md")).await;

    found.assert_note(&place);
    fs::remove_dir(door).unwrap();
}

// The disks of Windows and macOS do not tell one case from another.
#[cfg(any(windows, target_os = "macos"))]
#[tokio::test]
async fn another_letter_case_gives_the_note_with_the_names_of_the_disk() {
    let found = Finder::new();
    let file = found.fixture.dir.path().join("repo/beds/TOMATOES.MD");

    let place = found.place(&file).await;

    found.assert_note(&place);
}

#[tokio::test]
async fn of_two_notebooks_inside_each_other_the_deeper_one_counts() {
    let found = Finder::new();
    found.add_notebook("inner", &found.fixture.root.join("Beds"));

    let place = found.place(&found.fixture.on_disk(Finder::NOTE)).await;

    assert_eq!(place.repo_id, "inner");
    assert_eq!(place.path, "Tomatoes.md");
}

#[tokio::test]
async fn any_other_file_gets_an_outside_place() {
    let found = Finder::new();
    let top = found.fixture.dir.path().join("soil-logger");
    fs::create_dir_all(top.join(".git")).unwrap();
    SoilLogger::put(&top, "docs/README.md", "# Soil logger\n");

    let place = found.place(&top.join("docs").join("README.md")).await;

    assert!(OutsideBoard::is_outside(&place.repo_id));
    assert_eq!(place.path, "docs/README.md");
    assert_eq!(place.kind, EntryKind::Note);
}

// A folder whose name only starts like the folder of a notebook is not inside it.
#[tokio::test]
async fn a_folder_beside_a_notebook_is_outside_it() {
    let found = Finder::new();
    let beside = found.fixture.dir.path().join("repository");
    SoilLogger::put(&beside, "a.md", "a");

    let place = found.place(&beside.join("a.md")).await;

    assert!(OutsideBoard::is_outside(&place.repo_id));
}

#[tokio::test]
async fn a_file_that_is_gone_gives_its_name_only() {
    let found = Finder::new();
    let file = found.fixture.on_disk("Beds/Gone.md");

    let answer = found.finder.find(&file).await.unwrap();

    let name = "Gone.md".to_string();
    assert_eq!(answer, OpenedFile::Gone { name });
}

#[tokio::test]
async fn each_file_of_a_start_arrives_once_in_its_notebook_when_it_has_one() {
    let found = Finder::new();
    let loose = found.fixture.dir.path().join("loose");
    SoilLogger::put(&loose, "plan.md", "plan");
    let note = found.fixture.on_disk(Finder::NOTE);
    let paths = [
        PathBuf::from("folium"),
        note.clone(),
        loose.join("plan.md"),
        note,
    ];
    let arguments: Vec<String> = paths
        .iter()
        .map(|path| path.to_string_lossy().into_owned())
        .collect();

    FileRequest::put(FileDoor::files(&arguments, found.fixture.dir.path()));
    let mut places = Vec::new();
    for file in FileRequest::take() {
        places.push(found.place(&file).await);
    }

    assert_eq!(places.len(), 2);
    found.assert_note(&places[0]);
    assert!(OutsideBoard::is_outside(&places[1].repo_id));
    assert_eq!(places[1].path, "plan.md");
}
