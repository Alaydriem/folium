use common::errors::SyncError;
use git2::{Oid, Repository};

use super::failure::Failure;

// Moves a branch for a merge, and never over a commit that another program put there.
pub struct BranchMove;

impl BranchMove {
    // `expected` is where the branch was when the merge started; None for a branch with no
    // commit yet. `RepoMoved` when it is not there any more.
    pub fn advance(
        repo: &Repository,
        branch: &str,
        expected: Option<Oid>,
        target: Oid,
    ) -> Result<(), SyncError> {
        let name = format!("refs/heads/{branch}");
        match expected {
            Some(from) => repo.reference_matching(&name, target, true, from, "folium: merge"),
            None => repo.reference(&name, target, false, "folium: merge"),
        }
        .map(drop)
        .map_err(Failure::git)
    }
}
