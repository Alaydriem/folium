use std::fs;

use common::errors::SyncError;
use common::structs::sync::backend::VersionContents;
use common::structs::{NoteVersion, NoteVersions, RepoPath, UnkeptText, VersionPlace};
use git2::{Commit, Oid, Repository};

use super::committer::Committer;
use super::content_check::ContentCheck;
use super::failure::Failure;
use super::line_count::LineCount;
use super::repo_probe::RepoProbe;
use super::version_sessions::VersionSessions;
use super::version_step::VersionStep;
use super::version_walk::VersionWalk;
use super::workdir::Workdir;
use crate::services::files::Stamp;

// The versions of one note: their list, and the text of one.
pub(crate) struct VersionReader;

impl VersionReader {
    pub fn read(
        repo: &Repository,
        path: &RepoPath,
        limit: usize,
    ) -> Result<NoteVersions, SyncError> {
        let Some(head) = RepoProbe::head_commit(repo)? else {
            return Ok(NoteVersions::default());
        };
        let Some(blob) = VersionWalk::blob(&head, path.as_str())? else {
            return Ok(NoteVersions::default());
        };
        let mut walk = VersionWalk::new(repo, &head, path.as_str())?;
        let mut found = Vec::new();
        let mut cut = false;
        let mut wanted = limit.saturating_add(2 + VersionSessions::REACH);
        // Only a row with another one after it is known to be complete, and one more than asked
        // for tells that there are more.
        let sessions = loop {
            while found.len() < wanted {
                let Some(step) = walk.next() else { break };
                let step = step?;
                if step.cut {
                    cut = true;
                // A rename or a move that left the text alone is no version.
                } else if step.before != Some(step.blob) {
                    found.push(step);
                }
            }
            let ended = found.len() < wanted;
            // The sort keeps the order of the walk for equal times: a child before its parent.
            found.sort_by_key(|step| std::cmp::Reverse(step.commit.time().seconds()));
            // The oldest ones walked are not put in a row yet: what they are compared with is
            // still to be read.
            let count = if ended {
                found.len()
            } else {
                found.len().saturating_sub(VersionSessions::REACH)
            };
            let sessions = VersionSessions::of(repo, &found, count)?;
            if ended || sessions.len() > limit.saturating_add(1) {
                break sessions;
            }
            wanted = wanted.saturating_mul(2);
        };
        let more = sessions.len() > limit;
        let versions = sessions
            .into_iter()
            .take(limit)
            .map(|(newest, oldest)| Self::version(repo, newest, oldest))
            .collect::<Result<Vec<_>, _>>()?;
        let unkept = if found.is_empty() {
            None
        } else {
            Self::unkept(repo, path, blob)?
        };
        Ok(NoteVersions {
            versions,
            more,
            cut,
            unkept,
        })
    }

    // The blobs as git has them, so nothing is written.
    pub fn contents(
        repo: &Repository,
        path: &RepoPath,
        id: Option<&str>,
        since: Option<&VersionPlace>,
    ) -> Result<VersionContents, SyncError> {
        match id {
            Some(id) => Self::kept(repo, path.as_str(), id, since),
            None if since.is_none() => Self::on_disk(repo, path.as_str()),
            None => Err(SyncError::NotFound),
        }
    }

    fn kept(
        repo: &Repository,
        path: &str,
        id: &str,
        since: Option<&VersionPlace>,
    ) -> Result<VersionContents, SyncError> {
        let commit = Oid::from_str(id)
            .and_then(|id| repo.find_commit(id))
            .map_err(|_| SyncError::NotFound)?;
        let blob = VersionWalk::blob(&commit, path)?.ok_or(SyncError::NotFound)?;
        let before = match since {
            Some(since) => Self::before_of(repo, &commit, path, since)?,
            None => VersionWalk::parents(repo, &commit, path)?
                .first()
                .map(|(_, _, before)| *before),
        };
        let before = before.map(|id| Self::content(repo, id)).transpose()?;
        Ok(VersionContents {
            before,
            after: Self::content(repo, blob)?,
        })
    }

    // The note before the version `since`, which must be an older one than `newest`.
    fn before_of<'r>(
        repo: &'r Repository,
        newest: &Commit<'r>,
        path: &str,
        since: &VersionPlace,
    ) -> Result<Option<Oid>, SyncError> {
        for step in VersionWalk::new(repo, newest, path)? {
            let step = step?;
            let older =
                step.commit.id() != newest.id() && !step.cut && step.before != Some(step.blob);
            if older && step.path == since.path && step.commit.id().to_string() == since.id {
                return Ok(step.before);
            }
        }
        Err(SyncError::NotFound)
    }

    fn on_disk(repo: &Repository, path: &str) -> Result<VersionContents, SyncError> {
        let head = RepoProbe::head_commit(repo)?.ok_or(SyncError::NotFound)?;
        let newest = VersionWalk::blob(&head, path)?.ok_or(SyncError::NotFound)?;
        Ok(VersionContents {
            before: Some(Self::content(repo, newest)?),
            after: Self::file_bytes(&Workdir::new(repo)?, path)?.ok_or(SyncError::NotFound)?,
        })
    }

    // The row of one session: its newest text against the text before its oldest version.
    fn version(
        repo: &Repository,
        newest: &VersionStep<'_>,
        oldest: &VersionStep<'_>,
    ) -> Result<NoteVersion, SyncError> {
        let old = match oldest.before {
            Some(before) => Self::content(repo, before)?,
            None => Vec::new(),
        };
        let since = (newest.commit.id() != oldest.commit.id()).then(|| VersionPlace {
            id: oldest.commit.id().to_string(),
            path: oldest.path.clone(),
        });
        Ok(NoteVersion {
            id: newest.commit.id().to_string(),
            path: newest.path.clone(),
            at_ms: newest.commit.time().seconds().max(0) as u64 * 1000,
            device: Committer::device_of(&newest.commit),
            lines: LineCount::between(&old, &Self::content(repo, newest.blob)?),
            first: oldest.before.is_none(),
            since,
        })
    }

    // The file on disk, when its text is not that of the newest version.
    fn unkept(
        repo: &Repository,
        path: &RepoPath,
        newest: Oid,
    ) -> Result<Option<UnkeptText>, SyncError> {
        let workdir = Workdir::new(repo)?;
        let Some(bytes) = Self::file_bytes(&workdir, path.as_str())? else {
            return Ok(None);
        };
        let id = newest.to_string();
        if ContentCheck::new(repo)?.holds(path.as_str(), &bytes, Some(&id))? {
            return Ok(None);
        }
        let file = workdir.target(path.as_str())?;
        let at_ms = Stamp::millis(&fs::metadata(file).map_err(Failure::io)?);
        Ok(Some(UnkeptText {
            at_ms,
            lines: LineCount::between(&Self::content(repo, newest)?, &bytes),
        }))
    }

    // A note that is a link can lead out of the notebook, so it is not there.
    fn file_bytes(workdir: &Workdir<'_>, path: &str) -> Result<Option<Vec<u8>>, SyncError> {
        let target = workdir.target(path)?;
        if fs::symlink_metadata(target).is_ok_and(|found| found.is_symlink()) {
            return Ok(None);
        }
        workdir.read(path)
    }

    fn content(repo: &Repository, id: Oid) -> Result<Vec<u8>, SyncError> {
        let blob = repo.find_blob(id).map_err(Failure::git)?;
        Ok(blob.content().to_vec())
    }
}
