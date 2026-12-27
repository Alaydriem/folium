use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::EntryKind;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct TreeEntry {
    pub path: String,
    pub name: String,
    pub kind: EntryKind,
    #[ts(type = "number")]
    pub modified_ms: u64,
    pub note_count: u32,
    pub ignored: bool,
}
