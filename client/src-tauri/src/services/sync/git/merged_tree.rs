use common::structs::Conflict;
use common::structs::sync::backend::SkippedFile;
use git2::Oid;

// The result of joining two sides, before anything outside the object database has changed.
pub(crate) struct MergedTree {
    pub tree: Oid,
    pub conflicts: Vec<Conflict>,
    pub skipped: Vec<SkippedFile>,
}
