use std::collections::HashSet;
use std::fs;
use std::path::Path;

use common::errors::SyncError;
use common::structs::RepoPath;
use common::structs::sync::backend::FileHistory;
use git2::{Commit, Delta, DiffFindOptions, ErrorCode, Oid, Repository};

use super::content_check::ContentCheck;
use super::failure::Failure;
use super::repo_probe::RepoProbe;

// The first and the last commit of one file. It writes nothing.
pub(crate) struct FileHistoryReader<'r> {
    repo: &'r Repository,
    // The commits whose parents this clone does not have.
    edge: HashSet<Oid>,
}

impl<'r> FileHistoryReader<'r> {
    pub fn read(
        repo: &'r Repository,
        path: &RepoPath,
        known: Option<&FileHistory>,
    ) -> Result<FileHistory, SyncError> {
        let nothing = FileHistory {
            dirty: true,
            ..FileHistory::default()
        };
        let Some(head) = RepoProbe::head_commit(repo)? else {
            return Ok(nothing);
        };
        let tip = Some(head.id().to_string());
        let Some(blob) = Self::blob(&head, path.as_str())? else {
            return Ok(FileHistory { tip, ..nothing });
        };
        let (first_ms, last_ms) = match known.filter(|known| known.tip == tip) {
            Some(known) => (known.first_ms, known.last_ms),
            None => Self {
                repo,
                edge: Self::edge(repo)?,
            }
            .walk(head, path.as_str())?,
        };
        Ok(FileHistory {
            tip,
            first_ms,
            last_ms,
            dirty: Self::dirty(repo, path, blob)?,
        })
    }

    // A commit counts when the file differs from that of every parent. Where a parent has the
    // same file, all changes are below that parent, so the others are not looked at.
    fn walk(&self, head: Commit<'r>, path: &str) -> Result<(Option<u64>, Option<u64>), SyncError> {
        let (mut first, mut last) = (None::<u64>, None::<u64>);
        let mut cut = false;
        let mut seen = HashSet::new();
        let mut open = vec![(head, path.to_string())];
        while let Some((commit, path)) = open.pop() {
            if !seen.insert((commit.id(), path.clone())) {
                continue;
            }
            let blob = Self::blob(&commit, &path)?;
            let mut parents = Vec::new();
            for parent in commit.parents() {
                if let Some(held) = Self::blob(&parent, &path)? {
                    parents.push((parent, held));
                }
            }
            if let Some(at) = parents.iter().position(|(_, held)| Some(*held) == blob) {
                open.push((parents.swap_remove(at).0, path));
                continue;
            }

            let at_ms = commit.time().seconds().max(0) as u64 * 1000;
            first = Some(first.map_or(at_ms, |first| first.min(at_ms)));
            last = Some(last.map_or(at_ms, |last| last.max(at_ms)));
            cut |= self.edge.contains(&commit.id());
            if !parents.is_empty() {
                open.extend(
                    parents
                        .into_iter()
                        .map(|(parent, _)| (parent, path.clone())),
                );
            } else if let Some((parent, older)) = self.renamed_from(&commit, &path)? {
                open.push((parent, older));
            }
        }
        Ok((first.filter(|_| !cut), last))
    }

    // The path that the file had in the first parent, when this commit renamed it.
    fn renamed_from(
        &self,
        commit: &Commit<'r>,
        path: &str,
    ) -> Result<Option<(Commit<'r>, String)>, SyncError> {
        let Ok(parent) = commit.parent(0) else {
            return Ok(None);
        };
        let before = parent.tree().map_err(Failure::git)?;
        let after = commit.tree().map_err(Failure::git)?;
        let mut diff = self
            .repo
            .diff_tree_to_tree(Some(&before), Some(&after), None)
            .map_err(Failure::git)?;
        diff.find_similar(Some(DiffFindOptions::new().renames(true)))
            .map_err(Failure::git)?;
        let older = diff
            .deltas()
            .filter(|delta| delta.status() == Delta::Renamed)
            .find(|delta| delta.new_file().path_bytes() == Some(path.as_bytes()))
            .and_then(|delta| {
                let bytes = delta.old_file().path_bytes()?;
                std::str::from_utf8(bytes).ok().map(str::to_string)
            });
        Ok(older.map(|older| (parent, older)))
    }

    fn blob(commit: &Commit<'_>, path: &str) -> Result<Option<Oid>, SyncError> {
        let tree = commit.tree().map_err(Failure::git)?;
        match tree.get_path(Path::new(path)) {
            Ok(entry) => Ok(Some(entry.id())),
            Err(e) if e.code() == ErrorCode::NotFound => Ok(None),
            Err(e) => Err(Failure::git(e)),
        }
    }

    fn edge(repo: &Repository) -> Result<HashSet<Oid>, SyncError> {
        if !repo.is_shallow() {
            return Ok(HashSet::new());
        }
        let list = fs::read_to_string(repo.commondir().join("shallow")).map_err(Failure::io)?;
        Ok(list
            .lines()
            .filter_map(|line| Oid::from_str(line.trim()).ok())
            .collect())
    }

    fn dirty(repo: &Repository, path: &RepoPath, blob: Oid) -> Result<bool, SyncError> {
        let root = repo.workdir().ok_or(SyncError::NotARepo)?;
        let Ok(bytes) = fs::read(root.join(path.as_str())) else {
            return Ok(true);
        };
        let id = blob.to_string();
        Ok(!ContentCheck::new(repo)?.holds(path.as_str(), &bytes, Some(&id))?)
    }
}
