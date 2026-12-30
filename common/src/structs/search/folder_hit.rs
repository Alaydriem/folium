use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct FolderHit {
    // Empty for the top of the notebook.
    pub path: String,
    // The notes, artifacts and text files below the folder. For the top, only those that stand there.
    pub files: u32,
}
