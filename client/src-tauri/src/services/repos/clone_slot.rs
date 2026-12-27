use std::path::PathBuf;

use common::structs::sync::backend::StopFlag;

// One clone that runs.
pub(crate) struct CloneSlot {
    pub clone_id: String,
    pub stop: StopFlag,
    // None until the folder is chosen.
    pub root: Option<PathBuf>,
}
