use std::ffi::OsString;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use tauri_plugin_curia::curia;

use super::IndexStore;
use crate::services::repos::RepoService;

// Where the databases are: one for each repo of the list.
pub struct IndexFolder {
    folder: PathBuf,
    repos: Arc<RepoService>,
}

impl IndexFolder {
    const EXTENSION: &'static str = "sqlite";

    pub fn new(repos: Arc<RepoService>) -> Self {
        Self {
            folder: repos.cache_dir().join("index"),
            repos,
        }
    }

    pub fn new_shared(repos: Arc<RepoService>) -> Arc<Self> {
        Arc::new(Self::new(repos))
    }

    pub fn file(&self, repo_id: &str) -> PathBuf {
        self.folder.join(format!("{repo_id}.{}", Self::EXTENSION))
    }

    // Deletes each database whose repo is not in the list any more.
    pub async fn sweep(&self) {
        // The files first: a repo that is added in the meantime is then in the list.
        let Ok(entries) = fs::read_dir(&self.folder) else {
            return;
        };
        let files: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();
        let repos = match self.repos.list().await {
            Ok(repos) => repos,
            Err(e) => {
                curia::warn!("could not list the repos to clean the index", {
                    "error": e.to_string(),
                });
                return;
            }
        };
        let known: Vec<OsString> = repos
            .iter()
            .filter_map(|repo| self.file(&repo.id).file_name().map(OsString::from))
            .collect();
        for file in files {
            let is_database = file.extension().is_some_and(|end| end == Self::EXTENSION);
            let is_known = file
                .file_name()
                .is_some_and(|name| known.iter().any(|known| known == name));
            if is_database
                && !is_known
                && let Err(e) = IndexStore::delete(&file)
            {
                curia::warn!("could not delete the index of a repo", { "error": e.to_string() });
            }
        }
    }
}
