use serde::{Deserialize, Serialize};
use ts_rs::TS;

// The notes that now have changes of another program that were not read.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct NoteMarked {
    pub repo_id: String,
    pub paths: Vec<String>,
}
