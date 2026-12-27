use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::RenamePlan;
use crate::services::files::{AtomicFile, RepoLocks};

// The rename of each repo that is under way, in the app data. When the app stops in the middle,
// what is left of it is done at the next start.
pub struct RenameJournal {
    folder: PathBuf,
    // One rename of a repo at a time, so that no journal of a running one is taken for a lost one.
    locks: RepoLocks,
}

impl RenameJournal {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            folder: data_dir.join("rename_journal"),
            locks: RepoLocks::new(),
        }
    }

    pub async fn hold(&self, repo_id: &str) -> tokio::sync::OwnedMutexGuard<()> {
        self.locks.get(repo_id).lock_owned().await
    }

    pub fn write(&self, plan: &RenamePlan) -> Result<(), anyhow::Error> {
        fs::create_dir_all(&self.folder)?;
        AtomicFile::write(&self.file(&plan.repo_id), &serde_json::to_vec(plan)?)
    }

    // None when no rename is under way.
    pub fn read(&self, repo_id: &str) -> Result<Option<RenamePlan>, anyhow::Error> {
        match fs::read(self.file(repo_id)) {
            Ok(bytes) => Ok(Some(serde_json::from_slice(&bytes)?)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    // One that cannot be read counts, because its rename may not have ended.
    pub fn is_open(&self, repo_id: &str) -> bool {
        !matches!(self.read(repo_id), Ok(None))
    }

    pub fn clear(&self, repo_id: &str) -> Result<(), anyhow::Error> {
        match fs::remove_file(self.file(repo_id)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        }
    }

    fn file(&self, repo_id: &str) -> PathBuf {
        self.folder.join(format!("{repo_id}.json"))
    }
}
