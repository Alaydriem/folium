use std::path::PathBuf;

use common::structs::RepoPath;

// One picture to make with no one asking for it.
pub(crate) struct PictureWork {
    pub(crate) repo_id: String,
    pub(crate) path: RepoPath,
    pub(crate) file: PathBuf,
    // The address of what the renderer loads.
    pub(crate) url: String,
    // When the file had last changed, as the list was read. The newest goes first.
    pub(crate) modified_ms: u64,
}
