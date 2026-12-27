use super::{DeletedFile, RenamedFile};
use crate::structs::RepoPath;

// What one side changed: what a fetch brought in, or what a push would send.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct IncomingChanges {
    // The commit that was read: the remote's for what a fetch brought in, HEAD for what a push
    // would send. A merge or a push takes it, so that it moves exactly what was checked.
    pub tip: Option<String>,
    pub commits: u32,
    // Files before the change.
    pub tracked: u32,
    // Only for what a push would send: the remote has no copy of this branch yet, so the
    // changes are counted from another of its branches, or from nothing.
    pub first_push: bool,
    pub added: Vec<RepoPath>,
    pub modified: Vec<RepoPath>,
    pub deleted: Vec<DeletedFile>,
    pub renamed: Vec<RenamedFile>,
}
