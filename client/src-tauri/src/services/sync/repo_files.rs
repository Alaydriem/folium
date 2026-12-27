use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use common::structs::{HistoryEntry, RepoPath};
use common::traits::SyncBackend;
use git2::Repository;
use tauri_plugin_curia::curia;

use super::SyncBackendType;
use super::ignore_exception::IgnoreException;
use crate::services::files::{AtomicFile, DiskState, OpenRepo, PathGuard};

// Puts files of a repo back from its history. Every call blocks, and the caller holds the write
// lock of the repo.
pub(crate) struct RepoFiles {
    repo_id: String,
    root: PathBuf,
    disk: Arc<DiskState>,
}

impl RepoFiles {
    pub const HISTORY: usize = 200;

    pub fn new(repo_id: String, root: PathBuf, disk: Arc<DiskState>) -> Self {
        Self {
            repo_id,
            root,
            disk,
        }
    }

    // Writes a file that is not there. False when something has that name.
    pub fn create(&self, path: &RepoPath, bytes: &[u8]) -> Result<bool, anyhow::Error> {
        let open = OpenRepo::new(
            self.repo_id.clone(),
            PathGuard::new(self.root.clone())?,
            self.disk.clone(),
        );
        let target = open.guard.entry(path)?;
        open.writing(&[path], || {
            if let Some(folder) = target.parent() {
                fs::create_dir_all(folder)?;
            }
            AtomicFile::create(&target, bytes)
        })
    }

    // The content in the newest of `entries` that holds the file.
    pub fn version(
        backend: &SyncBackendType,
        entries: &[HistoryEntry],
        path: &RepoPath,
    ) -> Option<Vec<u8>> {
        entries
            .iter()
            .find_map(|entry| backend.file_at(&entry.id, path).ok())
    }

    // Puts each file of `keep` back where it is gone, and lets git see the ones that a rule
    // hides. A file that no version holds leaves `keep`. Gives the paths that changed.
    pub fn keep(
        &self,
        backend: &SyncBackendType,
        keep: &mut BTreeSet<String>,
    ) -> Result<Vec<String>, anyhow::Error> {
        let mut changed = Vec::new();
        let mut entries = None;
        let mut lost = Vec::new();
        for raw in keep.iter() {
            let path = RepoPath::new(raw)?;
            if path.to_path(&self.root).symlink_metadata().is_ok() {
                continue;
            }
            if entries.is_none() {
                entries = Some(backend.history(Self::HISTORY)?);
            }
            let found = Self::version(backend, entries.as_deref().unwrap_or_default(), &path);
            match found {
                Some(bytes) => {
                    if self.create(&path, &bytes)? {
                        changed.push(raw.clone());
                    }
                }
                None => lost.push(raw.clone()),
            }
        }
        for path in lost {
            curia::warn!("a file to keep is in no version", { "repo_id": self.repo_id.clone() });
            keep.remove(&path);
        }
        changed.extend(self.unhide(keep)?);
        Ok(changed)
    }

    fn unhide(&self, keep: &BTreeSet<String>) -> Result<Vec<String>, anyhow::Error> {
        let repo = Repository::open(&self.root)?;
        let mut index = repo.index()?;
        index.read(false)?;
        let mut names: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for raw in keep {
            let tracked = index.get_path(std::path::Path::new(raw), 0).is_some();
            if tracked || !repo.is_path_ignored(raw)? {
                continue;
            }
            let (folder, name) = raw.rsplit_once('/').unwrap_or(("", raw));
            names
                .entry(folder.to_string())
                .or_default()
                .push(IgnoreException::escape(name));
        }
        IgnoreException::new(self.repo_id.clone(), self.root.clone(), self.disk.clone()).add(&names)
    }
}
