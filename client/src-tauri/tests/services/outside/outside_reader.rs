use std::fs;
use std::path::PathBuf;

use common::response::OutsideInfo;
use folium_lib::services::outside::OutsideReader;

use super::soil_logger::SoilLogger;
use crate::services::files::fixture::Fixture;

struct Expected;

impl Expected {
    // The folder as the system writes it, with its own separators.
    fn native(folder: PathBuf) -> String {
        folder
            .components()
            .collect::<PathBuf>()
            .to_string_lossy()
            .into_owned()
    }

    fn gone() -> OutsideInfo {
        OutsideInfo {
            shown: String::new(),
            full: String::new(),
            gone: true,
            unknown: false,
        }
    }
}

#[tokio::test]
async fn a_file_in_a_repo_is_shown_from_the_name_of_the_repo() {
    let logger = SoilLogger::new(&[]);
    let reader = OutsideReader::new(logger.base.repos.clone());

    let info = reader
        .read(&logger.id, SoilLogger::path(SoilLogger::NOTE))
        .await
        .unwrap();

    assert_eq!(info.shown, "soil-logger/docs");
    assert_eq!(info.full, Expected::native(logger.top.join("docs")));
    assert!(!info.gone);
}

#[tokio::test]
async fn a_file_with_no_repo_is_shown_with_its_folder() {
    let base = Fixture::new();
    let folder = base.dir.path().join("loose");
    SoilLogger::put(&folder, "plan.md", "plan");
    let (id, path) = base
        .repos
        .outside()
        .place_of(&folder.join("plan.md"))
        .unwrap();

    let info = OutsideReader::new(base.repos.clone())
        .read(&id, path)
        .await
        .unwrap();

    assert_eq!(info.shown, "loose");
    assert_eq!(info.full, Expected::native(folder));
    assert!(!info.gone);
}

#[tokio::test]
async fn a_file_that_is_not_on_the_disk_is_gone() {
    let logger = SoilLogger::new(&[]);
    fs::remove_file(logger.top.join("docs").join("README.md")).unwrap();

    let info = OutsideReader::new(logger.base.repos.clone())
        .read(&logger.id, SoilLogger::path(SoilLogger::NOTE))
        .await
        .unwrap();

    assert_eq!(info, Expected::gone());
}

#[tokio::test]
async fn a_place_that_is_not_known_any_more_is_unknown_and_not_gone() {
    let logger = SoilLogger::new(&[]);

    let info = OutsideReader::new(logger.base.repos.clone())
        .read("outside:forgotten", SoilLogger::path(SoilLogger::NOTE))
        .await
        .unwrap();

    let unknown = OutsideInfo {
        gone: false,
        unknown: true,
        ..Expected::gone()
    };
    assert_eq!(info, unknown);
}

#[tokio::test]
async fn a_list_that_cannot_be_read_is_an_error_and_not_gone() {
    let logger = SoilLogger::new(&[]);
    let list = logger.base.data.join("outside.json");
    fs::remove_file(&list).unwrap();
    fs::create_dir(&list).unwrap();

    let answer = OutsideReader::new(logger.base.repos.clone())
        .read(&logger.id, SoilLogger::path(SoilLogger::NOTE))
        .await;

    assert!(answer.is_err());
}

#[tokio::test]
async fn a_file_in_a_dot_folder_is_shown_from_the_folder_that_holds_it() {
    let base = Fixture::new();
    let repo = base.dir.path().join("soil-logger");
    fs::create_dir_all(repo.join(".git")).unwrap();
    SoilLogger::put(&repo, ".claude/plans/water.md", "water");
    let file = repo.join(".claude").join("plans").join("water.md");
    let (id, path) = base.repos.outside().place_of(&file).unwrap();

    let info = OutsideReader::new(base.repos.clone())
        .read(&id, path)
        .await
        .unwrap();

    assert_eq!(info.shown, "soil-logger/.claude/plans");
}

#[tokio::test]
async fn the_id_of_a_notebook_is_refused() {
    let base = Fixture::new();
    base.write("Beds/Tomatoes.md", b"# Tomatoes\n");

    let answer = OutsideReader::new(base.repos.clone())
        .read(Fixture::REPO, SoilLogger::path("Beds/Tomatoes.md"))
        .await;

    assert!(answer.is_err());
}
