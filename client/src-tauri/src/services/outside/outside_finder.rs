use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use common::response::OpenedFile;
use common::structs::RepoPath;

use super::OutsideBoard;
use crate::services::files::PathGuard;
use crate::services::links::DiskPlace;
use crate::services::repos::{RepoService, RootPlace};

// Where a file that the system handed over opens: as a note of its notebook when it has one, else
// in an outside place.
pub struct OutsideFinder {
    repos: Arc<RepoService>,
}

impl OutsideFinder {
    pub fn new(repos: Arc<RepoService>) -> Self {
        Self { repos }
    }

    pub async fn find(&self, file: &Path) -> Result<OpenedFile, anyhow::Error> {
        let notebooks = Self::notebooks(&self.repos).await?;
        let repos = self.repos.clone();
        let file = file.to_path_buf();
        tokio::task::spawn_blocking(move || Self::on_disk(&repos, notebooks, &file)).await?
    }

    // Each notebook whose folder is there, with that folder.
    pub(super) async fn notebooks(
        repos: &RepoService,
    ) -> Result<Vec<(String, PathBuf)>, anyhow::Error> {
        Ok(repos
            .list()
            .await?
            .into_iter()
            .filter(|repo| !repo.missing)
            .map(|repo| (repo.id, PathBuf::from(repo.root)))
            .collect())
    }

    // The notebook that holds a file, given by its real place, with the path of the file in it.
    // Of notebooks inside each other the deeper one counts. Reads the disk.
    pub(super) fn notebook_of(
        notebooks: &[(String, PathBuf)],
        real: &Path,
    ) -> Option<(String, RepoPath)> {
        notebooks
            .iter()
            .filter_map(|(id, root)| {
                let root = RootPlace::real(root);
                let below = real.strip_prefix(&root).ok()?;
                Some((root.components().count(), id, Self::path(below)?))
            })
            .max_by_key(|(depth, _, _)| *depth)
            .map(|(_, id, path)| (id.clone(), path))
    }

    // What the page may know of a file that does not open: its name, never its folder.
    pub(crate) fn name_of(file: &Path) -> String {
        file.file_name()
            .map_or_else(String::new, |name| name.to_string_lossy().into_owned())
    }

    fn on_disk(
        repos: &RepoService,
        notebooks: Vec<(String, PathBuf)>,
        file: &Path,
    ) -> Result<OpenedFile, anyhow::Error> {
        let gone = || OpenedFile::Gone {
            name: Self::name_of(file),
        };
        // The real place, so that a junction or another letter case makes no second copy.
        let real = match fs::canonicalize(file) {
            Ok(real) if real.is_file() => real,
            Ok(_) => return Ok(gone()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(gone()),
            Err(e) => return Err(e.into()),
        };
        let (id, path) = match Self::notebook_of(&notebooks, &real) {
            Some(found) => found,
            None => repos
                .outside()
                .place_of(&OutsideBoard::plain(real.clone()))?,
        };
        let guard = PathGuard::new(repos.place(&id)?)?;
        let place = DiskPlace::find(&id, &guard, &path)
            .ok_or_else(|| anyhow::anyhow!("the file cannot be opened from its folder"))?;
        Ok(OpenedFile::Found { place })
    }

    // None for a path that no notebook can hold, such as one below `.git`.
    fn path(below: &Path) -> Option<RepoPath> {
        let parts = below
            .components()
            .map(|part| part.as_os_str().to_str())
            .collect::<Option<Vec<_>>>()?;
        RepoPath::new(&parts.join("/")).ok()
    }
}
