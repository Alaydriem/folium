use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

use common::errors::SyncError;
use git2::{Commit, Delta, DiffFindOptions, ErrorCode, Oid, Repository, Revwalk, Sort};

use super::failure::Failure;
use super::version_step::VersionStep;

// The commits that changed one note, each child before its parents, also under the earlier
// names of the note. A commit counts when the note differs from that of every parent. It writes
// nothing.
pub(crate) struct VersionWalk<'r> {
    repo: &'r Repository,
    order: Revwalk<'r>,
    // The commits still to look at, with the name of the note in each.
    open: HashMap<Oid, String>,
    // The commits whose parents this clone does not have.
    edge: HashSet<Oid>,
}

impl<'r> VersionWalk<'r> {
    pub fn new(repo: &'r Repository, head: &Commit<'r>, path: &str) -> Result<Self, SyncError> {
        let mut order = repo.revwalk().map_err(Failure::git)?;
        order
            .set_sorting(Sort::TOPOLOGICAL | Sort::TIME)
            .map_err(Failure::git)?;
        order.push(head.id()).map_err(Failure::git)?;
        Ok(Self {
            repo,
            order,
            open: HashMap::from([(head.id(), path.to_string())]),
            edge: Self::edge(repo)?,
        })
    }

    // The parents that hold the note, in the order of the commit, each with the name and the
    // text that the note has there. The first one is the version before this commit.
    pub fn parents(
        repo: &'r Repository,
        commit: &Commit<'r>,
        path: &str,
    ) -> Result<Vec<(Commit<'r>, String, Oid)>, SyncError> {
        let mut parents = Vec::new();
        for parent in commit.parents() {
            if let Some(blob) = Self::blob(&parent, path)? {
                parents.push((parent, path.to_string(), blob));
            } else if let Some(older) = Self::renamed_from(repo, &parent, commit, path)?
                && let Some(blob) = Self::blob(&parent, &older)?
            {
                parents.push((parent, older, blob));
            }
        }
        Ok(parents)
    }

    pub fn blob(commit: &Commit<'_>, path: &str) -> Result<Option<Oid>, SyncError> {
        let tree = commit.tree().map_err(Failure::git)?;
        match tree.get_path(Path::new(path)) {
            Ok(entry) => Ok(Some(entry.id())),
            Err(e) if e.code() == ErrorCode::NotFound => Ok(None),
            Err(e) => Err(Failure::git(e)),
        }
    }

    // The change that this commit made, or None when it has the note of a parent. It opens the
    // parents that the history of the note goes on in.
    fn look(&mut self, id: Oid, path: String) -> Result<Option<VersionStep<'r>>, SyncError> {
        let commit = self.repo.find_commit(id).map_err(Failure::git)?;
        let Some(blob) = Self::blob(&commit, &path)? else {
            return Ok(None);
        };
        // Where a parent has the same note, all changes are below that parent, so the others
        // are not looked at.
        for parent in commit.parents() {
            if Self::blob(&parent, &path)? == Some(blob) {
                self.open.entry(parent.id()).or_insert(path);
                return Ok(None);
            }
        }
        let parents = Self::parents(self.repo, &commit, &path)?;
        let before = parents.first().map(|(_, _, blob)| *blob);
        for (parent, name, _) in parents {
            self.open.entry(parent.id()).or_insert(name);
        }
        Ok(Some(VersionStep {
            cut: self.edge.contains(&id),
            commit,
            path,
            blob,
            before,
        }))
    }

    // The name that the note had in `parent`, when `commit` renamed it.
    fn renamed_from(
        repo: &Repository,
        parent: &Commit<'_>,
        commit: &Commit<'_>,
        path: &str,
    ) -> Result<Option<String>, SyncError> {
        let before = parent.tree().map_err(Failure::git)?;
        let after = commit.tree().map_err(Failure::git)?;
        let mut diff = repo
            .diff_tree_to_tree(Some(&before), Some(&after), None)
            .map_err(Failure::git)?;
        diff.find_similar(Some(DiffFindOptions::new().renames(true)))
            .map_err(Failure::git)?;
        Ok(diff
            .deltas()
            .filter(|delta| delta.status() == Delta::Renamed)
            .find(|delta| delta.new_file().path_bytes() == Some(path.as_bytes()))
            .and_then(|delta| {
                let bytes = delta.old_file().path_bytes()?;
                std::str::from_utf8(bytes).ok().map(str::to_string)
            }))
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
}

impl<'r> Iterator for VersionWalk<'r> {
    type Item = Result<VersionStep<'r>, SyncError>;

    fn next(&mut self) -> Option<Self::Item> {
        while !self.open.is_empty() {
            let id = match self.order.next()? {
                Ok(id) => id,
                Err(e) => return Some(Err(Failure::git(e))),
            };
            let Some(path) = self.open.remove(&id) else {
                continue;
            };
            if let Some(found) = self.look(id, path).transpose() {
                return Some(found);
            }
        }
        None
    }
}
