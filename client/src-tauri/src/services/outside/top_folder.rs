use std::path::{Path, PathBuf};

use crate::services::files::NoteFolder;
use crate::services::repos::RootPlace;

// The folder above which the links and pictures of an outside file cannot reach.
pub struct TopFolder;

impl TopFolder {
    // The nearest folder with `.git`, or the deepest dot folder between it and the file, else the
    // folder of the file. None for a path that is not full.
    pub fn of(file: &Path, home: Option<&Path>) -> Option<PathBuf> {
        if !file.is_absolute() {
            return None;
        }
        let folder = file.parent()?;
        let repo = folder
            .ancestors()
            // A worktree and a submodule have a file of this name, not a folder.
            .find(|candidate| candidate.join(".git").symlink_metadata().is_ok())
            .filter(|repo| !Self::is_too_wide(repo, home));
        let Some(repo) = repo else {
            return Some(folder.to_path_buf());
        };
        Some(Self::dot_folder(repo, folder).unwrap_or(repo).to_path_buf())
    }

    // Nothing hidden can be reached from above, so a file in a dot folder has that folder as its
    // top. None below `.git`, which stays closed.
    fn dot_folder<'a>(repo: &Path, folder: &'a Path) -> Option<&'a Path> {
        let between: Vec<&Path> = folder.ancestors().take_while(|at| *at != repo).collect();
        let named = |at: &Path, wanted: &str| {
            at.file_name()
                .is_some_and(|name| name.eq_ignore_ascii_case(wanted))
        };
        if between.iter().any(|at| named(at, ".git")) {
            return None;
        }
        between.into_iter().find(|at| {
            let dot = at
                .file_name()
                .is_some_and(|name| name.to_string_lossy().starts_with('.'));
            dot && !named(at, NoteFolder::ATTACHMENTS)
        })
    }

    // A drive, the home folder, or a folder that holds the home folder.
    pub(super) fn is_too_wide(folder: &Path, home: Option<&Path>) -> bool {
        folder.parent().is_none()
            || home.is_some_and(|home| RootPlace::real(home).starts_with(RootPlace::real(folder)))
    }
}
