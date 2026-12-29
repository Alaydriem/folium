use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::structs::file::EntryKind;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "./../../client/src/js/bindings/")]
pub struct ArtifactItem {
    pub path: String,
    pub name: String,
    pub kind: EntryKind,
    #[ts(type = "number")]
    pub modified_ms: u64,
    // The address of the kept picture on the artifact protocol. None when there is none.
    pub preview: Option<String>,
    // True for a large picture file with no small copy yet: its card does not load the file.
    pub waits: bool,
}
