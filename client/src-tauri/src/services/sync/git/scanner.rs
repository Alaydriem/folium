use std::collections::{HashMap, HashSet};
use std::io::ErrorKind;
use std::path::Path;

use common::errors::SyncError;
use common::structs::RepoPath;
use common::structs::sync::backend::{DeletedFile, RenamedFile, SkipReason, SkippedFile};
use git2::{Delta, DiffFindOptions, DiffOptions, Repository, Status, StatusOptions, Tree};
use walkdir::WalkDir;

use super::checkout_entry::CheckoutEntry;
use super::failure::Failure;
use super::repo_probe::RepoProbe;
use super::scan_snapshot::ScanSnapshot;
use super::tree_entries::TreeEntries;
use super::workdir::Workdir;
use crate::services::files::{AtomicFile, SetAside};

// Finds what differs between the last commit and the folder.
pub(crate) struct Scanner<'r> {
    repo: &'r Repository,
    workdir: Workdir<'r>,
}

impl<'r> Scanner<'r> {
    pub fn new(repo: &'r Repository) -> Result<Self, SyncError> {
        Ok(Self {
            repo,
            workdir: Workdir::new(repo)?,
        })
    }

    // `waiting` holds what a stopped merge could not write yet.
    pub fn scan(&self, waiting: &[CheckoutEntry]) -> Result<ScanSnapshot, SyncError> {
        let head = match RepoProbe::head_commit(self.repo)? {
            Some(commit) => Some(commit.tree().map_err(Failure::git)?),
            None => None,
        };
        let mut index = self.repo.index().map_err(Failure::git)?;
        index.read(false).map_err(Failure::git)?;

        let mut snapshot = ScanSnapshot::default();
        let collisions = self.collisions(head.as_ref(), &mut snapshot)?;
        snapshot.result.tracked = head.as_ref().map_or(Ok(0), |t| self.count(t))?;

        let mut options = StatusOptions::new();
        options
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .exclude_submodules(true)
            // Keeps the file times in the index, so an unchanged file is not read again.
            .update_index(!self.repo.path().join("index.lock").exists());
        let statuses = self
            .repo
            .statuses(Some(&mut options))
            .map_err(Failure::git)?;

        // These files are old because they wait, not because someone changed them.
        for entry in waiting {
            Self::skip(&mut snapshot, &entry.path, SkipReason::NotWritten);
        }

        for entry in statuses.iter() {
            let Ok(path) = std::str::from_utf8(entry.path_bytes()) else {
                Self::skip(
                    &mut snapshot,
                    &String::from_utf8_lossy(entry.path_bytes()),
                    SkipReason::BadName,
                );
                continue;
            };
            if let Some(folder) = path.strip_suffix('/') {
                Self::skip(&mut snapshot, folder, SkipReason::NestedRepo);
                continue;
            }
            // A file left by a write that was cut off is not the person's.
            let name = path.rsplit_once('/').map_or(path, |(_, name)| name);
            if name.starts_with(AtomicFile::TEMP_PREFIX) || name.starts_with(SetAside::PREFIX) {
                continue;
            }
            if waiting.iter().any(|w| w.path == path) {
                continue;
            }
            if entry.status() == Status::CURRENT || collisions.contains(&Workdir::name_key(path)) {
                continue;
            }
            // Before any lookup by path: such a name cannot be looked up.
            if Workdir::bad_name(path) {
                Self::skip(&mut snapshot, path, SkipReason::BadName);
                continue;
            }
            let committed = head
                .as_ref()
                .and_then(|tree| tree.get_path(Path::new(path)).ok());
            let on_disk = match std::fs::symlink_metadata(self.workdir.root().join(path)) {
                Ok(metadata) => !metadata.is_dir(),
                Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => {
                    false
                }
                // Not known to be gone, so not a deletion.
                Err(_) => {
                    Self::skip(&mut snapshot, path, SkipReason::NotWritten);
                    continue;
                }
            };
            let mode = committed
                .as_ref()
                .map(|e| e.filemode())
                .or_else(|| index.get_path(Path::new(path), 0).map(|e| e.mode as i32))
                .unwrap_or(0o100644);
            if let Some(reason) = self.workdir.skip_reason(path, mode)? {
                Self::skip(&mut snapshot, path, reason);
                continue;
            }
            let repo_path = RepoPath::new(path).map_err(Failure::io)?;
            // Taken out of git and ignored since: the person does not want it on the remote.
            if on_disk
                && committed.is_some()
                && index.get_path(Path::new(path), 0).is_none()
                && self
                    .repo
                    .status_should_ignore(Path::new(path))
                    .map_err(Failure::git)?
            {
                snapshot.untracked.push(path.to_string());
                snapshot.result.deleted.push(DeletedFile {
                    path: repo_path,
                    still_on_disk: false,
                });
                continue;
            }
            match (on_disk, committed.is_some()) {
                (true, false) => snapshot.result.added.push(repo_path),
                (true, true) => snapshot.result.modified.push(repo_path),
                (false, true) => snapshot.result.deleted.push(DeletedFile {
                    path: repo_path,
                    still_on_disk: false,
                }),
                (false, false) => snapshot.ghosts.push(path.to_string()),
            }
        }

        if let Some(tree) = head.as_ref() {
            self.pair_renames(tree, &mut snapshot)?;
            self.mark_still_on_disk(tree, &mut snapshot.result.deleted)?;
        }
        for gone in &mut snapshot.result.deleted {
            gone.still_on_disk |= snapshot.untracked.iter().any(|p| p == gone.path.as_str());
        }
        Ok(snapshot)
    }

    pub fn count(&self, tree: &Tree<'_>) -> Result<u32, SyncError> {
        let mut files = 0;
        tree.walk(git2::TreeWalkMode::PreOrder, |_, entry| {
            if entry.kind() == Some(git2::ObjectType::Blob) {
                files += 1;
            }
            git2::TreeWalkResult::Ok
        })
        .map_err(Failure::git)?;
        Ok(files)
    }

    // Committed names that this file system may hold as one file. Writing or adding either
    // could put the text of one into the other. They are read from the commit, since the index
    // here keeps only one of them.
    fn collisions(
        &self,
        head: Option<&Tree<'_>>,
        snapshot: &mut ScanSnapshot,
    ) -> Result<HashSet<String>, SyncError> {
        let mut by_key: HashMap<String, Vec<String>> = HashMap::new();
        if let Some(tree) = head {
            for path in TreeEntries::list(tree)?.into_keys() {
                by_key
                    .entry(Workdir::name_key(&path))
                    .or_default()
                    .push(path);
            }
        }
        let mut found = HashSet::new();
        for (key, paths) in by_key.into_iter().filter(|(_, paths)| paths.len() > 1) {
            // A file system that keeps both as separate files has nothing to protect.
            if paths.iter().all(|p| self.workdir.listed_exactly(p)) {
                continue;
            }
            for path in paths {
                Self::skip(snapshot, &path, SkipReason::NameCollision);
            }
            found.insert(key);
        }
        Ok(found)
    }

    // A file that moved is not a deletion.
    fn pair_renames(&self, head: &Tree<'_>, snapshot: &mut ScanSnapshot) -> Result<(), SyncError> {
        if snapshot.result.deleted.is_empty() || snapshot.result.added.is_empty() {
            return Ok(());
        }
        let mut options = DiffOptions::new();
        options
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .show_untracked_content(true)
            .ignore_submodules(true);
        let mut diff = self
            .repo
            .diff_tree_to_workdir_with_index(Some(head), Some(&mut options))
            .map_err(Failure::git)?;
        let mut find = DiffFindOptions::new();
        find.renames(true).for_untracked(true).rename_limit(20_000);
        diff.find_similar(Some(&mut find)).map_err(Failure::git)?;

        let mut deleted: HashSet<String> = snapshot
            .result
            .deleted
            .iter()
            .map(|d| d.path.as_str().to_string())
            .collect();
        let mut added: HashSet<String> = snapshot
            .result
            .added
            .iter()
            .map(|a| a.as_str().to_string())
            .collect();
        for delta in diff.deltas().filter(|d| d.status() == Delta::Renamed) {
            let (Some(from), Some(to)) = (
                delta.old_file().path().and_then(Path::to_str),
                delta.new_file().path().and_then(Path::to_str),
            ) else {
                continue;
            };
            let (from, to) = (from.replace('\\', "/"), to.replace('\\', "/"));
            if deleted.contains(&from) && added.contains(&to) {
                deleted.remove(&from);
                added.remove(&to);
                snapshot.result.renamed.push(RenamedFile {
                    from: RepoPath::new(&from).map_err(Failure::io)?,
                    to: RepoPath::new(&to).map_err(Failure::io)?,
                });
            }
        }
        snapshot
            .result
            .deleted
            .retain(|d| deleted.contains(d.path.as_str()));
        snapshot.result.added.retain(|a| added.contains(a.as_str()));
        Ok(())
    }

    // Looks for each deleted file at any other place in the folder, ignored folders too.
    pub fn mark_still_on_disk(
        &self,
        head: &Tree<'_>,
        deleted: &mut [DeletedFile],
    ) -> Result<(), SyncError> {
        if deleted.is_empty() {
            return Ok(());
        }
        let mut wanted: HashMap<String, Vec<usize>> = HashMap::new();
        for (i, gone) in deleted.iter().enumerate() {
            wanted
                .entry(gone.path.file_name().to_string())
                .or_default()
                .push(i);
        }
        let walk = WalkDir::new(self.workdir.root())
            .into_iter()
            .filter_entry(|e| !e.file_name().eq_ignore_ascii_case(".git"));
        for found in walk.filter_map(Result::ok) {
            if !found.file_type().is_file() {
                continue;
            }
            let Some(entries) = wanted.get(&found.file_name().to_string_lossy().into_owned())
            else {
                continue;
            };
            let Ok(bytes) = std::fs::read(found.path()) else {
                continue;
            };
            for &i in entries {
                let gone = &mut deleted[i];
                let same_place = found.path() == gone.path.to_path(self.workdir.root());
                if gone.still_on_disk || same_place {
                    continue;
                }
                let committed = head
                    .get_path(Path::new(gone.path.as_str()))
                    .map_err(Failure::git)?;
                gone.still_on_disk = self.workdir.same_content(&bytes, committed.id())?;
            }
        }
        Ok(())
    }

    fn skip(snapshot: &mut ScanSnapshot, path: &str, reason: SkipReason) {
        let skipped = SkippedFile {
            path: path.to_string(),
            reason,
        };
        if !snapshot.result.skipped.contains(&skipped) {
            snapshot.result.skipped.push(skipped);
        }
    }
}
