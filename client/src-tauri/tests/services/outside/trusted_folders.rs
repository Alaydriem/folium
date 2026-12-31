use std::path::Path;

use folium_lib::services::outside::TrustedFolders;

use super::soil_logger::SoilLogger;

struct Projects {
    dir: tempfile::TempDir,
}

impl Projects {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        for file in [
            "projects/soil-logger/page.html",
            "projects-old/page.html",
            "elsewhere/page.html",
        ] {
            SoilLogger::put(dir.path(), file, "<p>beds</p>");
        }
        Self { dir }
    }

    fn holds(&self, folder: &str, file: &str) -> bool {
        let folder = self.dir.path().join(folder).to_string_lossy().into_owned();
        TrustedFolders::holds(&[folder], &self.dir.path().join(file))
    }
}

#[test]
fn a_file_below_the_folder_is_held() {
    let projects = Projects::new();

    assert!(projects.holds("projects", "projects/soil-logger/page.html"));
    assert!(!projects.holds("projects", "elsewhere/page.html"));
}

#[test]
fn a_folder_whose_name_only_starts_the_same_does_not_hold() {
    let projects = Projects::new();

    assert!(!projects.holds("projects", "projects-old/page.html"));
}

#[test]
fn no_folder_and_a_path_that_is_not_full_hold_nothing() {
    let projects = Projects::new();
    let file = Path::new("projects/page.html");
    let folders = [String::new(), "projects".to_string(), ".".to_string()];

    assert!(!TrustedFolders::holds(&[], file));
    assert!(!TrustedFolders::holds(&folders, file));
    assert!(!TrustedFolders::holds(
        &folders,
        &projects.dir.path().join("elsewhere/page.html")
    ));
}

#[cfg(windows)]
#[test]
fn another_letter_case_is_the_same_folder() {
    let projects = Projects::new();

    assert!(projects.holds("PROJECTS", "projects/soil-logger/page.html"));
    assert!(projects.holds("projects", "Projects/SOIL-LOGGER/page.html"));
}

#[cfg(windows)]
#[test]
fn a_junction_that_leads_out_of_the_folder_is_not_held() {
    let projects = Projects::new();
    let link = projects.dir.path().join("projects").join("out");
    SoilLogger::junction(&link, &projects.dir.path().join("elsewhere"));

    let held = projects.holds("projects", "projects/out/page.html");

    std::fs::remove_dir(&link).unwrap();
    assert!(!held);
}
