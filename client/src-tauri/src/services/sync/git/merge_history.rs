use std::path::Path;

use common::errors::SyncError;
use git2::{Commit, Oid, Repository, Sort};

use super::committer::Committer;
use super::failure::Failure;

const OTHER_DEVICE: &str = "other device";

// What the two sides of a merge did since they parted.
pub(crate) struct MergeHistory<'r, 'c> {
    repo: &'r Repository,
    theirs: &'c Commit<'r>,
    base: Option<Oid>,
}

impl<'r, 'c> MergeHistory<'r, 'c> {
    pub fn new(repo: &'r Repository, theirs: &'c Commit<'r>, base: Option<Oid>) -> Self {
        Self { repo, theirs, base }
    }

    // The device that sent their tip.
    pub fn their_device(&self) -> String {
        Committer::device_of(self.theirs).unwrap_or_else(|| OTHER_DEVICE.to_string())
    }

    pub fn their_change(&self, path: &str) -> Result<(String, i64), SyncError> {
        self.last_change(self.theirs.id(), path)
    }

    // The device and time of the newest commit on one side that changed the path.
    pub fn last_change(&self, tip: Oid, path: &str) -> Result<(String, i64), SyncError> {
        let mut walk = self.repo.revwalk().map_err(Failure::git)?;
        walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)
            .map_err(Failure::git)?;
        walk.push(tip).map_err(Failure::git)?;
        if let Some(base) = self.base {
            walk.hide(base).map_err(Failure::git)?;
        }
        for id in walk {
            let commit = self
                .repo
                .find_commit(id.map_err(Failure::git)?)
                .map_err(Failure::git)?;
            // A merge only carries a change that another commit made.
            if commit.parent_count() > 1 {
                continue;
            }
            let before = self.blob_at(commit.parent(0).ok().as_ref(), path)?;
            if self.blob_at(Some(&commit), path)? != before {
                let device = Committer::device_of(&commit);
                return Ok((
                    device.unwrap_or_else(|| OTHER_DEVICE.to_string()),
                    commit.time().seconds(),
                ));
            }
        }
        Ok((OTHER_DEVICE.to_string(), self.theirs.time().seconds()))
    }

    pub fn blob_at(
        &self,
        commit: Option<&Commit<'r>>,
        path: &str,
    ) -> Result<Option<Oid>, SyncError> {
        let Some(commit) = commit else {
            return Ok(None);
        };
        let tree = commit.tree().map_err(Failure::git)?;
        Ok(tree.get_path(Path::new(path)).ok().map(|e| e.id()))
    }
}
