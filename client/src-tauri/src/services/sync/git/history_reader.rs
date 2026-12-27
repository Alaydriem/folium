use common::errors::SyncError;
use common::structs::{FileChange, HistoryEntry, HistoryFile, RepoPath};
use git2::{Commit, Delta, DiffFindOptions, Oid, Repository, Sort};

use super::committer::Committer;
use super::failure::Failure;
use super::repo_probe::RepoProbe;
use super::workdir::Workdir;

// Past versions of the branch.
pub(crate) struct HistoryReader;

impl HistoryReader {
    pub fn list(repo: &Repository, limit: usize) -> Result<Vec<HistoryEntry>, SyncError> {
        let Some(head) = RepoProbe::head_commit(repo)? else {
            return Ok(Vec::new());
        };
        let mut walk = repo.revwalk().map_err(Failure::git)?;
        walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)
            .map_err(Failure::git)?;
        walk.push(head.id()).map_err(Failure::git)?;
        walk.take(limit)
            .map(|id| {
                let commit = repo
                    .find_commit(id.map_err(Failure::git)?)
                    .map_err(Failure::git)?;
                Self::entry(repo, &commit)
            })
            .collect()
    }

    pub fn file_at(repo: &Repository, id: &str, path: &RepoPath) -> Result<Vec<u8>, SyncError> {
        let commit = Oid::from_str(id)
            .and_then(|id| repo.find_commit(id))
            .map_err(|_| SyncError::NotFound)?;
        let tree = commit.tree().map_err(Failure::git)?;
        if tree.get_path(std::path::Path::new(path.as_str())).is_err() {
            return Err(SyncError::NotFound);
        }
        let mut found = Workdir::new(repo)?.smudged(&tree, &[path.as_str().to_string()])?;
        found.pop().ok_or(SyncError::NotFound)
    }

    fn entry(repo: &Repository, commit: &Commit<'_>) -> Result<HistoryEntry, SyncError> {
        let tree = commit.tree().map_err(Failure::git)?;
        let before = match commit.parent(0) {
            Ok(parent) => Some(parent.tree().map_err(Failure::git)?),
            Err(_) => None,
        };
        let mut diff = repo
            .diff_tree_to_tree(before.as_ref(), Some(&tree), None)
            .map_err(Failure::git)?;
        diff.find_similar(Some(DiffFindOptions::new().renames(true)))
            .map_err(Failure::git)?;
        let files = diff
            .deltas()
            .filter_map(|delta| {
                let change = match delta.status() {
                    Delta::Added => FileChange::Added,
                    Delta::Deleted => FileChange::Deleted,
                    Delta::Renamed => FileChange::Renamed,
                    _ => FileChange::Modified,
                };
                let path = delta
                    .new_file()
                    .path()
                    .or_else(|| delta.old_file().path())?;
                let text = |path: &std::path::Path| path.to_string_lossy().replace('\\', "/");
                let from = (change == FileChange::Renamed)
                    .then(|| delta.old_file().path().map(text))
                    .flatten();
                Some(HistoryFile {
                    path: text(path),
                    change,
                    from,
                })
            })
            .collect();
        Ok(HistoryEntry {
            id: commit.id().to_string(),
            at_ms: commit.time().seconds().max(0) as u64 * 1000,
            device: Committer::device_of(commit),
            message: commit.summary().unwrap_or_default().to_string(),
            files,
        })
    }
}
