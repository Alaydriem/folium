use super::{OutsideChange, SkippedFile};
use crate::structs::{Conflict, RepoPath};

#[derive(Debug, Clone, Default, PartialEq)]
pub struct MergeReport {
    // The new tip of the branch. None when nothing changed.
    pub commit: Option<String>,
    pub updated: Vec<RepoPath>,
    pub removed: Vec<RepoPath>,
    pub conflicts: Vec<Conflict>,
    // Changed on disk since the last commit. When this holds a path and `commit` is None, the
    // merge did nothing: scan and commit, then merge again.
    pub blocked: Vec<RepoPath>,
    pub skipped: Vec<SkippedFile>,
    // Of the commits that came in: the files that another program changed.
    pub outside: Vec<OutsideChange>,
}
