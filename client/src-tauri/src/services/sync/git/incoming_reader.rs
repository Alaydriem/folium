use common::errors::SyncError;
use common::structs::RepoPath;
use common::structs::sync::backend::{DeletedFile, IncomingChanges, RenamedFile};
use git2::{Commit, Delta, DiffFindOptions, Repository, Tree};

use super::failure::Failure;
use super::scanner::Scanner;

// What their side changed since the two sides parted.
pub(crate) struct IncomingReader;

impl IncomingReader {
    pub fn read(
        repo: &Repository,
        ours: Option<&Commit<'_>>,
        theirs: &Commit<'_>,
    ) -> Result<IncomingChanges, SyncError> {
        let mut walk = repo.revwalk().map_err(Failure::git)?;
        walk.push(theirs.id()).map_err(Failure::git)?;
        let mut base = None;
        if let Some(ours) = ours {
            walk.hide(ours.id()).map_err(Failure::git)?;
            let id = repo
                .merge_base(ours.id(), theirs.id())
                .map_err(|_| SyncError::UnrelatedHistories)?;
            base = Some(repo.find_commit(id).map_err(Failure::git)?);
        }
        let base_tree = match &base {
            Some(commit) => Some(commit.tree().map_err(Failure::git)?),
            None => None,
        };
        let theirs_tree = theirs.tree().map_err(Failure::git)?;

        let scanner = Scanner::new(repo)?;
        let ours_tree = match ours {
            Some(commit) => Some(commit.tree().map_err(Failure::git)?),
            None => None,
        };
        let mut changes = Self::between(repo, base_tree.as_ref(), &theirs_tree)?;
        changes.tip = Some(theirs.id().to_string());
        changes.commits = walk.count() as u32;
        changes.tracked = ours_tree.as_ref().map_or(Ok(0), |t| scanner.count(t))?;
        if let Some(tree) = &base_tree {
            scanner.mark_still_on_disk(tree, &mut changes.deleted)?;
        }
        Ok(changes)
    }

    // The files that differ from one tree to another, with moves found.
    pub fn between(
        repo: &Repository,
        before: Option<&Tree<'_>>,
        after: &Tree<'_>,
    ) -> Result<IncomingChanges, SyncError> {
        let mut diff = repo
            .diff_tree_to_tree(before, Some(after), None)
            .map_err(Failure::git)?;
        let mut find = DiffFindOptions::new();
        find.renames(true).rename_limit(20_000);
        diff.find_similar(Some(&mut find)).map_err(Failure::git)?;
        let mut changes = IncomingChanges::default();
        for delta in diff.deltas() {
            let old = delta
                .old_file()
                .path()
                .and_then(|p| Self::repo_path(p.to_str()?));
            let new = delta
                .new_file()
                .path()
                .and_then(|p| Self::repo_path(p.to_str()?));
            match (delta.status(), old, new) {
                (Delta::Added, _, Some(path)) => changes.added.push(path),
                (Delta::Deleted, Some(path), _) => changes.deleted.push(DeletedFile {
                    path,
                    still_on_disk: false,
                }),
                (Delta::Renamed, Some(from), Some(to)) => {
                    changes.renamed.push(RenamedFile { from, to });
                }
                (_, _, Some(path)) => changes.modified.push(path),
                _ => {}
            }
        }
        Ok(changes)
    }

    fn repo_path(path: &str) -> Option<RepoPath> {
        RepoPath::new(path).ok()
    }
}
