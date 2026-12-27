use common::errors::SyncError;
use common::structs::sync::backend::IncomingChanges;
use git2::{Commit, Oid, Repository};

use super::failure::Failure;
use super::incoming_reader::IncomingReader;
use super::remote_link::RemoteLink;
use super::repo_probe::RepoProbe;
use super::scanner::Scanner;
use super::workdir::Workdir;

// What a push would send. It reads only.
pub(crate) struct OutgoingReader;

impl OutgoingReader {
    pub fn read(repo: &Repository) -> Result<IncomingChanges, SyncError> {
        let Some(head) = RepoProbe::head_commit(repo)? else {
            if let Some(link) = RemoteLink::find(repo)?
                && link.tracking_commit(repo)?.is_none()
                && Self::holds_branches(repo, &link.remote)?
            {
                return Err(SyncError::UnrelatedHistories);
            }
            return Ok(IncomingChanges::default());
        };
        let tip = Some(head.id().to_string());
        let Some(link) = RemoteLink::find(repo)? else {
            return Ok(IncomingChanges {
                tip,
                ..IncomingChanges::default()
            });
        };
        let tracking = link.tracking_commit(repo)?;
        let first_push = tracking.is_none();
        let base = match &tracking {
            Some(theirs) => Some(
                repo.merge_base(head.id(), theirs.id())
                    .map_err(|_| SyncError::UnrelatedHistories)?,
            ),
            None => {
                let base = Self::nearest_base(repo, &head, &link.remote)?;
                // A push would put a second history beside the notes that are there.
                if base.is_none() && Self::holds_branches(repo, &link.remote)? {
                    return Err(SyncError::UnrelatedHistories);
                }
                base
            }
        };
        let base = match base {
            Some(id) => Some(repo.find_commit(id).map_err(Failure::git)?),
            None => None,
        };
        let base_tree = match &base {
            Some(commit) => Some(commit.tree().map_err(Failure::git)?),
            None => None,
        };
        let head_tree = head.tree().map_err(Failure::git)?;
        let scanner = Scanner::new(repo)?;
        let mut changes = IncomingReader::between(repo, base_tree.as_ref(), &head_tree)?;
        changes.tip = tip;
        changes.first_push = first_push;
        changes.commits = Self::ahead(repo, head.id(), base.as_ref().map(Commit::id))?;
        if let Some(tree) = &base_tree {
            changes.tracked = scanner.count(tree)?;
            scanner.mark_still_on_disk(tree, &mut changes.deleted)?;
            // Removed from git only: the file is still where it was.
            let workdir = Workdir::new(repo)?;
            for gone in &mut changes.deleted {
                gone.still_on_disk |= workdir.exists(gone.path.as_str());
            }
        }
        Ok(changes)
    }

    // Whether the last fetch found a branch on the remote.
    fn holds_branches(repo: &Repository, remote: &str) -> Result<bool, SyncError> {
        let mut references = repo
            .references_glob(&format!("refs/remotes/{remote}/*"))
            .map_err(Failure::git)?;
        Ok(references.next().is_some())
    }

    // For a branch the remote does not have yet: where HEAD left the closest branch it does have.
    fn nearest_base(
        repo: &Repository,
        head: &Commit<'_>,
        remote: &str,
    ) -> Result<Option<Oid>, SyncError> {
        let references = repo
            .references_glob(&format!("refs/remotes/{remote}/*"))
            .map_err(Failure::git)?;
        let mut nearest: Option<(u32, Oid)> = None;
        for reference in references {
            let reference = reference.map_err(Failure::git)?;
            let Ok(tip) = reference.peel_to_commit() else {
                continue;
            };
            let Ok(base) = repo.merge_base(head.id(), tip.id()) else {
                continue;
            };
            let ahead = Self::ahead(repo, head.id(), Some(base))?;
            if nearest.is_none_or(|(least, _)| ahead < least) {
                nearest = Some((ahead, base));
            }
        }
        Ok(nearest.map(|(_, base)| base))
    }

    // How many commits `head` has that `base` does not.
    fn ahead(repo: &Repository, head: Oid, base: Option<Oid>) -> Result<u32, SyncError> {
        let mut walk = repo.revwalk().map_err(Failure::git)?;
        walk.push(head).map_err(Failure::git)?;
        if let Some(base) = base {
            walk.hide(base).map_err(Failure::git)?;
        }
        Ok(walk.count() as u32)
    }
}
