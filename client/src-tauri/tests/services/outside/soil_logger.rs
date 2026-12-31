use std::fs;
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::process::Command;

use common::structs::RepoPath;

use crate::services::files::fixture::Fixture;

// A git repo that is no notebook, beside the notebook of the fixture, with one of its files open.
pub struct SoilLogger {
    pub base: Fixture,
    pub top: PathBuf,
    pub id: String,
}

impl SoilLogger {
    pub const NOTE: &'static str = "docs/README.md";

    pub fn new(files: &[(&str, &str)]) -> Self {
        let base = Fixture::new();
        let top = base.dir.path().join("soil-logger");
        fs::create_dir_all(top.join(".git")).unwrap();
        for (path, text) in [(Self::NOTE, "# Soil logger\n")].iter().chain(files) {
            Self::put(&top, path, text);
        }
        let note = Fixture::path(Self::NOTE).to_path(&top);
        let (id, _) = base.repos.outside().place_of(&note).unwrap();
        Self { base, top, id }
    }

    pub fn put(folder: &Path, path: &str, text: &str) {
        let file = Fixture::path(path).to_path(folder);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }

    pub fn path(path: &str) -> RepoPath {
        Fixture::path(path)
    }

    // A junction of Windows, which needs no rights. `remove_dir` takes it away and not its target.
    #[cfg(windows)]
    pub fn junction(link: &Path, target: &Path) {
        let made = Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            // `cmd` reads a `/` as the start of a switch.
            .arg(link.components().collect::<PathBuf>())
            .arg(target.components().collect::<PathBuf>())
            .output()
            .unwrap();
        assert!(made.status.success(), "no junction was made");
    }
}
