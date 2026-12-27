use super::{DeletedFile, MergeReport, RenamedFile, SkippedFile};
use crate::structs::RepoPath;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ScanResult {
    // Files in the last commit.
    pub tracked: u32,
    pub added: Vec<RepoPath>,
    pub modified: Vec<RepoPath>,
    // A rename or a move is not in this list.
    pub deleted: Vec<DeletedFile>,
    pub renamed: Vec<RenamedFile>,
    // Left as they are: not committed and not written.
    pub skipped: Vec<SkippedFile>,
    // What finishing a stopped merge did: its conflicts have not been reported yet.
    pub recovered: MergeReport,
}
