use std::fs;
use std::sync::Arc;

use common::structs::RepoPath;

use super::{DiskState, PathGuard, Snapshot, Stamp};

// One repo while an operation works on it.
pub struct OpenRepo {
    pub id: String,
    pub guard: PathGuard,
    pub disk: Arc<DiskState>,
}

impl OpenRepo {
    pub fn new(id: String, guard: PathGuard, disk: Arc<DiskState>) -> Self {
        Self { id, guard, disk }
    }

    // Whether the file on disk is not the one that the snapshot holds, which has all writes of
    // Folium. The caller holds the write lock of the repo.
    pub fn changed_by_another(&self, path: &RepoPath) -> bool {
        let Ok(metadata) = path.to_path(self.guard.root()).symlink_metadata() else {
            return false;
        };
        // A snapshot holds no link.
        if metadata.is_symlink() {
            return false;
        }
        let now = Stamp::of(&metadata);
        let snapshots = self.disk.lock();
        snapshots
            .get(&self.id)
            .and_then(|snapshot| snapshot.stamp(path))
            .is_some_and(|known| *known != now)
    }

    // Runs a write and takes what it wrote into the snapshot. The caller holds the write lock of
    // the repo, so the watcher cannot look between the two.
    pub fn writing<T>(
        &self,
        paths: &[&RepoPath],
        action: impl FnOnce() -> Result<T, anyhow::Error>,
    ) -> Result<T, anyhow::Error> {
        let result = action();
        self.take_in(paths);
        result
    }

    // For an action that can end without a write, and then says false. What another program
    // wrote stays unknown to the snapshot, so the watcher reports it.
    pub fn writing_if<T>(
        &self,
        paths: &[&RepoPath],
        action: impl FnOnce() -> Result<(T, bool), anyhow::Error>,
    ) -> Result<(T, bool), anyhow::Error> {
        let (value, wrote) = action()?;
        if wrote {
            self.take_in(paths);
        }
        Ok((value, wrote))
    }

    // Puts what is on disk at `paths` into the snapshot. The disk is read before the lock that
    // all repos share.
    pub fn take_in(&self, paths: &[&RepoPath]) {
        if !self.disk.lock().contains_key(&self.id) {
            return;
        }
        let parts: Vec<Snapshot> = paths
            .iter()
            .filter(|path| self.is_there(path, paths))
            .map(|path| Snapshot::of(self.guard.root(), path))
            .collect();
        let mut snapshots = self.disk.lock();
        if let Some(snapshot) = snapshots.get_mut(&self.id) {
            for path in paths {
                snapshot.forget(path);
            }
            for part in parts {
                snapshot.absorb(part);
            }
        }
    }

    // After a change of only the letter case, a file system that ignores case still finds the old
    // name, so the folder is asked how the name is spelled.
    fn is_there(&self, path: &RepoPath, all: &[&RepoPath]) -> bool {
        let full = path.to_path(self.guard.root());
        if full.symlink_metadata().is_err() {
            return false;
        }
        let lower = path.as_str().to_lowercase();
        let twin = all
            .iter()
            .any(|other| *other != path && other.as_str().to_lowercase() == lower);
        !twin
            || full.parent().is_some_and(|folder| {
                fs::read_dir(folder).is_ok_and(|entries| {
                    entries
                        .filter_map(Result::ok)
                        .any(|entry| entry.file_name() == path.file_name())
                })
            })
    }
}
