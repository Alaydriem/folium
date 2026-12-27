use common::errors::SyncError;
use common::structs::sync::backend::{BusyState, LockState};
use git2::{ErrorCode, Repository, RepositoryState};

use super::failure::Failure;

// What state the repo is in, and which branch and commit it is on.
pub(crate) struct RepoProbe;

impl RepoProbe {
    pub fn lock_state(repo: &Repository) -> Result<LockState, SyncError> {
        let branch = Self::branch(repo)?;
        let upstream = branch.as_ref().is_some_and(|name| {
            repo.branch_upstream_remote(&format!("refs/heads/{name}"))
                .is_ok()
        });
        Ok(LockState {
            branch,
            busy: Self::busy(repo)?,
            unborn: Self::head_commit(repo)?.is_none(),
            has_remote: !repo.remotes().map_err(Failure::git)?.is_empty(),
            has_upstream: upstream,
        })
    }

    pub fn busy(repo: &Repository) -> Result<Option<BusyState>, SyncError> {
        if repo.path().join("index.lock").exists() {
            return Ok(Some(BusyState::IndexLocked));
        }
        let state = match repo.state() {
            RepositoryState::Clean => None,
            RepositoryState::Merge => Some(BusyState::Merge),
            RepositoryState::Rebase
            | RepositoryState::RebaseInteractive
            | RepositoryState::RebaseMerge
            | RepositoryState::ApplyMailbox
            | RepositoryState::ApplyMailboxOrRebase => Some(BusyState::Rebase),
            RepositoryState::CherryPick | RepositoryState::CherryPickSequence => {
                Some(BusyState::CherryPick)
            }
            RepositoryState::Revert | RepositoryState::RevertSequence => Some(BusyState::Revert),
            RepositoryState::Bisect => Some(BusyState::Bisect),
        };
        if state.is_some() {
            return Ok(state);
        }
        let mut index = repo.index().map_err(Failure::git)?;
        index.read(false).map_err(Failure::git)?;
        Ok(index.has_conflicts().then_some(BusyState::UnmergedFiles))
    }

    // The branch and no other program in the way, or the reason why nothing may be written.
    pub fn ready(repo: &Repository) -> Result<String, SyncError> {
        Self::supported(repo)?;
        if let Some(busy) = Self::busy(repo)? {
            return Err(SyncError::Busy(busy));
        }
        Self::branch(repo)?.ok_or(SyncError::Detached)
    }

    // A sparse checkout leaves files out on purpose. To Folium they would look deleted.
    pub fn supported(repo: &Repository) -> Result<(), SyncError> {
        // The bit that marks an index entry as left out of the work tree.
        const SKIP_WORKTREE: u16 = 1 << 14;
        let config = repo.config().map_err(Failure::git)?;
        if config.get_bool("core.sparsecheckout").unwrap_or(false) {
            return Err(SyncError::SparseCheckout);
        }
        let mut index = repo.index().map_err(Failure::git)?;
        index.read(false).map_err(Failure::git)?;
        if index.iter().any(|e| e.flags_extended & SKIP_WORKTREE != 0) {
            return Err(SyncError::SparseCheckout);
        }
        Ok(())
    }

    // None for a detached HEAD. A branch with no commit still has its name.
    pub fn branch(repo: &Repository) -> Result<Option<String>, SyncError> {
        let head = repo.find_reference("HEAD").map_err(Failure::git)?;
        Ok(head
            .symbolic_target()
            .and_then(|target| target.strip_prefix("refs/heads/"))
            .map(str::to_string))
    }

    pub fn head_commit(repo: &Repository) -> Result<Option<git2::Commit<'_>>, SyncError> {
        match repo.head() {
            Ok(head) => head.peel_to_commit().map(Some).map_err(Failure::git),
            Err(e) if matches!(e.code(), ErrorCode::UnbornBranch | ErrorCode::NotFound) => Ok(None),
            Err(e) => Err(Failure::git(e)),
        }
    }
}
