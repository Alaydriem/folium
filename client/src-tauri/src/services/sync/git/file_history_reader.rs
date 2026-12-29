use std::fs;

use common::errors::SyncError;
use common::structs::RepoPath;
use common::structs::sync::backend::FileHistory;
use git2::{Commit, Oid, Repository};

use super::content_check::ContentCheck;
use super::repo_probe::RepoProbe;
use super::version_walk::VersionWalk;

// The first and the last commit of one file. It writes nothing.
pub(crate) struct FileHistoryReader;

impl FileHistoryReader {
    pub fn read(
        repo: &Repository,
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
        let Some(blob) = VersionWalk::blob(&head, path.as_str())? else {
            return Ok(FileHistory { tip, ..nothing });
        };
        let (first_ms, last_ms) = match known.filter(|known| known.tip == tip) {
            Some(known) => (known.first_ms, known.last_ms),
            None => Self::times(repo, &head, path.as_str())?,
        };
        Ok(FileHistory {
            tip,
            first_ms,
            last_ms,
            dirty: Self::dirty(repo, path, blob)?,
        })
    }

    fn times(
        repo: &Repository,
        head: &Commit<'_>,
        path: &str,
    ) -> Result<(Option<u64>, Option<u64>), SyncError> {
        let (mut first, mut last) = (None::<u64>, None::<u64>);
        let mut cut = false;
        for step in VersionWalk::new(repo, head, path)? {
            let step = step?;
            let at_ms = step.commit.time().seconds().max(0) as u64 * 1000;
            first = Some(first.map_or(at_ms, |first| first.min(at_ms)));
            last = Some(last.map_or(at_ms, |last| last.max(at_ms)));
            cut |= step.cut;
        }
        Ok((first.filter(|_| !cut), last))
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
