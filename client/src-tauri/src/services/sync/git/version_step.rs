use git2::{Commit, Oid};

// A commit that changed the note.
pub(crate) struct VersionStep<'r> {
    pub commit: Commit<'r>,
    // The name that the note has in this commit.
    pub path: String,
    pub blob: Oid,
    // The note in the version before this one. None for the first version.
    pub before: Option<Oid>,
    // The clone does not have the parents of this commit, so there is nothing to compare with.
    pub cut: bool,
}
