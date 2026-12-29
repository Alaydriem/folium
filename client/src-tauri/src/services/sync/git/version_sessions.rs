use common::errors::SyncError;
use git2::Repository;

use super::committer::Committer;
use super::version_step::VersionStep;
use super::version_walk::VersionWalk;

// The writing sessions of a note: versions of one device that follow closely on each other.
pub(crate) struct VersionSessions;

impl VersionSessions {
    const GAP_SECONDS: u64 = 10 * 60;
    // How many older versions a text is looked for in. It is a fixed number, so that the rows
    // of a page do not depend on how many are asked for.
    pub const REACH: usize = 500;

    // The newest and the oldest version of each session, for versions that are newest first.
    // Only the first `count` are put in sessions: those after them are there to be compared
    // with.
    pub fn of<'s, 'r>(
        repo: &'r Repository,
        steps: &'s [VersionStep<'r>],
        count: usize,
    ) -> Result<Vec<(&'s VersionStep<'r>, &'s VersionStep<'r>)>, SyncError> {
        let mut sessions: Vec<(&VersionStep<'r>, &VersionStep<'r>)> = Vec::new();
        for (at, step) in steps.iter().take(count).enumerate() {
            match sessions.last_mut() {
                Some((_, oldest))
                    if !Self::returns(oldest, &steps[at..]) && Self::joins(repo, oldest, step)? =>
                {
                    *oldest = step
                }
                _ => sessions.push((step, step)),
            }
        }
        Ok(sessions)
    }

    // Whether this version has the text of an older one, as a version that is brought back does.
    // It starts a session then, so that the text it went away from stays in the history.
    fn returns(version: &VersionStep<'_>, older: &[VersionStep<'_>]) -> bool {
        older
            .iter()
            .take(Self::REACH)
            .any(|old| old.blob == version.blob || old.before == Some(version.blob))
    }

    fn joins<'r>(
        repo: &'r Repository,
        newer: &VersionStep<'r>,
        older: &VersionStep<'r>,
    ) -> Result<bool, SyncError> {
        // A merge holds what another device wrote, and the marks of a session show only what
        // its own device wrote.
        if newer.commit.parent_count() > 1 || older.commit.parent_count() > 1 {
            return Ok(false);
        }
        let device = Committer::device_of(&newer.commit);
        let apart = newer
            .commit
            .time()
            .seconds()
            .abs_diff(older.commit.time().seconds());
        if device.is_none()
            || device != Committer::device_of(&older.commit)
            || apart >= Self::GAP_SECONDS
        {
            return Ok(false);
        }
        // The version right before: only commits that left the note alone lie between.
        let mut next = VersionWalk::parents(repo, &newer.commit, &newer.path)?
            .into_iter()
            .next();
        while let Some((commit, path, blob)) = next {
            if commit.id() == older.commit.id() {
                return Ok(true);
            }
            next = VersionWalk::parents(repo, &commit, &path)?
                .into_iter()
                .next()
                .filter(|(_, _, before)| *before == blob);
        }
        Ok(false)
    }
}
