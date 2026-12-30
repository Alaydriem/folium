use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::EntryKind;

// A file or folder that a link from another app leads to.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct LinkPlace {
    pub repo_id: String,
    // With the letters as they are on the disk.
    pub path: String,
    pub kind: EntryKind,
    #[ts(type = "number")]
    pub modified_ms: u64,
}
