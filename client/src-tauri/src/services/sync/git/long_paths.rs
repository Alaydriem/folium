use std::fs;

use common::errors::SyncError;
use git2::{ConfigLevel, Repository};

use super::failure::Failure;

// libgit2 stops at 260 characters on Windows unless config says otherwise. The setting goes into
// a level of its own that only the open repo reads; the repo's config stays as it is.
pub(crate) struct LongPaths;

impl LongPaths {
    const FILE: &'static str = "folium-app.config";

    // Takes the setting if its file is there. It writes nothing.
    pub fn use_if_present(repo: &Repository) -> Result<(), SyncError> {
        let file = repo.path().join(Self::FILE);
        if !cfg!(windows) || !file.exists() {
            return Ok(());
        }
        repo.config()
            .and_then(|mut config| config.add_file(&file, ConfigLevel::App, true))
            .map_err(Failure::git)
    }

    // Makes the file and takes the setting. Called before the first write of a repo, so a repo
    // that is only read is left as it is.
    pub fn prepare(repo: &Repository) -> Result<(), SyncError> {
        let file = repo.path().join(Self::FILE);
        if cfg!(windows) && !file.exists() {
            fs::write(&file, "[core]\n\tlongpaths = true\n").map_err(Failure::io)?;
        }
        Self::use_if_present(repo)
    }
}
