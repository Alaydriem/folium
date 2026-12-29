use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use tauri_plugin_curia::curia;

use super::IndexStore;
use crate::services::repos::RepoService;
use crate::services::search::backend::SearchBackendType;

// Where the databases are: the links and the search text of each repo of the list.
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
        // The entries first: a repo that is added in the meantime is then in the list.
        let Ok(found) = fs::read_dir(&self.folder) else {
            return;
        };
        let entries: Vec<PathBuf> = found.flatten().map(|entry| entry.path()).collect();
        let repos = match self.repos.list().await {
            Ok(repos) => repos,
            Err(e) => {
                curia::warn!("could not list the repos to clean the index", {
                    "error": e.to_string(),
                });
                return;
            }
        };
        let links: Vec<PathBuf> = repos.iter().map(|repo| self.file(&repo.id)).collect();
        let search: Vec<PathBuf> = links
            .iter()
            .map(|file| SearchBackendType::file_beside(file))
            .collect();
        for entry in entries {
            let is_known = |known: &[PathBuf]| {
                known
                    .iter()
                    .any(|known| known.file_name() == entry.file_name())
            };
            // What the search keeps can be a file or a folder, so it deletes it itself.
            let deleted = if SearchBackendType::owns(&entry) {
                if is_known(&search) {
                    continue;
                }
                SearchBackendType::delete(&entry)
            } else {
                let is_database = entry.extension().is_some_and(|end| end == Self::EXTENSION);
                if !is_database || is_known(&links) {
                    continue;
                }
                IndexStore::delete(&entry)
            };
            if let Err(e) = deleted {
                curia::warn!("could not delete the index of a repo", { "error": e.to_string() });
            }
        }
    }
}
